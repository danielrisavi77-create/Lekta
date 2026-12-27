//! Kad je web opet na redu: procitan do kraja tek iduci tjedan, a onaj sa zastitom od robota nakon sve dulje stanke.
use crate::obilazak::{Ishod, Zapis, PREKINUT};
use serde::{Deserialize, Serialize};

const DAN: u64 = 86_400;
pub const ZASTITA: &str = "zastita od robota";

/// `do_kad` u sekundama od 1970.; `web` i `stanje` vrijede dok web odmara.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Odmor { pub id: String, pub do_kad: u64, pub stanje: String, pub web: String, pub puta: u32, pub odbijen: bool }

impl Odmor {
    pub fn nakon(prije: Option<&Odmor>, i: &Ishod, pocetna: &str, sada: u64) -> Option<Odmor> {
        let puta = prije.filter(|p| p.stanje == i.stanje).map_or(0, |p| p.puta) + 1;
        // Odbijen je i web koji je usred obilaska poceo traziti provjeru posjetitelja.
        let odbio = |s: &str| [ZASTITA, "HTTP 403", "HTTP 429"].iter().any(|x| s.ends_with(x));
        let odbijen = odbio(&i.stanje) || i.propusteno.iter().any(|x| x.1.starts_with(PREKINUT) && odbio(&x.1));
        let dana = if odbijen { 3 << (puta - 1).min(3) } else if i.dovrseno { 6 } else { return None };
        Some(Odmor { id: i.id.clone(), do_kad: sada + dana * DAN, stanje: i.stanje.clone(), web: if i.web.is_empty() { pocetna.into() } else { i.web.clone() }, puta, odbijen })
    }

    /// `odmah` cita i dovrsene webove (nakon popravka crawlera), ali zastitu ne dira prije vremena.
    pub fn traje(&self, sada: u64, odmah: bool) -> bool { sada < self.do_kad && !(odmah && !self.odbijen) }

    /// Ishod bez ijednog zahtjeva: prijasnji nalazi ostaju, a krugovi odmora ne stare.
    pub fn ishod(&self, drzava: &str, mut zapisi: Vec<Zapis>) -> Ishod {
        for z in &mut zapisi { z.krug += 1 }
        let mut i = Ishod { id: self.id.clone(), drzava: drzava.into(), stanje: self.stanje.clone(), web: self.web.clone(), dovrseno: !self.odbijen, odmara: true, zapisi, ..Default::default() };
        i.prebroji();
        i
    }
}

/// Web koji se nije javio zbog mreze, a ne zato sto odbija robota: kasnije zna raditi kao i inace.
pub fn prolazno(i: &Ishod) -> bool {
    !i.odmara && ["isteklo vrijeme", "prazan odgovor", "HTTP 5", "Connection re", "connection closed"].iter().any(|x| i.stanje.starts_with(x))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ponavlja_se_samo_kvar_mreze() {
        for s in ["isteklo vrijeme", "HTTP 503", "Connection reset by peer (os error 104)", "prazan odgovor"] { assert!(prolazno(&ishod(s, false)), "{s}") }
        for s in ["u redu", ZASTITA, "HTTP 403", "HTTP 429", "robots.txt ne dopusta", "certifikat", "ime ne postoji"] { assert!(!prolazno(&ishod(s, false)), "{s}") }
        assert!(!prolazno(&Ishod { odmara: true, ..ishod("HTTP 503", false) }));
    }
    fn ishod(stanje: &str, dovrseno: bool) -> Ishod { Ishod { id: "u".into(), stanje: stanje.into(), dovrseno, ..Default::default() } }

    #[test]
    fn zastita_odmara_sve_dulje_a_nedovrsen_web_ne() {
        let (mut o, mut dani) = (None, vec![]);
        for _ in 0..5 { o = Odmor::nakon(o.as_ref(), &ishod(ZASTITA, false), "https://x.hr/", 0); dani.push(o.as_ref().unwrap().do_kad / DAN) }
        assert_eq!(dani, [3, 6, 12, 24, 24]);
        let z = o.unwrap();
        assert!(z.traje(0, true) && !z.traje(24 * DAN, false) && z.web == "https://x.hr/");
        let d = Odmor::nakon(Some(&z), &ishod("u redu", true), "", 0).unwrap();
        assert!((d.do_kad, d.puta) == (6 * DAN, 1) && d.traje(0, false) && !d.traje(0, true));
        let mut usred = ishod("u redu", false);
        usred.propusteno.push(("https://x.hr/".into(), format!("{PREKINUT}: {ZASTITA}")));
        assert!(Odmor::nakon(None, &usred, "", 0).is_some_and(|o| o.odbijen && o.traje(2 * DAN, true)));
        assert_eq!(Odmor::nakon(None, &ishod("u redu", false), "", 0), None);
    }
}
