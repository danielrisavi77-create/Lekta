//! Cijeli obilazak nad malim lokalnim posluziteljem: robots.txt, razmak, tudja domena, prolazni kvar i drugi krug.
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use svijet::{dohvat::Mreza, obilazak::*, preglednik::Preglednik, raspored::Odmor, rjecnik::{Presuda, Rjecnik}};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const UPUTA: &str = "The thesis must use Times New Roman 12, double spacing and margins of 2.5 cm. Every thesis has a title page, an abstract and a list of references. This applies to each thesis submitted to the faculty.";
type Dnevnik = Arc<Mutex<Vec<(Instant, String, bool)>>>;

async fn posluzitelj(pretraga_radi: bool) -> (String, Dnevnik) {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (adresa, dnevnik) = (format!("http://{}/", l.local_addr().unwrap()), Dnevnik::default());
    let d = dnevnik.clone();
    tokio::spawn(async move {
        loop {
            let (mut s, _) = l.accept().await.unwrap();
            let d = d.clone();
            tokio::spawn(async move {
                let (mut b, mut n) = (vec![0u8; 8192], 0);
                loop {
                    let k = s.read(&mut b[n..]).await.unwrap_or(0);
                    if k == 0 { return }
                    n += k;
                    if !b[..n].ends_with(b"\r\n\r\n") { continue }
                    let z = String::from_utf8_lossy(&b[..n]).to_lowercase();
                    n = 0;
                    let adresa = z.split("host: ").nth(1).and_then(|x| x.split("\r\n").next()).unwrap_or("").to_string();
                    let put = z.split(' ').nth(1).unwrap_or("").to_string();
                    let uvjetno = z.contains("if-none-match: \"a\"");
                    let prvi_put = { let mut d = d.lock().unwrap(); d.push((Instant::now(), put.clone(), uvjetno)); d.iter().filter(|x| x.1 == put).count() == 1 };
                    if put.starts_with("/wp-json") && !pretraga_radi { return }
                    let (kod, t) = match put.as_str() {
                        "/robots.txt" if adresa.starts_with("localhost") => ("200 OK", "User-agent: *\nCrawl-delay: 43200".to_string()),
                        "/robots.txt" => ("200 OK", format!("User-agent: *\nDisallow: /tajno\nSitemap: http://{adresa}/mapa.xml")),
                        "/" => ("200 OK", "<a href='/thesis'>Thesis guidelines</a><a href='/tajno/thesis-guidelines'>Thesis guidelines</a><a href='http://tudje.example/thesis-guidelines'>Thesis guidelines</a><a href='/document'>Thesis guidelines template</a><a href='https://x.sharepoint.com/:b:/s/w/E1?e=a'>Thesis guidelines</a><a href='/info'>Thesis</a><a href='/news'>News</a><img src='/wp-content/x.png'>".to_string()),
                        "/mapa.xml" => ("200 OK", format!("<sitemapindex><sitemap><loc>http://{adresa}/mapa-pages.xml</loc></sitemap></sitemapindex>")),
                        "/mapa-pages.xml" => ("200 OK", format!("<urlset><url><loc>http://{adresa}/guidelines-for-thesis</loc></url></urlset>")),
                        "/guidelines-for-thesis" => ("200 OK", "<title>Thesis</title><embed src='/mapped.pdf'>".to_string()),
                        // Prvi dohvat upute pada: crawler je mora pokusati jos jednom.
                        "/thesis" if prvi_put => ("500 Internal Server Error", String::new()),
                        "/thesis" => ("200 OK", format!("<title>Thesis guidelines</title><p>{UPUTA}</p>")),
                        "/document" => ("200 OK", "<title>Documents</title><embed src='/shown.pdf'><a href='/document/download/7'>Download</a>".to_string()),
                        // Cijeli web u jednoj mapi: uputa je iza vise stranica nego sto odjeljak daje odmah.
                        "/mapa/" => ("200 OK", (1..=9).map(|i| format!("<a href='/static/s{i}'>Department {i}</a>")).collect()),
                        // Pocetna samo upucuje dalje, a cilj ima poveznice tek kad ga slozi preglednik.
                        "/kostur/" => ("200 OK", "<meta http-equiv='Refresh' content='0; URL=/app'>".to_string()),
                        "/app" => ("200 OK", "<title>App</title><script src='/app.js'></script>".to_string()),
                        "/provjera/" => ("200 OK", "<title>Just a moment...</title><script src='/x.js'></script>".to_string()),
                        // Web koji usred obilaska pocne traziti provjeru posjetitelja.
                        "/zid/" => ("200 OK", (1..=6).map(|i| format!("<a href='/zidano/{i}'>Thesis {i}</a>")).collect()),
                        x if x.starts_with("/zidano/") => ("200 OK", "<title>Just a moment...</title><script src='/x.js'></script>".to_string()),
                        "/arhiva/" => ("200 OK", (20..=29).map(|i| format!("<a href='/odjel/{i}'>Department {i}</a>")).chain(["<a href='/odjel/thesis-guidelines'>Thesis guidelines</a>".into()]).collect()),
                        // Pravilnik o studiju otkriva se tek na stranici odjela.
                        "/akti/" => ("200 OK", (1..=9).map(|i| format!("<a href='/akti/{i}'>Department {i}</a>")).collect()),
                        x if x.starts_with("/akti/") && !x.ends_with(".pdf") => ("200 OK", format!("<title>Department</title><a href='{x}.pdf'>Rules of doctoral studies</a>")),
                        "/objave/" => ("200 OK", (1..=9).map(|i| format!("<a href='/akti/{i}'>Studenti {i}</a>")).chain(["<a href='/blog/7/akti'>Propisi i dokumenta</a><a href='/blog/7/gosti'>Studenti u posjetu</a>".into()]).collect()),
                        "/static/s1" => ("200 OK", "<title>Department</title><a href='/thesis'>Thesis guidelines</a>".to_string()),
                        // Posluzitelj koji nakratko zapne usred obilaska.
                        "/zastoj/" => ("200 OK", (1..=5).map(|i| format!("<a href='/spor/{i}'>Thesis {i}</a>")).collect()),
                        x if x.starts_with("/spor/") && d.lock().unwrap().iter().filter(|x| x.1.starts_with("/spor/")).count() <= 4 => ("503 Service Unavailable", String::new()),
                        x if x.starts_with("/static/") || x.starts_with("/spor/") || x.starts_with("/odjel/") => ("200 OK", "<title>Department</title>".to_string()),
                        _ => ("404 Not Found", String::new()),
                    };
                    let o = if uvjetno { "HTTP/1.1 304 Not Modified\r\n\r\n".to_string() } else { format!("HTTP/1.1 {kod}\r\ncontent-type: {}\r\netag: \"a\"\r\ncontent-length: {}\r\n\r\n{t}", if put == "/robots.txt" { "text/plain" } else { "text/html" }, t.len()) };
                    if s.write_all(o.as_bytes()).await.is_err() { return }
                }
            });
        }
    });
    (adresa, dnevnik)
}

