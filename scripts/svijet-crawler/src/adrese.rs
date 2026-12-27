//! Adrese: pripadnost ustanovi, zabranjena odredista i kljuc bez ponavljanja.
use spider::url::{Host, Url};
use std::net::IpAddr;

pub fn domena(host: &str) -> Option<&str> { psl::domain_str(host) }

/// Web same ustanove. Fakultet na poddomeni sveucilista ne smije dobiti upute drugog fakulteta s iste domene, pa se
/// skidaju samo opce oznake ispred imena; sveuciliste na vlastitoj domeni i dalje obuhvaca sve svoje poddomene.
pub fn svoj(host: &str) -> &str {
    let najmanje = domena(host).map_or(host.len(), str::len);
    let mut h = host;
    while let Some((oznaka, ostatak)) = h.split_once('.') {
        let opca = matches!(oznaka, "web" | "w3" | "en" | "eng" | "english" | "hr" | "sr" | "home" | "honlap" | "international" | "stari" | "old" | "portal" | "sveuciliste") || oznaka.strip_prefix("www").is_some_and(|x| x.chars().all(|c| c.is_ascii_digit()));
        if ostatak.len() < najmanje || !opca { break }
        h = ostatak;
    }
    h
}

pub fn na_webu(host: &str, web: &str) -> bool { host == web || host.strip_suffix(web).is_some_and(|x| x.ends_with('.')) }

/// Samo javno ime na uobicajenom portu: tudja poveznica ne smije voditi u privatnu mrezu.
pub fn javna(url: &Url, proba: bool) -> bool {
    if proba { return true }
    matches!(url.scheme(), "http" | "https") && url.username().is_empty() && url.password().is_none() && url.port().is_none()
        && matches!(url.host(), Some(Host::Domain(d)) if psl::suffix(d.as_bytes()).is_some_and(|s| s.is_known()) && domena(d).is_some())
}

pub fn privatna(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => { let o = a.octets(); a.is_private() || a.is_loopback() || a.is_link_local() || a.is_unspecified() || a.is_broadcast() || a.is_multicast() || a.is_documentation() || o[0] == 0 || o[0] >= 240 || (o[0] == 100 && (64..128).contains(&o[1])) || (o[0] == 192 && o[1] == 0 && o[2] == 0) || (o[0] == 198 && (18..20).contains(&o[1])) }
        IpAddr::V6(a) => match a.to_ipv4_mapped() {
            Some(v4) => privatna(IpAddr::V4(v4)),
            None => { let s = a.segments(); a.is_loopback() || a.is_unspecified() || a.is_multicast() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfe80 || (s[0] == 0x64 && s[1] == 0xff9b) }
        },
    }
}

/// Pohrane u oblaku: poveznicu na uputu otvara covjek.
pub fn oblak(host: &str) -> bool { ["sharepoint.com", "drive.google.com", "docs.google.com", "1drv.ms", "onedrive.live.com", "dropbox.com"].iter().any(|d| na_webu(host, d)) }

/// Repozitoriji i katalozi cuvaju tudje radove, ne upute; prijava i posta nemaju javnog sadrzaja.
pub fn preskoci_host(host: &str) -> bool {
    host.split('.').any(|d| matches!(d, "repository" | "repositorio" | "repozitorij" | "repository2" | "eprints" | "dspace" | "etd" | "etheses" | "theses" | "opac" | "catalog" | "catalogue" | "katalog" | "mail" | "webmail" | "moodle" | "login" | "sso" | "auth" | "idp" | "journals" | "journal" | "ojs" | "digilib" | "archive" | "jobs" | "news" | "events" | "shop"))
}

const PRESKOCI: [&str; 25] = ["jpg", "jpeg", "png", "gif", "svg", "webp", "ico", "css", "js", "mp3", "mp4", "avi", "mov", "rar", "7z", "exe", "xls", "xlsx", "ppt", "pptx", "csv", "ics", "rss", "xml", "json"];

/// Ista stranica za svaku godinu (`nastavni_plan?ak=2023`) trosi zahtjeve koje trebaju stranice s uputama.
fn godina(v: &str) -> bool { v.len() >= 4 && v.split(['-', '/', '_']).all(|x| matches!(x.len(), 2 | 4) && x.bytes().all(|c| c.is_ascii_digit())) && v.get(..4).and_then(|x| x.parse::<u32>().ok()).is_some_and(|x| (1990..2100).contains(&x)) }

