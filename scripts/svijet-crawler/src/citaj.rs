//! Citanje preuzetog: poveznice i tekst HTML-a, mape stranica, tekst PDF-a i DOCX-a. Sve radi nad tudjim podacima.
use crate::adrese::put_iza_ljestve;
use crate::preglednik::Slozena;
use scraper::{Html, Node, Selector};
use sha2::{Digest, Sha256};
use spider::url::Url;
use std::io::Read;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

pub struct Stranica { pub naslov: String, pub tekst: String, pub veze: Vec<(Url, String)>, pub umetnuto: Vec<Url>, pub wordpress: bool, /** Adresa na koju stranica sama odmah vodi (`meta refresh`). */ pub dalje: Option<Url> }

pub fn sazmi(b: &[u8]) -> String { Sha256::digest(b).iter().take(12).map(|x| format!("{x:02x}")).collect() }

pub fn dekodiraj(b: &[u8], vrsta: &str) -> String {
    let iz = |s: &str| s.split("charset=").nth(1).map(|x| x.trim_start_matches(['"', '\'']).split(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_')).next().unwrap_or("").to_string());
    let glava = String::from_utf8_lossy(&b[..b.len().min(2048)]).to_ascii_lowercase();
    if std::str::from_utf8(b).is_ok() { return String::from_utf8_lossy(b).into_owned() }
    let k = iz(vrsta).or_else(|| iz(&glava)).and_then(|k| encoding_rs::Encoding::for_label(k.as_bytes())).unwrap_or(encoding_rs::UTF_8);
    k.decode(b).0.into_owned()
}

pub fn stranica(html: &str, osnova: &Url) -> Stranica {
    let d = Html::parse_document(html);
    let s = |x: &str| Selector::parse(x).expect("izbornik");
    let osnova = d.select(&s("base[href]")).next().and_then(|b| osnova.join(b.value().attr("href")?).ok()).unwrap_or_else(|| osnova.clone());
    let naslov = d.select(&s("title")).next().map(|t| t.text().collect::<String>()).unwrap_or_default();
    let mut veze: Vec<(Url, String)> = d.select(&s("a[href]")).take(4000).filter_map(|a| {
        let mut u = osnova.join(a.value().attr("href")?.trim()).ok()?;
        if !matches!(u.scheme(), "http" | "https") { return None }
        u.set_fragment(None);
        let mut t: String = a.text().collect::<Vec<_>>().join(" ");
        for k in ["title", "aria-label"] { if let Some(v) = a.value().attr(k) { t.push(' '); t.push_str(v) } }
        Some((u, t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect()))
    }).collect();
    let dodatne = iz_podataka(html, &osnova, &veze);
    veze.extend(dodatne);
    // Dokument prikazan u samoj stranici nema poveznicu ni naziv.
    let umetnuto = d.select(&s("embed[src], iframe[src], object[data]")).filter_map(|e| osnova.join(e.value().attr("src").or(e.value().attr("data"))?.trim()).ok()).filter(|u| matches!(u.scheme(), "http" | "https")).take(3).collect();
    let dalje = d.select(&s("meta[http-equiv][content]")).filter(|m| m.value().attr("http-equiv").is_some_and(|x| x.trim().eq_ignore_ascii_case("refresh"))).find_map(|m| {
        let (ceka, cilj) = m.value().attr("content")?.split_once([';', ','])?;
        if ceka.trim().parse::<f32>().ok()? > 10.0 { return None }
        let cilj = cilj.trim();
        let cilj = if cilj.get(..3)?.eq_ignore_ascii_case("url") { cilj[3..].trim_start().strip_prefix('=')? } else { cilj };
        osnova.join(cilj.trim().trim_matches(['"', '\''])).ok()
    });
    let mut tekst = String::new();
    for n in d.tree.nodes() {
        if let Node::Text(t) = n.value() {
            let skriven = n.ancestors().any(|p| p.value().as_element().is_some_and(|e| matches!(e.name(), "script" | "style" | "noscript" | "nav" | "header" | "footer")));
            if !skriven { tekst.push_str(t); tekst.push(' ') }
            if tekst.len() > 400_000 { break }
        }
    }
    Stranica { naslov: naslov.trim().chars().take(200).collect(), tekst, veze, umetnuto, wordpress: html.contains("wp-content/"), dalje }
}

/// Stranica kako je slaze preglednik. Nazivi i poveznice idu istim putem kao iz obicnog HTML-a.
pub fn slozena(s: Slozena) -> Stranica {
    let adresa = |a: &str| Url::parse(a).ok().filter(|u| matches!(u.scheme(), "http" | "https"));
    let veze = s.links.iter().filter_map(|l| { let mut u = adresa(&l.href)?; if !u.fragment().is_some_and(put_iza_ljestve) { u.set_fragment(None) } Some((u, l.text.chars().take(200).collect())) }).collect();
    Stranica { naslov: s.title.trim().chars().take(200).collect(), tekst: s.text, veze, umetnuto: s.embeds.iter().filter_map(|a| adresa(a)).take(3).collect(), wordpress: false, dalje: None }
}

/// Provjera posjetitelja umjesto stranice. Zove se samo za stranicu gotovo bez poveznica i nikad se ne rjesava.
pub fn provjera_posjetitelja(naslov: &str, html: &str) -> bool {
    let n = naslov.to_lowercase();
    ["just a moment", "one moment, please", "attention required", "checking your browser", "security check", "verify you are human", "varnostno preverjanje", "ddos-guard", "are you a robot"].iter().any(|x| n.contains(x))
        || ["challenges.cloudflare.com", "/cdn-cgi/challenge-platform", "captcha-form", "sgcaptcha", "_Incapsula_Resource"].iter().any(|x| html.contains(x))
}

/// Adrese iz mape stranica i je li to popis drugih mapa.
pub fn mapa(b: &[u8]) -> (bool, Vec<String>) {
    let mut raspakirano = Vec::new();
    let b = if b.starts_with(&[0x1f, 0x8b]) { let _ = flate2::read::GzDecoder::new(b).take(40_000_000).read_to_end(&mut raspakirano); &raspakirano[..] } else { b };
    let t = String::from_utf8_lossy(b);
    let adrese = t.split("<loc>").skip(1).take(50_000).filter_map(|x| x.split("</loc>").next()).map(|x| x.trim().trim_start_matches("<![CDATA[").trim_end_matches("]]>").replace("&amp;", "&")).collect();
    (t.contains("<sitemapindex"), adrese)
}

/// Stranice kojih u HTML-u nema kao poveznica: web slozen u pregledniku nosi cijeli izbornik (`id`, `slug`) u podacima
/// stranice. Vrijedi samo oblik adrese koji ista stranica vec koristi u nekoj poveznici (`/slug/id` ili `/slug`).
fn iz_podataka(html: &str, osnova: &Url, veze: &[(Url, String)]) -> Vec<(Url, String)> {
    let mut stavke = Vec::<(String, String, String)>::new();
    for dio in html.split("\"id\":").skip(1).take(5000) {
        let dio = dio.split("\"id\":").next().unwrap_or("").split(['{', '}']).next().unwrap_or("");
        let id: String = dio.trim_start_matches(['"', ' ']).chars().take_while(char::is_ascii_alphanumeric).collect();
        let polje = |ime: &str| dio.split(&format!("\"{ime}\":\"")).nth(1).and_then(|x| x.split('"').next()).map(|x| x.replace("\\u002F", "/"));
        let Some(slug) = polje("slug").filter(|s| !id.is_empty() && !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_')) else { continue };
        stavke.push((slug, id, polje("title").or_else(|| polje("name")).unwrap_or_default()));
    }
    let na_webu = |put: &str| veze.iter().any(|(u, _)| u.host_str() == osnova.host_str() && u.path().trim_end_matches('/') == put);
    let Some(s_brojem) = stavke.iter().find_map(|(s, id, _)| if na_webu(&format!("/{s}/{id}")) { Some(true) } else if na_webu(&format!("/{s}")) { Some(false) } else { None }) else { return vec![] };
    stavke.into_iter().take(1000).filter_map(|(s, id, naziv)| Some((osnova.join(&if s_brojem { format!("/{s}/{id}") } else { format!("/{s}") }).ok()?, naziv.chars().take(200).collect()))).collect()
}

/// Dokumenti u ZIP-u: najvise 12 datoteka, svaka do 20 MB.
pub fn paket(b: &[u8]) -> Vec<Vec<u8>> {
    let Ok(mut a) = zip::ZipArchive::new(std::io::Cursor::new(b)) else { return vec![] };
    let imena: Vec<String> = a.file_names().filter(|n| { let n = n.to_ascii_lowercase(); !n.starts_with("__macosx") && [".pdf", ".docx", ".dotx", ".doc", ".odt"].iter().any(|k| n.ends_with(k)) }).take(12).map(String::from).collect();
    imena.iter().filter_map(|n| { let mut x = vec![]; a.by_name(n).ok()?.take(20 << 20).read_to_end(&mut x).ok()?; Some(x) }).collect()
}

/// Tekst dokumenta prema sadrzaju, ne prema nastavku.
pub async fn dokument(b: Vec<u8>) -> Option<String> {
    if b.starts_with(b"%PDF") { return pdf(b).await }
    tokio::task::spawn_blocking(move || if b.starts_with(b"PK") { docx(&b) } else { Some(doc(&b)) }).await.ok().flatten()
}

pub fn docx(b: &[u8]) -> Option<String> {
    let mut a = zip::ZipArchive::new(std::io::Cursor::new(b)).ok()?;
    let mut x = String::new();
    let ime = ["word/document.xml", "content.xml"].into_iter().find(|n| a.index_for_name(n).is_some())?;
    a.by_name(ime).ok()?.take(30_000_000).read_to_string(&mut x).ok()?;
    let mut out = String::with_capacity(x.len() / 4);
    for dio in x.split('<').skip(1) { let (oznaka, t) = dio.split_once('>')?; if oznaka.starts_with("/w:p") || oznaka.starts_with("/text:") { out.push(' ') } out.push_str(t) }
    Some(out)
}

/// Sto predlozak rada u Wordu propisuje postavkama umjesto recenicom, rijecima iz `oblik.json`. Vrijedi samo za dokument
/// sa sadrzajem (`TOC`): obrazac i naslovnica takodjer imaju font i margine, ali nisu predlozak cijelog rada.
pub fn oblik_predloska(b: &[u8]) -> String {
    let Ok(mut a) = zip::ZipArchive::new(std::io::Cursor::new(b)) else { return String::new() };
    let mut dio = |ime: &str| { let mut x = String::new(); if let Ok(f) = a.by_name(ime) { let _ = f.take(30_000_000).read_to_string(&mut x); } x };
    let (rad, stilovi) = (dio("word/document.xml"), dio("word/styles.xml"));
    if !rad.contains("TOC \\") && !rad.contains("\"Table of Contents\"") { return String::new() }
    let ima = |x: &str| rad.contains(x) || stilovi.contains(x);
    [("<w:rFonts", " font "), ("w:line=\"", " prored "), ("<w:pgMar", " margin ")].iter().filter(|(x, _)| ima(x)).map(|(_, r)| *r).collect()
}

/// Stari `.doc`: citljivi nizovi, jednobajtni ili UTF-16. Dovoljno za presudu, nije vjeran prijepis.
pub fn doc(b: &[u8]) -> String {
    let slovo = |c: char| c.is_alphanumeric() && matches!(c as u32, 0..0x530 | 0x3040..0xA000 | 0xAC00..0xD7A4) || matches!(c, '\u{3000}'..='\u{3002}' | '\u{FF00}'..='\u{FF5E}') || c.is_ascii_punctuation() || c == ' ';
    // Dva latinicna bajta procitana kao UTF-16 lice na kineski znak: takav niz nije tekst.
    let vrijedi = |niz: &str| {
        let istocni: Vec<u32> = niz.chars().map(|c| c as u32).filter(|c| *c >= 0x3040).collect();
        if istocni.is_empty() { return niz.chars().count() >= 12 }
        istocni.len() >= 6 && istocni.iter().filter(|c| matches!(*c & 0xFF, 0x20..0x7F) && matches!(*c >> 8, 0x20..0x7F)).count() * 2 <= istocni.len()
    };
    let mut out = String::new();
    let mut dodaj = |tok: &mut dyn Iterator<Item = char>| {
        let mut niz = String::new();
        for c in tok.chain(['\0']) {
            if slovo(c) { niz.push(c) } else { if vrijedi(&niz) { out.push_str(&niz); out.push(' ') } niz.clear() }
        }
    };
    let par: Vec<u16> = b.chunks_exact(2).map(|x| u16::from_le_bytes([x[0], x[1]])).collect();
    dodaj(&mut char::decode_utf16(par).map(|c| c.unwrap_or('\0')));
    dodaj(&mut encoding_rs::WINDOWS_1250.decode_without_bom_handling(b).0.chars());
    out
}

/// Popplerov `pdftotext` u zasebnom procesu: los PDF ne moze srusiti ni zaustaviti crawler.
pub async fn pdf(b: Vec<u8>) -> Option<String> {
    let mut p = tokio::process::Command::new("pdftotext").args(["-q", "-l", "40", "-enc", "UTF-8", "-", "-"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true).spawn().ok()?;
    let mut ulaz = p.stdin.take()?;
    let pisi = tokio::spawn(async move { let _ = ulaz.write_all(&b).await; });
    let o = tokio::time::timeout(Duration::from_secs(20), p.wait_with_output()).await;
    pisi.abort();
    let o = o.ok()?.ok()?;
    if o.status.success() { Some(String::from_utf8_lossy(&o.stdout).into_owned()) } else { None }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stari_word() {
        let mut b = vec![0xd0, 0xcf, 0x11, 0xe0, 0, 0];
        b.extend("Upute za diplomski rad".encode_utf16().flat_map(u16::to_le_bytes));
        b.extend([0, 0, 1]);
        b.extend(b"Times New Roman 12 tocaka\0");
        assert_eq!(doc(&b).trim(), "Upute za diplomski rad Times New Roman 12 tocaka");
        let kineski: Vec<u8> = "学位论文封面使用宋体".encode_utf16().flat_map(u16::to_le_bytes).chain([0, 0]).collect();
        assert!(doc(&kineski).contains("学位论文封面使用宋体"));
    }
    #[test]
    fn izbornik_iz_podataka_stranice() {
        let u = Url::parse("https://a.hr/").unwrap();
        let podaci = r#"<script>window.S={"nav":[{"id":"136","title":"Studiji","slug":"studiji","subPages":[{"id":"727","title":"Završni i diplomski radovi","slug":"zavrsni-i-diplomski-radovi"}]}]}</script>"#;
        let veze = |poveznica: &str| stranica(&format!("<a href='{poveznica}'>Studiji</a>{podaci}"), &u).veze.iter().map(|(u, _)| u.path().to_string()).collect::<Vec<_>>();
        assert_eq!(veze("/studiji/136"), ["/studiji/136", "/studiji/136", "/zavrsni-i-diplomski-radovi/727"]);
        assert_eq!(veze("/studiji").last().unwrap(), "/zavrsni-i-diplomski-radovi");
        // Bez poveznice koja potvrdi oblik adrese nista se ne nagadja.
        assert_eq!(veze("/o-nama"), ["/o-nama"]);
    }
    #[test]
    fn dokumenti_u_zipu() {
        use std::io::Write;
        let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
        for (ime, sadrzaj) in [("Upute/upute.pdf", "%PDF-1"), ("slika.png", "x"), ("__MACOSX/upute.pdf", "y")] { z.start_file(ime, zip::write::SimpleFileOptions::default()).unwrap(); z.write_all(sadrzaj.as_bytes()).unwrap(); }
        assert_eq!(paket(&z.finish().unwrap().into_inner()), [b"%PDF-1".to_vec()]);
        assert!(paket(b"PK\x03\x04 pokvareno").is_empty());
    }
    #[test]
    fn predlozak_propisuje_postavkama() {
        use std::io::Write;
        let word = |rad: &str| {
            let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
            for (ime, x) in [("word/document.xml", rad), ("word/styles.xml", r#"<w:rFonts w:ascii="Arial"/><w:spacing w:line="360"/>"#)] { z.start_file(ime, zip::write::SimpleFileOptions::default()).unwrap(); z.write_all(x.as_bytes()).unwrap(); }
            z.finish().unwrap().into_inner()
        };
        assert_eq!(oblik_predloska(&word(r#"<w:instrText> TOC \o "1-3" </w:instrText><w:pgMar w:top="1418"/>"#)), " font  prored  margin ");
        assert_eq!(oblik_predloska(&word(r#"<w:pgMar w:top="1418"/>"#)), "", "naslovnica i obrazac nemaju sadrzaj");
        assert_eq!(oblik_predloska(b"%PDF"), "");
    }
    #[test]
    fn html_mapa_i_kodna_stranica() {
        let u = Url::parse("https://a.hr/x/").unwrap();
        let s = stranica("<title> Upute </title><nav>izbornik</nav><p>tijelo</p><script>kod</script><a href='u.pdf#a' title='Upute'>PDF</a><a href='mailto:x'>m</a><embed src='/d/v.pdf'><object data='w.pdf'></object><iframe src='about:blank'></iframe>", &u);
        assert_eq!(s.umetnuto.iter().map(Url::as_str).collect::<Vec<_>>(), ["https://a.hr/d/v.pdf", "https://a.hr/x/w.pdf"]);
        assert_eq!((s.naslov.as_str(), s.veze.len(), s.veze[0].0.as_str(), s.veze[0].1.as_str()), ("Upute", 1, "https://a.hr/x/u.pdf", "PDF Upute"));
        assert!(s.tekst.contains("tijelo") && !s.tekst.contains("izbornik") && !s.tekst.contains("kod"));
        assert_eq!(mapa(b"<urlset><url><loc> https://a.hr/?a=1&amp;b=2 </loc></url></urlset>"), (false, vec!["https://a.hr/?a=1&b=2".into()]));
        assert_eq!(dekodiraj(&[0xef, 0xf0, 0xe8], "text/html; charset=windows-1251"), "при");
    }
}
