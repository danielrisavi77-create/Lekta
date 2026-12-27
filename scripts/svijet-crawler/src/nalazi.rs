//! Zavrsni popis: naziv ima zadnju rijec, a uputa se pripisuje fakultetu na cijem je webu, ne svakome tko ju je pronasao.
use crate::adrese::{kljuc, na_webu, svoj};
use crate::obilazak::{Ishod, Vrsta};
use crate::rjecnik::{Presuda, Rjecnik};
use serde::{Deserialize, Serialize};
use spider::url::Url;
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Nalaz { pub ustanova: String, pub drzava: String, pub url: String, pub naziv: String, pub vrsta: Vrsta, pub presuda: Presuda, pub sha: String }

struct Web { id: String, drzava: String, jezik: String, host: String, kljuc: String }

/// `webovi` idu redom iz sjemena; `jezik` ustanove cita se po oznaci. Ustanove iste drzave koje zavrse na istoj pocetnoj
/// adresi su jedan web: prva zadrzava nalaze, a ostale dobivaju `isto`.
pub fn sredi(nalazi: Vec<Nalaz>, webovi: &mut [Ishod], jezici: &HashMap<String, String>, r: &Rjecnik) -> Vec<Nalaz> {
    let (mut popis, mut isti) = (Vec::<Web>::new(), HashMap::<String, String>::new());
    for w in webovi.iter_mut() {
        let Some((url, host)) = Url::parse(&w.web).ok().and_then(|u| { let h = svoj(u.host_str()?).to_string(); Some((u, h)) }) else { continue };
        let k = kljuc(&url);
        if let Some(prvi) = popis.iter().find(|x| x.kljuc == k && x.drzava == w.drzava) { isti.insert(w.id.clone(), prvi.id.clone()); w.isto = Some(prvi.id.clone()); continue }
        popis.push(Web { id: w.id.clone(), drzava: w.drzava.clone(), jezik: jezici.get(&w.id).cloned().unwrap_or_default(), host, kljuc: k });
    }
    let po_oznaci: HashMap<&str, &Web> = popis.iter().map(|w| (w.id.as_str(), w)).collect();
    let mut vidjeno = HashSet::new();
    let mut out: Vec<Nalaz> = nalazi.into_iter().filter_map(|mut n| {
        let url = Url::parse(&n.url).ok()?;
        if let Some(prvi) = isti.get(&n.ustanova) { n.ustanova = prvi.clone() }
        if let Some(v) = vlasnik(&url, po_oznaci.get(n.ustanova.as_str()).copied(), &popis) { (n.ustanova, n.drzava) = (v.id.clone(), v.drzava.clone()) }
        let jezik = po_oznaci.get(n.ustanova.as_str()).map(|w| w.jezik.as_str()).or(jezici.get(&n.ustanova).map(String::as_str)).unwrap_or("");
        n.presuda = r.za(jezik).nalaz(n.presuda, n.vrsta != Vrsta::Stranica && n.vrsta != Vrsta::Pocetna, &n.naziv, &url)?;
        Some(n)
    }).collect();
    // Isti dokument pronadjen dvaput ostaje pod boljom presudom.
    out.sort_by_key(|n| match n.presuda { Presuda::Upute => 0, Presuda::Mozda => 1, _ => 2 });
    out.retain(|n| vidjeno.insert((n.ustanova.clone(), Url::parse(&n.url).map_or_else(|_| n.url.clone(), |u| bez_filtra(&u, n.vrsta)))));
    let mut po = HashMap::<(&str, u8), HashSet<&str>>::new();
    for n in &out { po.entry((&n.ustanova, n.presuda as u8)).or_default().insert(&n.sha); }
    let broj = |id: &str, p: Presuda| po.get(&(id, p as u8)).map_or(0, HashSet::len);
    for w in webovi { (w.upute, w.mozda, w.skenova, w.vanjskih) = (broj(&w.id, Presuda::Upute), broj(&w.id, Presuda::Mozda), broj(&w.id, Presuda::Sken), broj(&w.id, Presuda::Vanjsko)) }
    out
}

/// Koliko razlicitih dokumenata ima tu presudu: isti pravilnik na dva weba broji se jednom.
pub fn razlicitih(nalazi: &[Nalaz], p: Presuda) -> usize { nalazi.iter().filter(|n| n.presuda == p).map(|n| &n.sha).collect::<HashSet<_>>().len() }

