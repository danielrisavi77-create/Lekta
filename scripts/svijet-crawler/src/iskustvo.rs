//! Sto su prijasnji krugovi naucili o webu: odjeljci u kojima su bile upute idu prvi, a jalovi zadnji i rjedje.
use crate::adrese::{kljuc, odjeljak};
use crate::obilazak::{Vrsta, Zapis};
use crate::rjecnik::Presuda;
use spider::url::Url;
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub struct Iskustvo { odjeljci: HashMap<String, (u32, bool)> }

/// Odjeljak i cijeli prvi dio putanje: arhiva vijesti ima mapu za svaki mjesec, pa svaka za sebe izgleda premalo procitana.
fn mjesta(url: &Url) -> impl Iterator<Item = (String, u32)> {
    let prvi = url.path_segments().and_then(|mut d| { let p = d.next()?; d.next()?; Some(format!("{}/{p}/*", url.host_str()?)) });
    // Korijen weba nije odjeljak: WordPress ondje drzi sve stranice.
    [(odjeljak(url), 12), (prvi.unwrap_or_default(), 24)].into_iter().filter(|(m, _)| m.contains(['/', '?']))
}

impl Iskustvo {
    pub fn iz<'a>(zapisi: impl Iterator<Item = &'a Zapis> + Clone) -> Self {
        let vrijedi = |z: &&Zapis| matches!(z.presuda, Some(Presuda::Upute | Presuda::Mozda | Presuda::Sken));
        let nalazi: HashSet<String> = zapisi.clone().filter(vrijedi).filter_map(|z| Url::parse(&z.url).ok()).map(|u| kljuc(&u)).collect();
        let mut odjeljci = HashMap::<String, (u32, bool)>::new();
        for z in zapisi.filter(|z| matches!(z.vrsta, Vrsta::Stranica | Vrsta::Dokument)) {
            let Ok(url) = Url::parse(&z.url) else { continue };
            // Stranica koja vodi do upute vrijedi koliko i uputa: ondje ce se pojaviti i sljedeca.
            let plodna = nalazi.contains(&kljuc(&url)) || z.veze.iter().any(|v| Url::parse(&v.url).is_ok_and(|x| nalazi.contains(&kljuc(&x))));
            for (m, _) in mjesta(&url) { let o = odjeljci.entry(m).or_default(); o.0 += 1; o.1 |= plodna }
        }
        Self { odjeljci }
    }
    pub fn plodan(&self, url: &Url) -> bool { let m = odjeljak(url); m.contains(['/', '?']) && self.odjeljci.get(&m).is_some_and(|o| o.1) }
    pub fn jalov(&self, url: &Url) -> bool { !self.plodan(url) && mjesta(url).any(|(m, najmanje)| self.odjeljci.get(&m).is_some_and(|o| !o.1 && o.0 >= najmanje)) }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn zapis(url: &str, presuda: Presuda, veze: &[&str]) -> Zapis {
        let veze = veze.iter().map(|v| crate::obilazak::Veza { ocjena: 5, vrsta: Vrsta::Stranica, url: v.to_string(), naziv: String::new() }).collect();
        Zapis { ustanova: "u".into(), url: url.into(), vrsta: Vrsta::Stranica, sha: String::new(), etag: None, izmjena: None, krug: 1, mirno: 0, presuda: Some(presuda), naziv: String::new(), veze }
    }

    #[test]
    fn plodni_i_jalovi_odjeljci() {
        let mut z: Vec<Zapis> = (0..12).map(|i| zapis(&format!("https://x.hr/vijesti/{i}"), Presuda::Ne, &[])).collect();
        z.extend((0..11).map(|i| zapis(&format!("https://x.hr/malo/{i}"), Presuda::Ne, &[])));
        z.extend((0..24).map(|i| zapis(&format!("https://x.hr/arhiva/{i}/a"), Presuda::Ne, &[])));
        z.extend((0..30).map(|i| zapis(&format!("https://x.hr/stranica-{i}"), Presuda::Ne, &[])));
        z.extend((0..30).map(|i| zapis(&format!("https://x.hr/studij/{i}"), Presuda::Ne, if i == 7 { &["https://x.hr/upload/u.pdf"] } else { &[] })));
        z.push(zapis("https://x.hr/upload/u.pdf", Presuda::Upute, &[]));
        let i = Iskustvo::iz(z.iter());
        let u = |p: &str| Url::parse(&format!("https://x.hr/{p}")).unwrap();
        assert!(i.jalov(&u("vijesti/nova")) && i.jalov(&u("arhiva/99/nova")));
        assert!(i.plodan(&u("studij/nova")) && i.plodan(&u("upload/nova.pdf")));
        for p in ["malo/nova", "nova", "studij/nova", "drugo/nova"] { assert!(!i.jalov(&u(p)), "{p}") }
        assert!(!i.plodan(&u("vijesti/nova")) && !Iskustvo::default().jalov(&u("vijesti/nova")));
    }
}