fn okolina(krug: u32) -> Arc<Okolina> { s_granicama(krug, 20, 20) }

fn s_granicama(krug: u32, ukupno: usize, zahtjeva: usize) -> Arc<Okolina> {
    let razmak = Duration::from_millis(60);
    Arc::new(Okolina { mreza: Mreza::nova(10, razmak, Duration::from_secs(5), true), rjecnik: Rjecnik::novi(), citaca: tokio::sync::Semaphore::new(2), postavke: Postavke { ukupno, zahtjeva, po_hostu: 20, hostova: 4, rok: Duration::from_secs(10), strpljenje: Duration::from_secs(10), razmak, proba: true, krug }, preglednik: None })
}

#[tokio::test]
async fn pristojan_obilazak_i_drugi_krug() {
    let (url, dnevnik) = posluzitelj(true).await;
    let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url, ..Default::default() };
    let prvi = obidi(u.clone(), vec![], okolina(1)).await;
    assert_eq!((prvi.stanje.as_str(), prvi.upute), ("u redu", 1), "{prvi:?}");
    assert!(prvi.zapisi.iter().any(|z| z.url.ends_with("/thesis") && z.presuda == Some(Presuda::Upute)));
    let d = dnevnik.lock().unwrap().clone();
    let putovi: Vec<&str> = d.iter().map(|x| x.1.as_str()).collect();
    assert_eq!(putovi[0], "/robots.txt");
    assert_eq!((prvi.vanjskih, prvi.zapisi.iter().filter(|z| z.presuda == Some(Presuda::Vanjsko)).count()), (1, 1), "uputa u oblaku samo se zapisuje");
    assert!(putovi.contains(&"/thesis") && !putovi.iter().any(|p| p.contains("tajno") || p.contains("news")), "{putovi:?}");
    assert!(["/shown.pdf", "/document/download/7"].iter().all(|p| putovi.contains(p)), "umetnuti dokument i gumb za preuzimanje: {putovi:?}");
    assert!(putovi.contains(&"/mapped.pdf"), "stranica iz karte unutar karte i dokument na njoj: {putovi:?}");
    assert_eq!(putovi.iter().filter(|p| p.starts_with("/wp-json")).count(), 1, "nakon prvog 404 pretraga staje: {putovi:?}");
    assert!(d.windows(2).all(|w| w[1].0 - w[0].0 >= Duration::from_millis(55)), "razmak");

    dnevnik.lock().unwrap().clear();
    let mut nedostupna = prvi.zapisi.iter().find(|z| z.url.ends_with("/thesis")).unwrap().clone();
    nedostupna.url = nedostupna.url.replace("/thesis", "/uputa-bez-poveznice");
    nedostupna.sha = "druga".into();
    let staro: Vec<Zapis> = prvi.zapisi.iter().cloned().chain([nedostupna.clone()]).collect();
    let drugi = obidi(u.clone(), staro, okolina(2)).await;
    assert_eq!((drugi.stanje.as_str(), drugi.upute), ("u redu", 2), "neprocitana uputa ostaje iz prijasnjeg kruga");
    assert_eq!(drugi.zapisi.len(), prvi.zapisi.len() + 1, "nijedan zapis dvaput");
    assert_eq!(obidi(u, vec![nedostupna], okolina(20)).await.upute, 1, "nakon trinaest krugova zastarjela uputa otpada");
    assert!(dnevnik.lock().unwrap().iter().any(|x| x.1 == "/" && x.2), "drugi krug mora pitati uvjetno");
}

