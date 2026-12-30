//! Fakulteti na istom webu (`ucg.ac.me/ff`, `ucg.ac.me/ef`) citaju se jednim obilaskom, a nalazi se zatim dijele.
use crate::adrese::{kljuc, na_webu, svoj};
use crate::obilazak::{Ishod, Ustanova, Zapis};
use crate::rjecnik::Presuda;
use spider::url::Url;
use std::collections::{HashMap, HashSet};

fn web(u: &str) -> Option<String> { Url::parse(u).ok()?.host_str().map(|h| svoj(h).to_string()) }

/// Prva ustanova svakog hosta vodi obilazak, ostale su joj `jos`. `tudji` su webovi drugih ustanova na poddomenama:
/// sveuciliste ih ne cita ponovno, jer nalazi odande ionako pripadaju fakultetu.
pub fn udruzi(ustanove: Vec<Ustanova>) -> Vec<Ustanova> {
    let webovi: HashSet<(String, String)> = ustanove.iter().filter_map(|u| Some((u.drzava.clone(), web(&u.url)?))).collect();
    let (mut out, mut mjesto) = (Vec::<Ustanova>::new(), HashMap::new());
    for mut u in ustanove {
        let Some(w) = web(&u.url) else { out.push(u); continue };
        if let Some(&i) = mjesto.get(&(u.drzava.clone(), w.clone())) { let v: &mut Ustanova = &mut out[i]; v.jos.push((u.id, u.url)); v.uz.append(&mut u.uz); continue }
        mjesto.insert((u.drzava.clone(), w.clone()), out.len());
        u.tudji = webovi.iter().filter(|(d, t)| *d == u.drzava && *t != w && na_webu(t, &w)).map(|x| x.1.clone()).collect();
        out.push(u);
    }
    out
}

/// Pamcenje ide ustanovi koja web sada cita. Kad popis promijeni oznaku (ROR u fakultet), ono sto je crawler vec
/// procitao pripada onome na cijem je webu; bez toga bi sve upute jednog sveucilista nestale preko noci.
pub fn preuzmi(zapisi: Vec<Zapis>, ustanove: &[Ustanova]) -> HashMap<String, Vec<Zapis>> {
    let vodi: HashMap<&str, &str> = ustanove.iter().flat_map(|u| std::iter::once((u.id.as_str(), u.id.as_str())).chain(u.jos.iter().map(|j| (j.0.as_str(), u.id.as_str())))).collect();
    let webovi: Vec<(String, &str)> = ustanove.iter().filter_map(|u| Some((web(&u.url)?, u.id.as_str()))).collect();
    let mut out = HashMap::<String, Vec<Zapis>>::new();
    for mut z in zapisi {
        let novi = vodi.get(z.ustanova.as_str()).copied().or_else(|| {
            let h = web(&z.url)?;
            webovi.iter().filter(|(w, _)| na_webu(&h, w)).max_by_key(|(w, _)| w.len()).map(|x| x.1)
        });
        if let Some(novi) = novi { z.ustanova = novi.into(); out.entry(novi.into()).or_default().push(z) }
    }
    // Istu adresu procitalo je vise jedinica: vrijedi zadnje citanje.
    for v in out.values_mut() { v.sort_by_key(|z| z.krug) }
    out
}

/// Cija je uputa: jedinice pod cijom putanjom stoji ili s cije stranice vodi poveznica. Kad ih je vise, svima je
/// zajednicka i ostaje vodecoj ustanovi. Vraca vlasnika za svaki zapis koji nije njezin, istim redom.
pub fn vlasnici(zapisi: &[Zapis], jos: &[(String, String)]) -> Vec<Option<String>> {
    let put = |u: &Url| format!("{}/", u.path().trim_end_matches('/'));
    let putovi: Vec<(&str, String)> = jos.iter().filter_map(|(id, u)| Some((id.as_str(), put(&Url::parse(u).ok()?)))).filter(|x| x.1.len() > 1).collect();
    let cija = |u: &Url| { let p = put(u); putovi.iter().filter(|x| p.starts_with(&x.1)).max_by_key(|x| x.1.len()).map(|x| x.0) };
    let mut s_koje = HashMap::<String, HashSet<Option<&str>>>::new();
    for z in zapisi.iter().filter(|_| !putovi.is_empty()) {
        let Ok(u) = Url::parse(&z.url) else { continue };
        for v in &z.veze { if let Ok(x) = Url::parse(&v.url) { s_koje.entry(kljuc(&x)).or_default().insert(cija(&u)); } }
    }
    zapisi.iter().map(|z| {
        if !matches!(z.presuda, Some(Presuda::Upute | Presuda::Mozda | Presuda::Sken | Presuda::Vanjsko)) { return None }
        let u = Url::parse(&z.url).ok()?;
        let s = s_koje.get(&kljuc(&u));
        cija(&u).or_else(|| s.filter(|s| s.len() == 1).and_then(|s| *s.iter().next()?)).map(str::to_string)
    }).collect()
}