pub fn nastavak(url: &Url) -> String {
    let ime = url.path().rsplit('/').next().unwrap_or("");
    ime.rsplit_once('.').map(|(_, n)| n.to_ascii_lowercase()).filter(|n| n.len() <= 5).unwrap_or_default()
}
pub fn dokument(url: &Url) -> bool {
    matches!(nastavak(url).as_str(), "pdf" | "doc" | "docx" | "dotx" | "dot" | "odt" | "rtf")
}
/// Upute i predlozak ponekad su zajedno u ZIP-u; cita se samo onaj ciji naziv vec kaze da je uputa za rad.
pub fn paket(url: &Url) -> bool { nastavak(url) == "zip" }
/// Gumb za preuzimanje bez nastavka datoteke (`/document/download/226`).
pub fn preuzimanje(url: &Url) -> bool { url.path_segments().is_some_and(|mut p| p.any(|x| matches!(x, "download" | "preuzmi" | "preuzimanje"))) }
/// Prijava i dijeljenje vode na istu stranicu pod beskonacno mnogo adresa.
pub fn prijava(url: &Url) -> bool { url.query().is_some_and(|q| { let q = q.to_ascii_lowercase(); ["returnurl=", "redirect", "frompage=", "replytocom=", "add-to-cart", "share="].iter().any(|x| q.contains(x)) }) }
/// Promjena pisma ili jezika nosi cijelu adresu iste stranice (`promjena_pisma.php?url=http://...`), pa bi se svaka citala vise puta.
/// Preglednik dokumenta (`viewer?file=.../uputa.pdf`) ostaje.
pub fn ponovljena(url: &Url) -> bool {
    let host = |u: &Url| u.host_str().map(|h| h.trim_start_matches("www.").to_string());
    url.query_pairs().any(|(_, v)| v.starts_with("http") && Url::parse(&v).is_ok_and(|x| host(&x).is_some() && host(&x) == host(url) && !dokument(&x)))
}
/// Moodle pod drugim imenom (`digit.tvz.hr/mod/book/view.php`) ima tisuce stranica predmeta, a upute drzi iza prijave.
pub fn preskoci_datoteku(url: &Url) -> bool { PRESKOCI.contains(&nastavak(url).as_str()) || (url.path().contains("/mod/") || url.path().contains("/course/")) && url.path().ends_with("/view.php") }
/// Jezici na koje sveucilista prevode svoj web; prvi dio puta s tudjim kodom je prijevod iste stranice.
const PRIJEVODI: [&str; 32] = ["en", "eng", "english", "bs", "hr", "sr", "sl", "mk", "sq", "hu", "it", "de", "fr", "es", "pt", "ro", "bg", "el", "cs", "sk", "pl", "uk", "ru", "tr", "nl", "sv", "zh", "ja", "ko", "ar", "cnr", "me"];
/// Prijevod, filtar (`?c[0]=21`) i daljnje stranice popisa ponavljaju ono sto vec stoji na jeziku ustanove.
pub fn sporedna(url: &Url, jezik: &str) -> bool {
    let glavni = jezik.split(',').next().unwrap_or("");
    // Srodni jezici u BiH, Srbiji i Crnoj Gori cesto su ravnopravne inacice, a ne prijevod.
    let nas = |x: &str| x.get(..2) == glavni.get(..2) || jezik.split(',').any(|j| j == x) || matches!(glavni, "bs" | "sr" | "cnr") && matches!(x, "bs" | "sr" | "hr" | "cnr" | "me");
    !glavni.is_empty() && url.path_segments().and_then(|mut p| p.next()).is_some_and(|x| PRIJEVODI.contains(&x) && !nas(x))
        || url.query_pairs().any(|(k, v)| matches!(&*k, "page" | "paged" | "stranica") && v.parse::<u32>().is_ok() || k.contains('[') || godina(&v))
}

/// Zbirka dokumenata iste ustanove na drugoj domeni (`foi.unizg.hr/hr/dokumenti` vodi na `dokumenti.foi.hr`): isto
/// ime ustanove i ista drzavna domena. Tudji web na koji ustanova samo upucuje to nije.
pub fn preseljena(web: &str, cilj: &str) -> bool {
    let ime = web.split('.').next().unwrap_or("");
    ime.len() >= 3 && web.rsplit('.').next() == cilj.rsplit('.').next() && !preskoci_host(cilj) && domena(cilj).and_then(|d| d.split('.').next()) == Some(ime)
}

/// Naslovnica drugog hosta: na webu sveucilista to je obicno fakultet, pa ide rano i s punom dubinom.
pub fn naslovnica(url: &Url) -> bool { url.path().len() <= 1 && url.query().is_none() }