#[tokio::test]
async fn granica_po_hostu_i_za_ustanovu() {
    for (ukupno, po_hostu, najvise) in [(20, 2, 3), (2, 20, 2)] {
        let (url, dnevnik) = posluzitelj(true).await;
        let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url, ..Default::default() };
        obidi(u, vec![], s_granicama(1, ukupno, po_hostu)).await;
        // `robots.txt` se broji ustanovi, ali ne hostu.
        assert_eq!(dnevnik.lock().unwrap().len(), najvise, "ukupno {ukupno}, po hostu {po_hostu}");
    }
}

#[tokio::test]
async fn spora_pretraga_ne_odbacuje_web() {
    let (url, dnevnik) = posluzitelj(false).await;
    let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url, ..Default::default() };
    obidi(u, vec![], okolina(1)).await;
    let d = dnevnik.lock().unwrap();
    assert!(d.iter().any(|x| x.1 == "/info"), "obicne stranice citaju se i kad pretraga ne odgovara: {d:?}");
}

async fn obilazak_puta(put: &str) -> Vec<String> {
    let (url, dnevnik) = posluzitelj(true).await;
    let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url: format!("{}{put}/", url), ..Default::default() };
    obidi(u, vec![], s_granicama(1, 60, 60)).await;
    let d = dnevnik.lock().unwrap();
    d.iter().map(|x| x.1.clone()).collect()
}

