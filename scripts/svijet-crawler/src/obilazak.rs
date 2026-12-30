//! Obilazak jedne ustanove: najbolje poveznice prve, najvise nekoliko poddomena odjednom, svaka svojim ritmom.
use crate::adrese::*;
use crate::citaj;
use crate::dohvat::{Mreza, Odgovor};
use crate::iskustvo::Iskustvo;
use crate::preglednik::Preglednik;
use crate::raspored::ZASTITA;
use crate::rjecnik::{Presuda, Rjecnik};
use crate::robots::Robots;
use futures::stream::{FuturesUnordered, StreamExt};
use serde::{Deserialize, Serialize};
use spider::url::Url;
use spider::utils::etag_cache::ETagCache;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;

/// `jos`: druge jedinice istog weba (oznaka, adresa); `tudji`: poddomene koje cita njihova vlastita ustanova (`jedinice.rs`).
#[derive(Deserialize, Clone, Debug, Default)]
pub struct Ustanova { pub id: String, pub drzava: String, pub jezik: String, pub url: String, #[serde(default)] pub uz: Vec<String>, #[serde(skip)] pub kandidati: Vec<String>, #[serde(skip)] pub jos: Vec<(String, String)>, #[serde(skip)] pub tudji: HashSet<String> }

/// Adresa iz javnog popisa (`rezerva.mjs`). `rucno`: web se brani od robota, pa je samo za covjeka.
#[derive(Deserialize)]
pub struct Kandidat { pub ustanova: String, pub url: String, pub ocjena: i32, #[serde(default)] pub rucno: bool }

/// `ukupno` vrijedi za ustanovu, a `zahtjeva` i `po_hostu` (bez uputa) za svaki njezin host: fakultet na poddomeni ima svoj broj.
#[derive(Clone)]
pub struct Postavke { pub ukupno: usize, pub zahtjeva: usize, pub po_hostu: usize, pub hostova: usize, pub rok: Duration, pub strpljenje: Duration, pub razmak: Duration, pub proba: bool, pub krug: u32 }

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Vrsta { Vanjsko, Stranica, Dokument, Mapa, Wordpress, Pocetna }

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Veza { pub ocjena: u32, pub vrsta: Vrsta, pub url: String, pub naziv: String }

/// Zapamceno o adresi; `mirno` je broj krugova bez promjene, pa se mirne stranice posjecuju rjedje.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Zapis {
    pub ustanova: String, pub url: String, pub vrsta: Vrsta, pub sha: String, pub etag: Option<String>, pub izmjena: Option<String>,
    pub krug: u32, pub mirno: u32, pub presuda: Option<Presuda>, pub naziv: String, pub veze: Vec<Veza>,
}
impl Zapis {
    pub fn na_redu(&self, krug: u32) -> bool { matches!(self.vrsta, Vrsta::Pocetna | Vrsta::Mapa) || krug.saturating_sub(self.krug) >= 1 << self.mirno.min(3) }
    /// Rjecnik se promijenio: zapis cuva samo poveznice koje je stari priznao, pa se stranica cita iznova i na svom mjestu u redu.
    /// Dokument nema poveznica i ostaje kakav jest.
    pub fn zastari(&mut self, krug: u32) {
        if self.vrsta != Vrsta::Dokument { (self.etag, self.izmjena, self.mirno, self.krug) = (None, None, 0, self.krug.min(krug.saturating_sub(4))) }
    }
}

/// Web s vise fakulteta ne smije zadrzati cijeli krug.
const NAJDULJE: Duration = Duration::from_secs(1800);
pub const PREKINUT: &str = "obilazak prekinut";

#[derive(Serialize, Default, Debug, Clone)]
pub struct Ishod { pub id: String, pub drzava: String, pub stanje: String, pub zahtjeva: usize, pub hostova: usize, pub upute: usize, pub mozda: usize, pub skenova: usize, pub vanjskih: usize, pub sekundi: f64, /** Pocetna adresa nakon preusmjeravanja. */ pub web: String, #[serde(skip_serializing_if = "Option::is_none")] pub isto: Option<String>, #[serde(skip_serializing_if = "Vec::is_empty")] pub propusteno: Vec<(String, String)>, /** Procitano je sve sto je trebalo; inace iduci krug nastavlja. */ pub dovrseno: bool, #[serde(skip_serializing_if = "std::ops::Not::not")] pub odmara: bool, #[serde(skip)] pub zapisi: Vec<Zapis> }
impl Ishod {
    pub fn prebroji(&mut self) {
        let broj = |p| self.zapisi.iter().filter(|z| z.presuda == Some(p)).map(|z| &z.sha).collect::<HashSet<_>>().len();
        (self.upute, self.mozda, self.skenova, self.vanjskih) = (broj(Presuda::Upute), broj(Presuda::Mozda), broj(Presuda::Sken), broj(Presuda::Vanjsko));
    }
}

#[derive(PartialEq, Eq, PartialOrd, Ord, Clone)]
struct Zadatak { ocjena: u32, plitko: u32, veza: Veza, skokova: u8, ponovno: bool, zadnje: bool }

struct Host { slobodan: Instant, zauzet: bool, robots: Option<Result<Robots, String>>, kvarova: u32, radio: bool, broj: usize }
impl Host {
    /// Web koji je vec odgovarao dobiva vise strpljenja od onoga koji nikad nije.
    fn odustao(&self) -> bool { self.kvarova >= if self.radio { 6 } else { 3 } }
}

enum Obrada {
    Robots(Result<Robots, String>),
    Gotovo(Box<Zapis>, bool),
    Isto,
    Skok(String),
    Kvar(u16, Option<Duration>, String),
}

pub struct Okolina { pub mreza: Mreza, pub rjecnik: Rjecnik, pub citaca: Semaphore, pub postavke: Postavke, pub preglednik: Option<Preglednik> }

pub async fn obidi(u: Ustanova, staro: Vec<Zapis>, o: Arc<Okolina>) -> Ishod {
    // Web koji dijeli vise fakulteta ima i vise stranica: dobiva razmjerno vise vremena i zahtjeva, ali isti ritam.
    let puta = (1 + u.jos.len()).min(4);
    let p = &Postavke { zahtjeva: o.postavke.zahtjeva * puta, po_hostu: o.postavke.po_hostu * puta, rok: (o.postavke.rok * puta as u32).min(NAJDULJE.max(o.postavke.rok)), ..o.postavke.clone() };
    let pocetak = Instant::now();
    let mut ishod = Ishod { id: u.id.clone(), drzava: u.drzava.clone(), stanje: "nedostupno".into(), ..Default::default() };
    let Ok(mut polazna) = Url::parse(&u.url) else { ishod.stanje = "losa adresa".into(); return ishod };
    if !p.proba && polazna.scheme() == "http" { let _ = polazna.set_scheme("https"); }
    if !javna(&polazna, p.proba) { ishod.stanje = "losa adresa".into(); return ishod }

    let znano = Arc::new(ETagCache::new());
    let mut staro: HashMap<String, Zapis> = staro.into_iter().filter_map(|z| Some((kljuc(&Url::parse(&z.url).ok()?), z))).collect();
    // Rjecnik se izmedju krugova popravlja, pa ni zapamcena poveznica koju bi sada odbio ne trosi zahtjev.
    let r = o.rjecnik.za(&u.jezik);
    for z in staro.values_mut() { z.veze.retain(|v| Url::parse(&v.url).is_ok_and(|x| !ponovljena(&x) && !r.odbijeno(&naziv_i_mjesto(&v.naziv, &x).0))) }
    let iskustvo = Iskustvo::iz(staro.values());
    for z in staro.values() { znano.store(&z.url, z.etag.as_deref(), z.izmjena.as_deref()) }

    let mut domene: HashSet<String> = polazna.host_str().map(|h| svoj(h).to_string()).into_iter().collect();
    let (mut hostovi, mut vidjeno, mut red, mut skraceno) = (HashMap::<String, Host>::new(), HashSet::<String>::new(), BinaryHeap::new(), false);
    let mut prvi_kvar = None;
    let mut odjeljci = HashMap::<String, u32>::new();
    // Host na kojem uputa jos nije nadjena trosi cijeli svoj broj zahtjeva, a ne samo prvi dio.
    let mut nasao: HashSet<String> = staro.values().filter(|z| z.presuda == Some(Presuda::Upute)).filter_map(|z| Url::parse(&z.url).ok()?.host_str().map(str::to_string)).collect();
    let (mut bez_pretrage, mut spora_pretraga) = (HashSet::<String>::new(), HashSet::<String>::new());
    let (mut mapa, mut trazeno, mut http, mut u_letu) = (0, HashSet::<String>::new(), false, FuturesUnordered::new());
    vidjeno.insert(kljuc(&polazna));
    red.push(Zadatak { ocjena: 100, plitko: 9, veza: Veza { ocjena: 100, vrsta: Vrsta::Pocetna, url: polazna.to_string(), naziv: String::new() }, skokova: 0, ponovno: false, zadnje: false });
    for x in u.jos.iter().filter_map(|j| Url::parse(&j.1).ok()).filter(|x| pripada(x, &domene, p.proba)) {
        if vidjeno.insert(kljuc(&x)) { red.push(Zadatak { ocjena: 10, plitko: 9, veza: Veza { ocjena: 9, vrsta: Vrsta::Stranica, url: x.into(), naziv: String::new() }, skokova: 0, ponovno: false, zadnje: false }) }
    }
    // Dokument na koji web vise nigdje ne vodi: adresa je iz javnog popisa, a cita se kao i svaka druga.
    dodaj_veze(&u.kandidati.iter().filter_map(|k| Url::parse(k).ok()).filter(|k| pripada(k, &domene, p.proba)).map(|k| Veza { ocjena: 9, vrsta: if dokument(&k) { Vrsta::Dokument } else { Vrsta::Stranica }, url: k.into(), naziv: String::new() }).collect::<Vec<_>>(), 6, &iskustvo, &mut red, &mut vidjeno);

    let istek = pocetak + p.rok;
    loop {
        let sada = Instant::now();
        let kraj = sada >= istek || ishod.zahtjeva >= p.ukupno;
        if kraj && u_letu.is_empty() { break }
        let (mut odgodjeni, mut ceka) = (vec![], None::<Instant>);
        while !kraj && u_letu.len() < p.hostova && ishod.zahtjeva < p.ukupno {
            let Some(mut z) = red.pop() else { break };
            let Ok(url) = Url::parse(&z.veza.url) else { continue };
            if z.veza.vrsta == Vrsta::Vanjsko {
                staro.remove(&kljuc(&url));
                ishod.zapisi.push(Zapis { ustanova: u.id.clone(), url: z.veza.url.clone(), vrsta: Vrsta::Vanjsko, sha: citaj::sazmi(z.veza.url.as_bytes()), etag: None, izmjena: None, krug: p.krug, mirno: 0, presuda: Some(Presuda::Vanjsko), naziv: z.veza.naziv, veze: vec![] });
                continue;
            }
            let ime = url.host_str().unwrap_or("").to_string();
            if z.veza.ocjena < 10 && z.veza.vrsta != Vrsta::Pocetna && u.tudji.iter().any(|t| na_webu(svoj(&ime), t)) { continue }
            let h = hostovi.entry(ime.clone()).or_insert_with(|| Host { slobodan: sada, zauzet: false, robots: None, kvarova: 0, radio: false, broj: 0 });
            if h.odustao() || h.broj >= p.zahtjeva || (h.broj >= p.po_hostu && z.veza.ocjena < if z.veza.vrsta == Vrsta::Dokument { 6 } else { 7 } && nasao.contains(&ime)) { skraceno |= h.radio; continue }
            let (plodan, jalov) = (iskustvo.plodan(&url), iskustvo.jalov(&url));
            match &h.robots {
                Some(Err(e)) => {
                    if z.veza.vrsta == Vrsta::Pocetna {
                        ishod.stanje = e.clone();
                        // Dio starih webova nema ispravan HTTPS: javna stranica se jednom proba i bez njega.
                        if !http && !p.proba && z.veza.url.starts_with("https:") && !e.contains("robots.txt") && !e.starts_with("HTTP") { http = true; prvi_kvar = Some(e.clone()); h.robots = None; let mut z = z; z.veza.url = z.veza.url.replacen("https:", "http:", 1); red.push(z) }
                    }
                    continue
                }
                Some(Ok(r)) if !r.dopusta(&match url.query() { Some(q) => format!("{}?{q}", url.path()), None => url.path().to_string() }) => { if z.veza.vrsta == Vrsta::Pocetna { ishod.stanje = "robots.txt ne dopusta".into() } continue }
                Some(Ok(_)) => if staro.get(&kljuc(&url)).is_some_and(|s| !s.na_redu(p.krug) || jalov && s.presuda == Some(Presuda::Ne) && p.krug.saturating_sub(s.krug) < 8) {
                    let s = staro.remove(&kljuc(&url)).expect("stanje");
                    // Mirna adresa ovaj krug nije na redu: njezine poveznice i presuda vrijede dalje bez zahtjeva.
                    dodaj_veze(&s.veze, z.plitko, &iskustvo, &mut red, &mut vidjeno);
                    ishod.zapisi.push(s);
                    continue
                },
                None => {}
            }
            // Prvo ono sto jos nikad nije procitano: poznata stranica daje svoje poveznice odmah, a promjenu na njoj trazi
            // ono sto na kraju ostane od broja zahtjeva. Zato veliki web svaki krug dalje napreduje umjesto da vrti isti pocetak.
            if h.robots.is_some() && !z.zadnje && matches!(z.veza.vrsta, Vrsta::Stranica | Vrsta::Dokument) {
                if let Some(s) = staro.get(&kljuc(&url)).filter(|s| p.krug.saturating_sub(s.krug) < 4 && (z.veza.ocjena < 9 || s.vrsta == Vrsta::Dokument) && matches!(s.presuda, None | Some(Presuda::Ne | Presuda::Necitljivo))) {
                    dodaj_veze(&s.veze, z.plitko, &iskustvo, &mut red, &mut vidjeno);
                    (z.ocjena, z.zadnje) = (0, true);
                    red.push(z);
                    continue
                }
            }
            // Prvi 403 ili 404 kaze da pretrage nema; ostali upiti bi samo trosili zahtjeve.
            if z.veza.vrsta == Vrsta::Wordpress && bez_pretrage.contains(&ime) { continue }
            if h.zauzet || h.slobodan > sada { if !h.zauzet { ceka = Some(ceka.map_or(h.slobodan, |c: Instant| c.min(h.slobodan))) } odgodjeni.push(z); if odgodjeni.len() > 4000 { break } continue }
            if h.robots.is_some() && z.veza.vrsta == Vrsta::Stranica && z.veza.ocjena < 9 && !z.zadnje {
                let n = odjeljci.entry(odjeljak(&url)).or_default();
                // Visak iz istog odjeljka ide na kraj reda: mali web zna sve drzati u jednoj mapi, a popis radova ne smije biti prvi.
                // WordPress drzi sve stranice u korijenu, pa korijen smije dati vise od pojedinog odjeljka.
                let najvise = match (odjeljak(&url).contains(['/', '?']), z.veza.ocjena) { (false, _) => 60, _ if plodan => 40, (_, 5..) => 12, _ if jalov => 3, _ => 6 };
                // Odjeljak koji ni u prijasnjim krugovima nije dao nista cita se tek uzorkom.
                if *n >= najvise && jalov && z.veza.ocjena < 5 { continue }
                if *n >= najvise { (z.ocjena, z.zadnje) = (0, true); red.push(z); continue }
                *n += 1;
            }
            h.zauzet = true;
            ishod.zahtjeva += 1;
            if h.robots.is_none() {
                let (o, znano, adresa) = (o.clone(), znano.clone(), url.join("/robots.txt").map(String::from).unwrap_or_default());
                odgodjeni.push(z);
                u_letu.push(futures::future::Either::Left(async move { (ime.clone(), None, robots(&o, &adresa, &ime, &znano).await) }));
            } else {
                h.broj += 1;
                let (o, znano, u) = (o.clone(), znano.clone(), u.clone());
                u_letu.push(futures::future::Either::Right(async move { let r = obradi(&o, &z, &url, &ime, &u, &znano).await; (ime, Some(z), r) }));
            }
        }
        red.extend(odgodjeni);
        if u_letu.is_empty() {
            match ceka {
                // `Crawl-delay` smije biti i dvanaest sati: zahtjev koji do roka ne moze krenuti ne ceka se.
                Some(t) if !kraj && t < istek => { tokio::time::sleep_until(t.into()).await; continue }
                Some(t) if !kraj && t > sada + p.rok / 2 => { ishod.propusteno.push((u.url.clone(), "stanka koju web trazi dulja je od roka".into())); break }
                Some(_) => break,
                _ if red.is_empty() || kraj => break,
                _ => continue,
            }
        }
        let gotov = tokio::select! {
            g = u_letu.next() => g,
            // Sto ni dugo nakon roka ne odgovori ostavlja se: jedan zaglavljen web ne smije zadrzati cijeli krug.
            _ = tokio::time::sleep_until((istek + p.strpljenje).into()) => { skraceno = true; break }
            _ = tokio::time::sleep_until(ceka.unwrap_or(sada + Duration::from_secs(60)).into()), if !kraj && ceka.is_some() && u_letu.len() < p.hostova => None,
        };
        let Some((ime, zadatak, obrada)) = gotov else { continue };
        let h = hostovi.get_mut(&ime).expect("host");
        h.zauzet = false;
        let trazeni = match &h.robots { Some(Ok(r)) => r.razmak, _ => Duration::ZERO };
        h.slobodan = Instant::now() + o.mreza.razmak.delay_for(&ime).max(trazeni).max(p.razmak);
        let mapa_od = |url: &str, ocjena| Zadatak { ocjena, plitko: 6, veza: Veza { ocjena, vrsta: Vrsta::Mapa, url: url.into(), naziv: String::new() }, skokova: 0, ponovno: false, zadnje: false };
        match (obrada, zadatak) {
            (Obrada::Robots(r), _) => {
                if let Ok(r) = &r {
                    let mut mape = r.mape.clone();
                    if mape.is_empty() && hostovi.len() == 1 { mape.push(format!("{}/sitemap.xml", polazna.origin().ascii_serialization())) }
                    for m in mape { if mapa < 6 && Url::parse(&m).is_ok_and(|x| pripada(&x, &domene, p.proba)) && vidjeno.insert(m.clone()) { mapa += 1; red.push(mapa_od(&m, 9)) } }
                }
                if let Ok(r) = r.as_ref().map(|r| r.razmak) { if !r.is_zero() { o.mreza.uspori(&ime, r) } }
                hostovi.get_mut(&ime).expect("host").robots = Some(r);
            }
            (Obrada::Skok(cilj), Some(mut z)) => {
                let Ok(cilj) = Url::parse(&z.veza.url).and_then(|x| x.join(&cilj)) else { continue };
                if z.skokova >= 5 || !javna(&cilj, p.proba) { continue }
                // Pocetna stranica smije preseliti ustanovu na novu domenu; ostale poveznice ne smiju van.
                if z.veza.vrsta == Vrsta::Pocetna { if let Some(h) = cilj.host_str() { domene.insert(svoj(h).to_string()); } }
                if z.veza.vrsta == Vrsta::Stranica { if let Some(h) = cilj.host_str().filter(|h| domene.iter().any(|d| preseljena(d, h))) { domene.insert(h.to_string()); } }
                // Uputu koju ustanova preusmjeri na drugi web i dalje je objavila ona: cita se samo ta adresa.
                let objavljena = z.veza.ocjena == 10 && javna(&cilj, p.proba) && !cilj.host_str().is_none_or(preskoci_host);
                if !(objavljena || pripada(&cilj, &domene, p.proba)) || (cilj.as_str() != z.veza.url && kljuc(&cilj) != kljuc(&Url::parse(&z.veza.url).expect("url")) && !vidjeno.insert(kljuc(&cilj))) { continue }
                if z.veza.vrsta == Vrsta::Stranica && dokument(&cilj) { z.veza.vrsta = Vrsta::Dokument }
                z.veza.url = cilj.into();
                z.skokova += 1;
                red.push(z);
            }
            (Obrada::Kvar(kod, pauza, razlog), Some(z)) => {
                let h = hostovi.get_mut(&ime).expect("host");
                // Spora pretraga nije kvar weba: nakon druge bez odgovora odustaje se samo od nje.
                if z.veza.vrsta == Vrsta::Wordpress && matches!(kod, 0 | 500 | 502 | 504) {
                    h.slobodan = Instant::now() + p.razmak * 5;
                    if !spora_pretraga.insert(ime.clone()) { bez_pretrage.insert(ime.clone()); }
                    continue;
                }
                if matches!(kod, 0 | 429 | 503) || razlog == ZASTITA && z.veza.vrsta != Vrsta::Wordpress {
                    // Druga provjera posjetitelja zaredom kaze da web dalje ne zeli robota.
                    h.kvarova += if razlog == ZASTITA { 3 } else { 1 };
                    h.slobodan = Instant::now() + pauza.unwrap_or(p.razmak * 5 * h.kvarova.min(4));
                    if pauza.is_some_and(|x| x > Duration::from_secs(60)) { h.kvarova = 6 }
                    // Prekinut obilazak se zapisuje, da web s pola procitanih stranica ne izgleda kao procitan.
                    if h.radio && h.odustao() { ishod.propusteno.push((format!("https://{ime}/"), format!("{PREKINUT}: {razlog}"))) }
                }
                // Prolazni kvar ne smije odnijeti uputu: vrijedna adresa dobiva jos jedan pokusaj, a ostatak se zapisuje.
                if matches!(kod, 404 | 410) { if let Ok(x) = Url::parse(&z.veza.url) { staro.remove(&kljuc(&x)); } }
                if z.veza.vrsta == Vrsta::Wordpress && matches!(kod, 401 | 403 | 404) { bez_pretrage.insert(ime.clone()); continue }
                let prolazan = matches!(kod, 0 | 429 | 500..=599);
                if prolazan && !z.ponovno && z.veza.ocjena >= 5 && z.veza.vrsta != Vrsta::Pocetna { red.push(Zadatak { ponovno: true, ..z }); continue }
                if z.veza.ocjena >= 9 && z.veza.vrsta != Vrsta::Pocetna && ishod.propusteno.len() < 20 { ishod.propusteno.push((z.veza.url.clone(), razlog.clone())) }
                if z.veza.vrsta == Vrsta::Pocetna {
                    ishod.stanje = razlog;
                    let korijen = Url::parse(&z.veza.url).and_then(|x| x.join("/"));
                    if matches!(kod, 404 | 410) && korijen.as_ref().is_ok_and(|k| k.as_str() != z.veza.url) { let mut z = z; z.veza.url = korijen.expect("korijen").into(); red.push(z) }
                    else if kod == 0 && !http && !p.proba && z.veza.url.starts_with("https:") { http = true; prvi_kvar = Some(ishod.stanje.clone()); let mut z = z; z.veza.url = z.veza.url.replacen("https:", "http:", 1); red.push(z) }
                }
            }
            (Obrada::Isto, Some(z)) => {
                { let h = hostovi.get_mut(&ime).expect("host"); h.kvarova = 0; h.radio = true; }
                let Some(mut s) = Url::parse(&z.veza.url).ok().and_then(|x| staro.remove(&kljuc(&x))) else { continue };
                (s.mirno, s.krug) = (s.mirno + 1, p.krug);
                if s.vrsta == Vrsta::Pocetna { (ishod.stanje, ishod.web) = ("u redu".into(), s.url.clone()) }
                dodaj_veze(&s.veze, z.plitko, &iskustvo, &mut red, &mut vidjeno);
                ishod.zapisi.push(s);
            }
            (Obrada::Gotovo(mut s, wordpress), Some(z)) => {
                { let h = hostovi.get_mut(&ime).expect("host"); h.kvarova = 0; h.radio = true; }
                s.krug = p.krug;
                let url = Url::parse(&s.url).expect("url");
                if let Some(prije) = staro.remove(&kljuc(&Url::parse(&z.veza.url).expect("url"))) { if prije.sha == s.sha { s.mirno = prije.mirno + 1 } }
                if s.vrsta == Vrsta::Pocetna { ishod.web = s.url.clone(); ishod.stanje = if s.veze.is_empty() { "trazi preglednik" } else { "u redu" }.into() }
                let svoja = pripada(&url, &domene, p.proba);
                if s.presuda == Some(Presuda::Upute) { nasao.insert(url.host_str().unwrap_or("").to_string()); }
                s.veze.retain_mut(|v| Url::parse(&v.url).is_ok_and(|x| pripada(&x, &domene, p.proba) || uputa_izvana(v, &x, svoja, &domene)));
                if s.vrsta == Vrsta::Mapa { s.veze.retain(|v| v.vrsta != Vrsta::Mapa || { mapa += 1; mapa <= 8 }) }
                if wordpress && svoja && trazeno.insert(ime.clone()) && trazeno.len() <= 6 {
                    for rijec in o.rjecnik.trazi(&u.jezik).into_iter().flat_map(|r| r.split('|')) { for (sto, polja) in [("media", "source_url,title"), ("pages", "link,title")] {
                        let mut w = url.clone();
                        w.set_path(&format!("/wp-json/wp/v2/{sto}"));
                        w.query_pairs_mut().clear().append_pair("per_page", "50").append_pair("_fields", polja).append_pair("search", rijec);
                        s.veze.push(Veza { ocjena: 9, vrsta: Vrsta::Wordpress, url: w.into(), naziv: String::new() });
                    } }
                }
                dodaj_veze(&s.veze, z.plitko, &iskustvo, &mut red, &mut vidjeno);
                ishod.zapisi.push(*s);
            }
            _ => {}
        }
    }
    // Sto ovaj krug nije procitano (kvar mreze, potrosen broj zahtjeva) ostaje iz prijasnjeg: `krug` kaze kad je zadnji put vidjeno.
    ishod.zapisi.extend(staro.into_values().filter(|s| p.krug.saturating_sub(s.krug) <= 12));
    ishod.dovrseno = ishod.stanje == "u redu" && !skraceno && red.is_empty() && !ishod.propusteno.iter().any(|x| x.1.starts_with(PREKINUT));
    if let (Some(k), false) = (prvi_kvar, ishod.stanje == "u redu") { ishod.stanje = k }
    ishod.hostova = hostovi.len();
    ishod.sekundi = pocetak.elapsed().as_secs_f64();
    ishod.prebroji();
    ishod
}

fn pripada(u: &Url, domene: &HashSet<String>, proba: bool) -> bool {
    javna(u, proba) && u.host_str().is_some_and(|h| domene.iter().any(|d| na_webu(h, d)) && !preskoci_host(h))
}

/// Uputa koju ustanova poveznicom salje van svojeg weba. Na istoj domeni (stranica sveucilista) cita se samo ta adresa i
/// dokumenti s nje; adresa u oblaku samo se zapisuje, jer `robots.txt` ondje uglavnom ne dopusta citanje.
fn uputa_izvana(v: &mut Veza, x: &Url, svoja: bool, domene: &HashSet<String>) -> bool {
    let Some(h) = x.host_str().filter(|_| v.ocjena == 10 && javna(x, false)) else { return false };
    if oblak(h) { v.vrsta = Vrsta::Vanjsko; return true }
    (svoja || v.vrsta == Vrsta::Dokument) && !preskoci_host(h) && domene.iter().any(|d| domena(d).is_some() && domena(d) == domena(h) || svoja && preseljena(d, h))
}

/// Karta unutar karte ne trosi dubinu: inace bi stranice iz nje ostale neprocitane.
fn dodaj_veze(veze: &[Veza], plitko: u32, iskustvo: &Iskustvo, red: &mut BinaryHeap<Zadatak>, vidjeno: &mut HashSet<String>) {
    if plitko <= 4 { return }
    for v in veze { if let Some(x) = Url::parse(&v.url).ok().filter(|x| vidjeno.insert(kljuc(x))) { let nov = v.ocjena == 8 && naslovnica(&x); red.push(Zadatak { ocjena: if iskustvo.plodan(&x) { v.ocjena.max(7) } else { v.ocjena }, plitko: if nov { 8 } else if v.vrsta == Vrsta::Mapa { plitko } else { plitko - 1 }, veza: v.clone(), skokova: 0, ponovno: false, zadnje: false }) } }
}

async fn robots(o: &Okolina, url: &str, host: &str, znano: &ETagCache) -> Obrada {
    let (mut url, mut skokova) = (url.to_string(), 0);
    loop {
        match o.mreza.dohvati(&url, host, "", znano, 512_000).await {
            Odgovor::Tijelo { vrsta, bajtovi, .. } => return Obrada::Robots(Ok(if vrsta.contains("html") { Robots::default() } else { Robots::procitaj(&String::from_utf8_lossy(&bajtovi)) })),
            // RFC 9309: 4xx znaci bez ogranicenja, 5xx i mrezni kvar potpunu zabranu.
            Odgovor::Kvar(429, ..) => return Obrada::Robots(Err("robots.txt: HTTP 429".into())),
            Odgovor::Kvar(k, ..) if (400..500).contains(&k) => return Obrada::Robots(Ok(Robots::default())),
            Odgovor::Preusmjeren(c) if skokova < 5 => match Url::parse(&url).and_then(|x| x.join(&c)) { Ok(x) if javna(&x, o.postavke.proba) => { url = x.into(); skokova += 1; tokio::time::sleep(Duration::from_millis(500)).await } _ => return Obrada::Robots(Ok(Robots::default())) },
            Odgovor::Preusmjeren(_) | Odgovor::Isto => return Obrada::Robots(Ok(Robots::default())),
            Odgovor::Kvar(_, _, r) => return Obrada::Robots(Err(r)),
        }
    }
}

async fn obradi(o: &Arc<Okolina>, z: &Zadatak, url: &Url, host: &str, u: &Ustanova, znano: &ETagCache) -> Obrada {
    // Uputa zna biti iza adrese bez nastavka (`/api/media/file/1`), pa i takva dobiva granicu dokumenta.
    let granica = match z.veza.vrsta { Vrsta::Dokument => 20 << 20, Vrsta::Stranica if z.veza.ocjena >= 9 => 20 << 20, Vrsta::Mapa => 12 << 20, _ => 4 << 20 };
    let (vrsta, bajtovi, etag, izmjena) = match o.mreza.dohvati(url.as_str(), host, &u.jezik, znano, granica).await {
        Odgovor::Tijelo { vrsta, bajtovi, etag, izmjena } => (vrsta, bajtovi, etag, izmjena),
        Odgovor::Isto => return Obrada::Isto,
        Odgovor::Preusmjeren(c) => return Obrada::Skok(c),
        Odgovor::Kvar(k, p, r) => return Obrada::Kvar(k, p, r),
    };
    let mut s = Zapis { ustanova: u.id.clone(), url: url.to_string(), vrsta: z.veza.vrsta, sha: citaj::sazmi(&bajtovi), etag, izmjena, krug: 0, mirno: 0, presuda: None, naziv: z.veza.naziv.clone(), veze: vec![] };
    // Napusten posluzitelj zna na sve odgovoriti s 200 i praznim tijelom: ustanova je vjerojatno na novoj adresi.
    if matches!(z.veza.vrsta, Vrsta::Stranica | Vrsta::Dokument | Vrsta::Pocetna) && bajtovi.trim_ascii().is_empty() { return Obrada::Kvar(204, None, "prazan odgovor".into()) }
    let mjesto = o.citaca.acquire().await.expect("semafor");
    if matches!(z.veza.vrsta, Vrsta::Stranica | Vrsta::Dokument | Vrsta::Pocetna) && (bajtovi.starts_with(b"%PDF") || bajtovi.starts_with(b"PK\x03\x04") || bajtovi.starts_with(&[0xd0, 0xcf, 0x11, 0xe0])) {
        s.vrsta = Vrsta::Dokument;
        let mut tekst = citaj::dokument(bajtovi.clone()).await;
        if tekst.is_none() && bajtovi.starts_with(b"PK") {
            let mut dijelovi = vec![];
            for d in citaj::paket(&bajtovi) { dijelovi.extend(citaj::dokument(d).await) }
            if !dijelovi.is_empty() { tekst = Some(dijelovi.join(" ")) }
        }
        let r = o.rjecnik.za(&u.jezik);
        if z.veza.ocjena >= 7 && bajtovi.starts_with(b"PK") && r.predlozak(&naziv_i_mjesto(&z.veza.naziv, url).0) { if let Some(t) = &mut tekst { t.push_str(&citaj::oblik_predloska(&bajtovi)) } }
        // Sken s nazivom upute je nalaz koji treba procitati covjek; ostali skenovi nisu.
        s.presuda = Some(match tekst.map_or(Presuda::Necitljivo, |t| r.presudi(&t, z.veza.ocjena)) { Presuda::Sken if z.veza.ocjena < 10 => Presuda::Necitljivo, p => p });
        return Obrada::Gotovo(Box::new(s), false);
    }
    if z.veza.vrsta == Vrsta::Dokument && !vrsta.contains("html") { s.presuda = Some(Presuda::Necitljivo); return Obrada::Gotovo(Box::new(s), false) }
    let mut gotova = None;
    if matches!(z.veza.vrsta, Vrsta::Stranica | Vrsta::Dokument | Vrsta::Pocetna) {
        let (html, adresa) = (citaj::dekodiraj(&bajtovi, &vrsta), url.clone());
        let Ok((mut d, skripta, zid)) = tokio::task::spawn_blocking(move || {
            let d = citaj::stranica(&html, &adresa);
            let prazna = d.veze.len() < 3;
            let zid = prazna && citaj::provjera_posjetitelja(&d.naslov, &html);
            (d, prazna && html.contains("<script"), zid)
        }).await else { return Obrada::Kvar(200, None, "stranica se ne moze procitati".into()) };
        if zid { return Obrada::Kvar(403, None, ZASTITA.into()) }
        if let Some(c) = d.dalje.take().filter(|c| d.veze.len() < 3 && kljuc(c) != kljuc(url)) { return Obrada::Skok(c.into()) }
        if let (true, Some(p)) = (skripta, &o.preglednik) {
            drop(mjesto);
            if let Some(x) = p.slozi(url.as_str()).await {
                // Skripta je pocetnu preselila na drugi host: ostatak obilaska mora krenuti odande.
                if let (Vrsta::Pocetna, Ok(c)) = (z.veza.vrsta, Url::parse(&x.url)) { if c.host_str() != url.host_str() { return Obrada::Skok(c.into()) } }
                d = citaj::slozena(x);
                // Kostur je isti i kad se sadrzaj promijeni, pa se iduci krug ne smije osloniti na njegov ETag.
                (s.etag, s.izmjena) = (None, None);
            }
        }
        gotova = Some(d);
    }
    let (o, url, ocjena, naziv, u) = (o.clone(), url.clone(), z.veza.ocjena, z.veza.naziv.clone(), u.clone());
    // Citanje stranice trosi procesor, pa ide izvan mreznih niti.
    tokio::task::spawn_blocking(move || {
        let (r, ovdje) = (o.rjecnik.za(&u.jezik), url.host_str().map(str::to_string));
        // Poveznica bez poznate rijeci na istom webu dolazi na red zadnja: trosi samo zahtjeve koje bolje nisu potrosile.
        let veza = |url: &Url, naziv: &str, o_radu: bool, pocetna: bool| -> Option<Veza> {
            if preskoci_datoteku(url) || prijava(url) || ponovljena(url) || url.as_str().len() > 600 { return None }
            let (c, mjesto) = naziv_i_mjesto(naziv, url);
            let (vrsta, ocjena) = if paket(url) { (Vrsta::Dokument, if r.dokument(&c, &mjesto, o_radu) == 10 { 10 } else { 0 }) } else if dokument(url) { (Vrsta::Dokument, r.dokument(&c, &mjesto, o_radu)) } else {
                let b = r.stranica(&c, &mjesto);
                // S pocetne se obilaze i poddomene bez poznate rijeci: ondje su fakulteti.
                (Vrsta::Stranica, if b == 0 && o_radu { r.dokument(&c, &mjesto, true) } else if b == 0 && !r.odbijeno(&c) && (pocetna && url.path().len() <= 1 || url.host_str() == ovdje.as_deref()) { 1 } else if (3..8).contains(&b) && naslovnica(url) && url.host_str() != ovdje.as_deref() { 8 } else { b })
            };
            let ocjena = if vrsta == Vrsta::Stranica && ocjena < 10 && vijest(url) && !r.popis_akata(&naziv) { ocjena.saturating_sub(4) } else if vrsta == Vrsta::Stranica && ocjena > 1 && ocjena < 10 && sporedna(url, &u.jezik) { ocjena.saturating_sub(4).max(1) } else { ocjena };
            (ocjena > 0).then(|| Veza { ocjena, vrsta, url: url.to_string(), naziv: naziv.to_string() })
        };
        let mut wordpress = false;
        match s.vrsta {
            Vrsta::Mapa => {
                let (popis, adrese) = citaj::mapa(&bajtovi);
                for a in adrese.iter().filter_map(|a| Url::parse(a).ok()) {
                    if popis { if !["news", "post_tag", "image", "event", "author", "category"].iter().any(|x| a.path().contains(x)) { s.veze.push(Veza { ocjena: 6, vrsta: Vrsta::Mapa, url: a.into(), naziv: String::new() }) } }
                    else if let Some(v) = veza(&a, "", false, false).filter(|v| v.ocjena >= 3) { s.veze.push(v) }
                }
            }
            Vrsta::Wordpress => {
                let j: serde_json::Value = serde_json::from_slice(&bajtovi).unwrap_or_default();
                for x in j.as_array().into_iter().flatten() {
                    let (Some(a), t) = (x["source_url"].as_str().or(x["link"].as_str()).and_then(|a| Url::parse(a).ok()), x["title"]["rendered"].as_str().unwrap_or("")) else { continue };
                    if let Some(v) = veza(&a, t, true, false) { s.veze.push(v) }
                }
            }
            _ => {
                let d = gotova.expect("stranica");
                wordpress = d.wordpress;
                let o_radu = r.o_radu(&format!("{} {}", d.naslov, url.path()));
                // Skriveni kod stranice mijenja se pri svakom dohvatu; promjenu mjeri vidljivi tekst.
                s.sha = citaj::sazmi(d.tekst.split_whitespace().collect::<Vec<_>>().join(" ").as_bytes());
                if ocjena < 100 { s.presuda = Some(match r.presudi(&d.tekst, ocjena) { Presuda::Sken => Presuda::Ne, p => p }) }
                if !d.naslov.is_empty() && s.presuda.is_some() { s.naziv = d.naslov.clone() }
                s.veze = d.veze.iter().filter_map(|(u, n)| veza(u, n, o_radu, s.vrsta == Vrsta::Pocetna)).collect();
                // Stranica jedne upute cesto samo prikazuje dokument ili nudi gumb "Preuzmi": naziv je na poveznici koja vodi na nju.
                if (9..100).contains(&ocjena) {
                    let gumbi = d.veze.iter().map(|(u, _)| u).filter(|u| preuzimanje(u) && u.host_str() == ovdje.as_deref()).take(3);
                    s.veze.extend(d.umetnuto.iter().filter(|u| dokument(u)).chain(gumbi).map(|u| Veza { ocjena: 10, vrsta: Vrsta::Dokument, url: u.to_string(), naziv: naziv.clone() }));
                }
            }
        }
        s.veze.sort_by(|a, b| b.cmp(a));
        s.veze.dedup_by(|a, b| a.url == b.url);
        s.veze.truncate(150);
        Obrada::Gotovo(Box::new(s), wordpress)
    }).await.unwrap_or_else(|_| Obrada::Kvar(200, None, "stranica se ne moze procitati".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn uputa_izvan_weba_ustanove() {
        let domene = HashSet::from(["sfsb.unisb.hr".to_string()]);
        let proba = |url: &str, ocjena, vrsta, svoja| { let mut v = Veza { ocjena, vrsta, url: url.into(), naziv: String::new() }; (uputa_izvana(&mut v, &Url::parse(url).unwrap(), svoja, &domene), v.vrsta) };
        let (stranica, dokument) = ("https://www.unisb.hr/studenti", "https://www.unisb.hr/upute.pdf");
        assert_eq!(proba(stranica, 10, Vrsta::Stranica, true), (true, Vrsta::Stranica));
        assert!(!proba(stranica, 9, Vrsta::Stranica, true).0 && !proba("https://www.ffzg.hr/upute", 10, Vrsta::Stranica, true).0);
        // S tudje stranice iste domene dalje vode samo dokumenti: ondje mogu biti i upute drugih fakulteta.
        assert!(!proba(stranica, 10, Vrsta::Stranica, false).0 && proba(dokument, 10, Vrsta::Dokument, false).0);
        let ttf = HashSet::from(["ttf.unizg.hr".to_string()]);
        let mut v = Veza { ocjena: 10, vrsta: Vrsta::Dokument, url: String::new(), naziv: String::new() };
        // Dokumenti istog fakulteta na drugoj domeni (`api.ttf.hr`), ali ne tudji.
        assert!(uputa_izvana(&mut v, &Url::parse("https://api.ttf.hr/documents/a/upute.pdf").unwrap(), true, &ttf) && !uputa_izvana(&mut v, &Url::parse("https://www.ffzg.hr/upute.pdf").unwrap(), true, &ttf));
        assert_eq!(proba("https://unisbhr.sharepoint.com/:b:/s/W/E1?e=a", 10, Vrsta::Stranica, false), (true, Vrsta::Vanjsko));
    }
}