pub fn put_iza_ljestve(f: &str) -> bool { f.trim_start_matches('!').strip_prefix('/').is_some_and(|x| !x.is_empty()) }

pub fn kljuc(url: &Url) -> String {
    let host = url.host_str().unwrap_or("").trim_start_matches("www.");
    let mut k = format!("{host}{}", url.path().trim_end_matches('/'));
    // Web slozen u pregledniku zna drzati stranice iza `#/`: samo je tada dio iza `#` zasebna adresa.
    if let Some(f) = url.fragment().filter(|f| put_iza_ljestve(f)) { k.push('#'); k.push_str(f) }
    if let Some(p) = url.port() { k = format!("{p}:{k}") }
    if let Some(q) = url.query() { let q: Vec<&str> = q.split('&').filter(|x| !x.is_empty() && !x.starts_with("utm_") && !x.starts_with("@=") && !x.starts_with("amp=") && !x.starts_with("noamp=") && (!x.starts_with("lang=") || *x == "lang=en")).collect(); if !q.is_empty() { k.push('?'); k.push_str(&q.join("&")) } }
    k
}

fn citljiv(put: &str) -> String { spider::percent_encoding::percent_decode_str(put).decode_utf8_lossy().into_owned() }

/// Naziv za rjecnik (tekst poveznice i zadnji dio adrese) i mjesto (ostatak puta), bez domene.
pub fn naziv_i_mjesto(tekst: &str, url: &Url) -> (String, String) {
    let put = url.path().trim_end_matches('/');
    let (mjesto, ime) = put.rsplit_once('/').unwrap_or(("", put));
    (format!("{tekst} {} {}", citljiv(ime), citljiv(url.query().unwrap_or(""))), citljiv(mjesto))
}

/// Vijesti i objave s datumom u adresi rijetko su upute, a ima ih na tisuce.
pub fn vijest(url: &Url) -> bool {
    let dijelovi: Vec<&str> = url.path().split('/').collect();
    dijelovi.windows(2).any(|w| w[0].len() == 4 && w[0].starts_with("20") && w[0].bytes().all(|b| b.is_ascii_digit()) && matches!(w[1].len(), 1..=4) && w[1].bytes().all(|b| b.is_ascii_digit()))
        || dijelovi.iter().any(|d| ["news", "article", "event", "blog", "vijesti", "novosti", "novice", "aktuell", "actualite", "noticia", "notizie", "aktualnosci", "aktuality", "haber", "berita"].iter().any(|x| d.to_ascii_lowercase().starts_with(x)))
}