#[tokio::test]
async fn web_u_jednoj_mapi_cita_se_do_kraja() {
    let d = obilazak_puta("mapa").await;
    assert_eq!(d.iter().filter(|x| x.starts_with("/static/")).count(), 9, "{d:?}");
    // Uputa je samo na stranici s kraja reda.
    assert!(d.iter().any(|x| x == "/thesis"), "{d:?}");
}

#[tokio::test]
async fn kratki_zastoj_ne_prekida_obilazak() {
    let d = obilazak_puta("zastoj").await;
    assert!((1..=5).all(|i| d.iter().any(|x| *x == format!("/spor/{i}"))), "{d:?}");
}

/// Lazni preglednik: na svaku adresu vraca istu slozenu stranicu, a `ugasi` se gasi pri prvoj.
fn lazni_preglednik(ugasi: bool) -> Preglednik {
    let kod = format!("const r=require('readline').createInterface({{input:process.stdin}});r.on('line',l=>{{if({ugasi})process.exit(0);const {{id,url}}=JSON.parse(l);const t=new URL('/thesis',url).href;console.log(JSON.stringify({{id,stranica:{{url,title:'App',text:'',links:[{{href:t,text:'Thesis guidelines'}},{{href:url+'#/thesis-guidelines',text:'Thesis'}},{{href:'javascript:x',text:'Thesis'}}]}}}}))}})");
    Preglednik::pokreni("node", &["-e", &kod], 2).unwrap()
}

async fn obidi_s_preglednikom(put: &str, preglednik: Option<Preglednik>) -> (Ishod, Vec<String>) {
    let (url, dnevnik) = posluzitelj(true).await;
    let mut o = Arc::into_inner(s_granicama(1, 20, 20)).unwrap();
    o.preglednik = preglednik;
    let o = Arc::new(o);
    let i = obidi(Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url: format!("{url}{put}/"), ..Default::default() }, vec![], o.clone()).await;
    let d = dnevnik.lock().unwrap().iter().map(|x| x.1.clone()).collect();
    if put == "provjera" { assert_eq!(o.preglednik.as_ref().unwrap().iscrtano.load(std::sync::atomic::Ordering::Relaxed), 0, "provjera posjetitelja ne otvara se u pregledniku") }
    (i, d)
}

#[tokio::test]
async fn stranicu_bez_poveznica_slaze_preglednik() {
    let (bez, _) = obidi_s_preglednikom("kostur", None).await;
    assert_eq!((bez.stanje.as_str(), bez.upute), ("trazi preglednik", 0), "{bez:?}");
    let (s, putovi) = obidi_s_preglednikom("kostur", Some(lazni_preglednik(false))).await;
    assert_eq!((s.stanje.as_str(), s.upute), ("u redu", 1), "{s:?}");
    assert!(s.web.ends_with("/app") && putovi.contains(&"/thesis".to_string()), "{putovi:?}");
    let pocetna = s.zapisi.iter().find(|z| z.vrsta == Vrsta::Pocetna).unwrap();
    assert!(pocetna.etag.is_none(), "kostur se iduci krug mora ponovno sloziti");
    assert!(s.zapisi.iter().any(|z| z.url.ends_with("#/thesis-guidelines")), "stranica iza `#/` je zasebna: {s:?}");
    let (pao, _) = obidi_s_preglednikom("kostur", Some(lazni_preglednik(true))).await;
    assert_eq!(pao.stanje, "trazi preglednik", "pad preglednika ne rusi obilazak");
}