/// Sveuciliste cita i poddomene fakulteta. Nalaz odande pripada fakultetu, a poveznica fakulteta na upute sveucilista ostaje
/// i njemu. Kad vise ustanova dijeli host, ne zna se cija je, pa ostaje onome tko ju je pronasao.
fn vlasnik<'a>(url: &Url, nasao: Option<&Web>, popis: &'a [Web]) -> Option<&'a Web> {
    let (h, nasao) = (url.host_str()?, nasao?);
    let uzi: Vec<&Web> = popis.iter().filter(|w| w.host.len() > nasao.host.len() && na_webu(h, &w.host) && na_webu(&w.host, &nasao.host)).collect();
    let najduzi = uzi.iter().map(|w| w.host.len()).max()?;
    let mut prvi = uzi.into_iter().filter(|w| w.host.len() == najduzi);
    prvi.next().filter(|_| prvi.next().is_none())
}

/// Filtar popisa (`?y[]=2024`) i akademska godina (`?ak=`) prikazuju istu stranicu.
fn bez_filtra(url: &Url, vrsta: Vrsta) -> String {
    let mut u = url.clone();
    if vrsta != Vrsta::Dokument && url.query_pairs().any(|(k, _)| k.contains('[') || k == "ak") { u.set_query(None) }
    kljuc(&u)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn web(id: &str, url: &str) -> Ishod { Ishod { id: id.into(), drzava: "HR".into(), web: url.into(), ..Default::default() } }
    fn nalaz(ustanova: &str, url: &str, naziv: &str, sha: &str) -> Nalaz { Nalaz { ustanova: ustanova.into(), drzava: "HR".into(), url: url.into(), naziv: naziv.into(), vrsta: Vrsta::Dokument, presuda: Presuda::Upute, sha: sha.into() } }
    const U: &str = "Upute za izradu diplomskog rada";

    #[test]
    fn uputa_pripada_fakultetu_na_cijem_je_webu() {
        let mut w = [web("ffos", "https://www.ffos.unios.hr/"), web("sveuciliste", "https://www.unios.hr/"), web("pmf", "https://pmf.unios.hr/a/"), web("pmf2", "https://pmf.unios.hr/b/")];
        let n = vec![nalaz("ffos", "https://www.ffos.unios.hr/u.pdf", U, "1"), nalaz("sveuciliste", "https://ffos.unios.hr/u.pdf", U, "1"), nalaz("sveuciliste", "https://ffos.unios.hr/drugi.pdf", U, "2"), nalaz("sveuciliste", "https://www.unios.hr/dr.pdf", U, "3"), nalaz("ffos", "https://www.unios.hr/dr.pdf", U, "3"), nalaz("sveuciliste", "https://pmf.unios.hr/x.pdf", U, "4")];
        let s = sredi(n, &mut w, &HashMap::new(), &Rjecnik::novi());
        assert_eq!(w.iter().map(|x| x.upute).collect::<Vec<_>>(), [3, 2, 0, 0], "ffos dobiva i ono sto je vidjelo samo sveuciliste");
        assert_eq!((s.len(), razlicitih(&s, Presuda::Upute)), (5, 4));
    }

    #[test]
    fn isti_web_je_jedna_ustanova() {
        let mut w = [web("vuv", "https://vuv.hr/"), web("ror", "https://www.vuv.hr"), web("susjed", "https://vuv.hr/odjel"), web("bez-weba", "")];
        w[3].isto = None;
        let s = sredi(vec![nalaz("ror", "https://vuv.hr/u.pdf", U, "1"), nalaz("vuv", "https://vuv.hr/u.pdf", U, "1"), nalaz("bez-weba", "https://x.hr/u.pdf", U, "5")], &mut w, &HashMap::new(), &Rjecnik::novi());
        assert_eq!((s.len(), w[0].upute, w[1].isto.as_deref(), w[1].upute, w[2].isto.is_none(), w[3].upute), (2, 1, Some("vuv"), 0, true, 1));
    }

    #[test]
    fn filtar_ne_umnaza_stranicu() {
        let mut w = [web("erf", "https://erf.hr/")];
        let n = ["?ak=2025", "?ak=2026", "?y[]=1", "", "?id=7"].iter().map(|q| Nalaz { vrsta: Vrsta::Stranica, ..nalaz("erf", &format!("https://erf.hr/upute{q}"), U, q) }).collect();
        assert_eq!(sredi(n, &mut w, &HashMap::new(), &Rjecnik::novi()).len(), 2);
    }
}