/// Dio weba kojem adresa pripada, da jedan popis radova ne pojede cijeli proracun ustanove.
pub fn odjeljak(url: &Url) -> String {
    // Stariji sustavi drze cijeli web na jednoj putanji: ondje je dio weba u upitu (`/?studenti&pravilnici`).
    if let Some(q) = url.query().filter(|_| url.path() == "/" || url.path().contains(".php") || url.path().contains(".asp")) { return format!("{}{}?{}", url.host_str().unwrap_or(""), url.path(), q.rsplit_once('&').map_or("", |x| x.0)) }
    let put = url.path().trim_end_matches('/').rsplit_once('/').map_or("", |x| x.0);
    // Niz brojeva (`/predmet/9/1/1/2004/`) isti je popis kolegija, a ne novi dio weba za svaki smjer i godinu.
    let broj = |d: Option<&&str>| d.is_some_and(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()));
    let dijelovi: Vec<&str> = put.split('/').collect();
    let niz = (1..dijelovi.len()).find(|&i| broj(dijelovi.get(i)) && broj(dijelovi.get(i + 1)));
    format!("{}{}", url.host_str().unwrap_or(""), niz.map_or(put.to_string(), |i| dijelovi[..=i - 1].join("/")))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn odredista() {
        for (u, da) in [("https://www.fpzg.unizg.hr/a", true), ("http://127.0.0.1/", false), ("http://localhost/", false), ("http://a.internal/", false), ("https://a.hr:8443/", false), ("https://x:y@a.hr/", false), ("http://[::1]/", false), ("ftp://a.hr/", false), ("http://metadata/", false)] {
            assert_eq!(javna(&Url::parse(u).unwrap(), false), da, "{u}");
        }
        let k = |u: &str| kljuc(&Url::parse(u).unwrap());
        assert!(k("https://a.hr/x?@=2x") == k("https://a.hr/x") && k("https://a.hr/?a&lang=hr") == k("https://a.hr/?a") && k("https://a.hr/?a&lang=en") != k("https://a.hr/?a"));
        assert!(prijava(&Url::parse("https://a.hr/prijava?returnurl=/x").unwrap()) && !prijava(&Url::parse("https://a.hr/?prijava").unwrap()));
        let p = |u: &str| ponovljena(&Url::parse(u).unwrap());
        assert!(p("https://www.x.me/pismo.php?url=http://x.me/upute") && !p("https://x.me/viewer?file=https://x.me/uputa.pdf") && !p("https://x.me/?izvor=https://y.me/upute"));
        let s = |u: &str, j| sporedna(&Url::parse(u).unwrap(), j);
        assert!(s("https://a.hr/en/library", "hr") && !s("https://a.hr/en/library", "en") && s("https://a.hr/mk/akti", "hr") && !s("https://a.hr/hr/akti", "hr") && !s("https://a.ba/hr/akti", "bs") && s("https://a.ba/en/akti", "bs") && s("https://a.hr/x?page=2", "hr") && !s("https://a.hr/entomologija?page=o-nama", "hr"));
        assert!(preskoci_datoteku(&Url::parse("https://digit.a.hr/mod/book/view.php?id=2").unwrap()) && !preskoci_datoteku(&Url::parse("https://a.hr/studij/view.php").unwrap()));
        let o = |u: &str| odjeljak(&Url::parse(u).unwrap());
        assert!(o("https://a.me/predmet/9/1/1/2004/21-zavrsni-rad") == "a.me/predmet" && o("https://a.me/predmet/5/2/1/2012/7-rad") == "a.me/predmet" && o("https://a.me/objava/blog/3/objava/20-x") == "a.me/objava/blog/3/objava");
        assert_ne!(odjeljak(&Url::parse("https://a.hr/?studenti&x").unwrap()), odjeljak(&Url::parse("https://a.hr/?znanost&x").unwrap()));
        assert!(preseljena("foi.unizg.hr", "dokumenti.foi.hr") && !preseljena("foi.unizg.hr", "www.unizg.hr") && !preseljena("foi.unizg.hr", "foi.com") && !preseljena("foi.unizg.hr", "login.foi.hr") && !preseljena("fer.unizg.hr", "dokumenti.foi.hr"));
        for ip in ["10.1.1.1", "169.254.169.254", "::ffff:127.0.0.1", "fd00::1", "100.64.0.1"] { assert!(privatna(ip.parse().unwrap()), "{ip}") }
        assert!(!privatna("161.53.72.1".parse().unwrap()));
        assert_eq!(domena("law.ox.ac.uk"), Some("ox.ac.uk"));
        for (u, da) in [("https://d.hr/document/download/226", true), ("https://d.hr/downloads", false)] { assert_eq!(preuzimanje(&Url::parse(u).unwrap()), da, "{u}") }
        assert!(sporedna(&Url::parse("https://d.hr/document/?c%5B0%5D=21&f=").unwrap(), "hr") && !sporedna(&Url::parse("https://d.hr/document/?f=").unwrap(), "hr"));
        for (u, x) in [("?ak=2023", true), ("?year=2025-2026", true), ("?god=2025/26", true), ("?id=20231", false), ("?id=1204", false), ("?alias=diplomski_ispiti", false)] { assert_eq!(sporedna(&Url::parse(&format!("https://f.hr/plan{u}")).unwrap(), "hr"), x, "{u}") }
        for (u, da) in [("https://gf.unsa.ba/", true), ("https://gf.unsa.ba", true), ("https://gf.unsa.ba/studij", false), ("https://gf.unsa.ba/?p=1", false)] { assert_eq!(naslovnica(&Url::parse(u).unwrap()), da, "{u}") }
        for (h, w) in [("www.grf.unizg.hr", "grf.unizg.hr"), ("www.unizg.hr", "unizg.hr"), ("web.kifst.unist.hr", "kifst.unist.hr"), ("www2.scpo.si", "scpo.si"), ("en.kg.ac.rs", "kg.ac.rs"), ("www.hr", "www.hr"), ("127.0.0.1", "127.0.0.1")] { assert_eq!(svoj(h), w) }
        assert!(na_webu("mapmf.pmf.unizg.hr", "pmf.unizg.hr") && !na_webu("kbf.unizg.hr", "grf.unizg.hr") && !na_webu("xgrf.unizg.hr", "grf.unizg.hr") && na_webu("kbf.unizg.hr", "unizg.hr"));
    }
}