#[tokio::test]
async fn provjera_posjetitelja_se_ne_zaobilazi() {
    let (s, _) = obidi_s_preglednikom("provjera", Some(lazni_preglednik(false))).await;
    assert_eq!((s.stanje.as_str(), s.upute), ("zastita od robota", 0), "{s:?}");
}

#[tokio::test]
async fn web_koji_odbije_robota_ostavlja_se_na_miru() {
    let (s, putovi) = obidi_s_preglednikom("zid", None).await;
    assert_eq!(putovi.iter().filter(|x| x.starts_with("/zidano/")).count(), 2, "{putovi:?}");
    assert!(!s.dovrseno && s.propusteno.iter().any(|x| x.1.starts_with(PREKINUT)), "{s:?}");
    let odmor = Odmor::nakon(None, &s, "", 0).unwrap();
    assert!(odmor.traje(86_400, true));
    let miran = odmor.ishod("HR", s.zapisi.clone());
    assert_eq!((miran.stanje, miran.upute, miran.zahtjeva, miran.zapisi.len()), (s.stanje, s.upute, 0, s.zapisi.len()));
}

#[tokio::test]
async fn jalov_odjeljak_cita_se_uzorkom_a_uputa_iz_njega_uvijek() {
    let (url, dnevnik) = posluzitelj(true).await;
    let vijest = |i: usize| Zapis { ustanova: "u".into(), url: format!("{url}odjel/{i}"), vrsta: Vrsta::Stranica, sha: i.to_string(), etag: None, izmjena: None, krug: 1, mirno: 0, presuda: Some(Presuda::Ne), naziv: String::new(), veze: vec![] };
    let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url: format!("{url}arhiva/"), ..Default::default() };
    for (poznato, procitano) in [(0, 10), (12, 3)] {
        dnevnik.lock().unwrap().clear();
        let s = obidi(u.clone(), (0..poznato).map(vijest).collect(), s_granicama(2, 40, 40)).await;
        let d: Vec<String> = dnevnik.lock().unwrap().iter().map(|x| x.1.clone()).collect();
        assert_eq!(d.iter().filter(|x| x.starts_with("/odjel/2")).count(), procitano, "{d:?}");
        assert!(d.contains(&"/odjel/thesis-guidelines".to_string()) && s.dovrseno, "{s:?}");
    }
}

#[tokio::test]
async fn adresa_iz_javnog_popisa_cita_se_uz_ista_pravila() {
    let (url, dnevnik) = posluzitelj(true).await;
    let kandidati = vec![format!("{url}thesis"), format!("{url}tajno/thesis-guidelines"), "http://tudje.example/thesis-guidelines".into()];
    let s = obidi(Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url: format!("{url}static/s2"), kandidati, ..Default::default() }, vec![], okolina(1)).await;
    let d: Vec<String> = dnevnik.lock().unwrap().iter().map(|x| x.1.clone()).collect();
    assert!(s.upute == 1 && d.contains(&"/thesis".to_string()) && !d.iter().any(|x| x.starts_with("/tajno")), "{s:?} {d:?}");
}

#[tokio::test]
async fn poznato_ceka_novo_a_dvije_ustanove_dijele_ritam_hosta() {
    let (url, dnevnik) = posluzitelj(true).await;
    let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url, ..Default::default() };
    // Granica je manja od weba: drugi krug mora poceti od stranica koje prvi nije stigao procitati.
    let web = Ustanova { url: format!("{}mapa/", u.url), ..u.clone() };
    let mut staro = vec![];
    for (krug, najmanje) in [(1, 3), (2, 6)] {
        staro = obidi(web.clone(), staro, s_granicama(krug, 40, 8)).await.zapisi;
        let procitano = staro.iter().filter(|z| z.url.contains("/static/")).count();
        assert!(procitano >= najmanje, "krug {krug}: {procitano} {:?}", dnevnik.lock().unwrap());
    }

    dnevnik.lock().unwrap().clear();
    let o = okolina(1);
    tokio::join!(obidi(u.clone(), vec![], o.clone()), obidi(Ustanova { id: "v".into(), ..u }, vec![], o));
    let d = dnevnik.lock().unwrap();
    assert!(d.len() > 20 && d.windows(2).all(|w| w[1].0 - w[0].0 >= Duration::from_millis(55)), "razmak vrijedi za host, ne za ustanovu");
}