/// Redak stanja za jedinicu koja nije sama obisla web.
pub fn jedinica(r: &Ishod, id: &str, url: &str) -> Ishod {
    Ishod { id: id.into(), drzava: r.drzava.clone(), stanje: r.stanje.clone(), web: if r.web.is_empty() { String::new() } else { url.into() }, dovrseno: r.dovrseno, odmara: r.odmara, ..Default::default() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::obilazak::{Veza, Vrsta};
    fn ust(id: &str, url: &str) -> Ustanova { Ustanova { id: id.into(), drzava: "ME".into(), url: url.into(), ..Default::default() } }
    fn zapis(ustanova: &str, url: &str, krug: u32, presuda: Presuda, veze: &[&str]) -> Zapis {
        let veze = veze.iter().map(|v| Veza { ocjena: 5, vrsta: Vrsta::Dokument, url: v.to_string(), naziv: String::new() }).collect();
        Zapis { ustanova: ustanova.into(), url: url.into(), vrsta: Vrsta::Stranica, sha: String::new(), etag: None, izmjena: None, krug, mirno: 0, presuda: Some(presuda), naziv: String::new(), veze }
    }

    #[test]
    fn isti_host_obilazi_jedna_a_poddomenu_njezin_fakultet() {
        let u = udruzi(vec![ust("sve", "https://www.x.me/"), ust("ff", "https://x.me/ff"), ust("pmf", "https://pmf.x.me/"), ust("drugi", "https://y.me/")]);
        assert_eq!(u.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["sve", "pmf", "drugi"]);
        assert_eq!((u[0].jos[0].0.as_str(), u[0].tudji.contains("pmf.x.me"), u[1].tudji.len()), ("ff", true, 0));
    }

    #[test]
    fn pamcenje_prezivi_novu_oznaku() {
        let u = udruzi(vec![ust("sve", "https://x.me/"), ust("ff", "https://x.me/ff"), ust("pmf", "https://pmf.x.me/")]);
        let s = preuzmi(vec![zapis("ror", "https://docs.x.me/1", 2, Presuda::Upute, &[]), zapis("ror", "https://www.pmf.x.me/2", 2, Presuda::Upute, &[]), zapis("ff", "https://x.me/3", 3, Presuda::Ne, &[]), zapis("sve", "https://x.me/3", 1, Presuda::Upute, &[]), zapis("ror", "https://z.hr/", 2, Presuda::Upute, &[])], &u);
        assert_eq!(s["sve"].iter().map(|z| z.krug).collect::<Vec<_>>(), [1, 2, 3]);
        assert_eq!((s["pmf"].len(), s.len()), (1, 2), "tudji web ne nasljeduje nitko");
    }

    #[test]
    fn uputa_pripada_jedinici_s_cije_stranice_vodi() {
        let z = [
            zapis("sve", "https://x.me/ff/studije", 1, Presuda::Ne, &["https://x.me/skladiste/1.pdf", "https://x.me/skladiste/3.pdf"]),
            zapis("sve", "https://x.me/ef/studije", 1, Presuda::Ne, &["https://x.me/skladiste/3.pdf"]),
            zapis("sve", "https://x.me/skladiste/1.pdf", 1, Presuda::Upute, &[]),
            zapis("sve", "https://x.me/ef/upute", 1, Presuda::Upute, &[]),
            zapis("sve", "https://x.me/skladiste/3.pdf", 1, Presuda::Upute, &[]),
            zapis("sve", "https://x.me/fff/upute", 1, Presuda::Upute, &[]),
        ];
        let v = vlasnici(&z, &[("ff".into(), "https://x.me/ff".into()), ("ef".into(), "https://x.me/ef/".into())]);
        assert_eq!(v.iter().map(Option::as_deref).collect::<Vec<_>>(), [None, None, Some("ff"), Some("ef"), None, None]);
    }
}