/// Obilazak sazna za `Crawl-delay` dok njegov drugi zahtjev istom hostu (`www.` i bez njega) jos traje.
#[tokio::test]
async fn crawl_delay_ne_ceka_zahtjev_u_tijeku() {
    let (url, _) = posluzitelj(true).await;
    let (m, znano) = (Mreza::nova(10, Duration::from_millis(1), Duration::from_secs(5), true), Default::default());
    let mut u_tijeku = Box::pin(m.dohvati(&url, "127.0.0.1", "", &znano, 1 << 20));
    assert!(futures::poll!(&mut u_tijeku).is_pending());
    tokio::time::timeout(Duration::from_secs(1), async { m.uspori("127.0.0.1", Duration::from_millis(300)) }).await.expect("uspori ne smije cekati zahtjev u tijeku");
    u_tijeku.await;
    let t = Instant::now();
    m.dohvati(&url, "127.0.0.1", "", &znano, 1 << 20).await;
    assert!(t.elapsed() >= Duration::from_millis(290), "razmak iz robots.txt mora vrijediti vec za iduci zahtjev");
}

/// Ni stanka od dvanaest sati ni preglednik koji nikad ne odgovori ne smiju zadrzati krug.
#[tokio::test]
async fn zaglavljen_web_zavrsava_u_roku() {
    let (url, dnevnik) = posluzitelj(true).await;
    let u = |url: String| Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url, ..Default::default() };
    let i = tokio::time::timeout(Duration::from_secs(5), obidi(u(url.replace("127.0.0.1", "localhost")), vec![], okolina(1))).await.expect("stanka dulja od roka ne ceka se");
    assert_eq!((i.dovrseno, dnevnik.lock().unwrap().len()), (false, 2), "{i:?}");
    assert!(i.propusteno.iter().any(|x| x.1.contains("dulja je od roka")), "{i:?}");
    let mut o = Arc::into_inner(okolina(1)).unwrap();
    (o.postavke.rok, o.postavke.strpljenje) = (Duration::from_secs(1), Duration::from_secs(1));
    o.preglednik = Some(Preglednik::pokreni("node", &["-e", "process.stdin.resume()"], 1).unwrap());
    let i = tokio::time::timeout(Duration::from_secs(5), obidi(u(format!("{url}kostur/")), vec![], Arc::new(o))).await.expect("nijemi preglednik ne smije zadrzati web");
    assert!(!i.dovrseno, "{i:?}");
}

#[tokio::test]
async fn web_bez_upute_dobiva_cijeli_broj_zahtjeva() {
    let (url, dnevnik) = posluzitelj(true).await;
    let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url: format!("{url}arhiva/"), ..Default::default() };
    let uputa = Zapis { ustanova: "u".into(), url: format!("{url}thesis"), vrsta: Vrsta::Stranica, sha: "x".into(), etag: None, izmjena: None, krug: 1, mirno: 0, presuda: Some(Presuda::Upute), naziv: "Thesis guidelines".into(), veze: vec![] };
    for (staro, sve) in [(vec![], true), (vec![uputa], false)] {
        dnevnik.lock().unwrap().clear();
        let mut o = Arc::into_inner(s_granicama(2, 40, 40)).unwrap();
        o.postavke.po_hostu = 5;
        obidi(u.clone(), staro, Arc::new(o)).await;
        let odjeli = dnevnik.lock().unwrap().iter().filter(|x| x.1.starts_with("/odjel/2")).count();
        assert_eq!(odjeli == 10, sve, "procitano odjela: {odjeli}");
    }
}

#[tokio::test]
async fn popis_propisa_medju_objavama_cita_se_prije_stranica_za_studente() {
    let (url, dnevnik) = posluzitelj(true).await;
    obidi(Ustanova { id: "u".into(), drzava: "ME".into(), jezik: "sr,hr".into(), url: format!("{url}objave/"), ..Default::default() }, vec![], s_granicama(1, 60, 60)).await;
    let d: Vec<String> = dnevnik.lock().unwrap().iter().map(|x| x.1.clone()).collect();
    let red = |put: &str| d.iter().position(|x| x.starts_with(put)).unwrap_or(usize::MAX);
    assert!(red("/blog/7/akti") < red("/akti/") && red("/akti/") < red("/blog/7/gosti"), "{d:?}");
}

/// Web s nadjenom uputom prestaje na redovnom broju zahtjeva, ali pravilnik koji je vec otkrio ipak procita.
#[tokio::test]
async fn otkriven_pravilnik_cita_se_i_preko_redovnog_broja() {
    let (url, dnevnik) = posluzitelj(true).await;
    let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url: format!("{url}akti/"), ..Default::default() };
    let uputa = Zapis { ustanova: "u".into(), url: format!("{url}thesis"), vrsta: Vrsta::Stranica, sha: "x".into(), etag: None, izmjena: None, krug: 1, mirno: 0, presuda: Some(Presuda::Upute), naziv: "Thesis guidelines".into(), veze: vec![] };
    for po_hostu in 12..=15 {
        dnevnik.lock().unwrap().clear();
        let mut o = Arc::into_inner(s_granicama(2, 60, 60)).unwrap();
        o.postavke.po_hostu = po_hostu;
        obidi(u.clone(), vec![uputa.clone()], Arc::new(o)).await;
        let d: Vec<String> = dnevnik.lock().unwrap().iter().map(|x| x.1.clone()).collect();
        let odjeli: Vec<&String> = d.iter().filter(|x| x.starts_with("/akti/") && x.len() == 7).collect();
        assert!(!odjeli.is_empty() && odjeli.len() < 9 && odjeli.iter().all(|x| d.contains(&format!("{x}.pdf"))), "{po_hostu}: {d:?}");
    }
}

#[tokio::test]
async fn nova_rijec_vrijedi_i_na_nepromijenjenoj_stranici() {
    // Stranica se nije mijenjala (304), a zapis iz starog rjecnika nema poveznicu na uputu.
    for (promijenjen, upute) in [(false, 0), (true, 1)] {
        let (url, _) = posluzitelj(true).await;
        let u = Ustanova { id: "u".into(), drzava: "HR".into(), jezik: "en".into(), url: format!("{url}static/s1"), ..Default::default() };
        let mut z = Zapis { ustanova: "u".into(), url: format!("{url}static/s1"), vrsta: Vrsta::Pocetna, sha: "x".into(), etag: Some("\"a\"".into()), izmjena: None, krug: 5, mirno: 3, presuda: None, naziv: String::new(), veze: vec![] };
        if promijenjen { z.zastari(6) }
        assert_eq!(obidi(u, vec![z], okolina(6)).await.upute, upute, "rjecnik promijenjen: {promijenjen}");
    }
    let mut d = Zapis { ustanova: "u".into(), url: "https://x.hr/a.pdf".into(), vrsta: Vrsta::Dokument, sha: "x".into(), etag: Some("a".into()), izmjena: None, krug: 5, mirno: 3, presuda: Some(Presuda::Ne), naziv: String::new(), veze: vec![] };
    d.zastari(6);
    assert_eq!((d.krug, d.mirno, d.etag.is_some()), (5, 3, true), "dokument nema poveznica pa se ne preuzima ponovno");
}
