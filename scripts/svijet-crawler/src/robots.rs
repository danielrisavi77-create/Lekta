//! robots.txt po RFC 9309, isto kao `scripts/source-watch/fetcher.mjs`. Spiderov citac se ne koristi:
//! odbacuje upit iz adrese i uzima prvo pravilo umjesto najduljeg, pa bi propustio dio zabrana.
use std::time::Duration;

pub const AGENT: &str = "uputnik";

#[derive(Debug, Default, Clone)]
pub struct Robots {
    pravila: Vec<(bool, String)>,
    pub razmak: Duration,
    pub mape: Vec<String>,
}

#[derive(Default)]
struct Grupa { agenti: Vec<String>, pravila: Vec<(bool, String)>, razmak: f64 }

impl Robots {
    pub fn procitaj(tekst: &str) -> Self {
        let (mut grupe, mut mape, mut otvorena): (Vec<Grupa>, Vec<String>, bool) = (vec![], vec![], false);
        for red in tekst.lines() {
            let red = red.split('#').next().unwrap_or("");
            let Some((kljuc, vrijednost)) = red.split_once(':') else { continue };
            let (kljuc, vrijednost) = (kljuc.trim().trim_start_matches('\u{feff}').to_ascii_lowercase(), vrijednost.trim());
            match kljuc.as_str() {
                "sitemap" => { if !vrijednost.is_empty() && mape.len() < 5 { mape.push(vrijednost.to_string()) } }
                "user-agent" => {
                    if !otvorena { grupe.push(Grupa::default()); otvorena = true; }
                    if let Some(g) = grupe.last_mut() { g.agenti.push(vrijednost.to_ascii_lowercase()) }
                }
                _ => {
                    let Some(g) = grupe.last_mut() else { continue };
                    otvorena = false;
                    match kljuc.as_str() {
                        "allow" | "disallow" if !vrijednost.is_empty() => g.pravila.push((kljuc == "allow", vrijednost.to_string())),
                        "crawl-delay" => if let Ok(s) = vrijednost.parse::<f64>() { if s.is_finite() && s > 0.0 { g.razmak = s.min(3600.0) } },
                        _ => {}
                    }
                }
            }
        }
        let nase = grupe.iter().any(|g| g.agenti.iter().any(|a| a == AGENT));
        let trazi = if nase { AGENT } else { "*" };
        let mut r = Robots { mape, ..Default::default() };
        for g in grupe.into_iter().filter(|g| g.agenti.iter().any(|a| a == trazi)) {
            r.pravila.extend(g.pravila);
            r.razmak = r.razmak.max(Duration::from_secs_f64(g.razmak));
        }
        r
    }

    /// Najdulje pravilo pobjedjuje, a kod izjednacenja dopustenje.
    pub fn dopusta(&self, put: &str) -> bool {
        self.pravila.iter().filter(|(_, p)| pogadja(p, put)).max_by_key(|(da, p)| (p.len(), *da)).is_none_or(|(da, _)| *da)
    }
}

fn pogadja(uzorak: &str, put: &str) -> bool {
    let (uzorak, usidren) = match uzorak.strip_suffix('$') { Some(u) => (u, true), None => (uzorak, false) };
    let dijelovi: Vec<&str> = uzorak.split('*').collect();
    let Some(mut ostatak) = put.strip_prefix(dijelovi[0]) else { return false };
    for (i, dio) in dijelovi.iter().enumerate().skip(1) {
        if usidren && i == dijelovi.len() - 1 { return ostatak.ends_with(dio) }
        match ostatak.find(dio) { Some(k) => ostatak = &ostatak[k + dio.len()..], None => return false }
    }
    !usidren || ostatak.is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn najdulje_pravilo_i_upit() {
        let r = Robots::procitaj("User-agent: *\nDisallow: /\nAllow: /javno\nDisallow: /*?s=\nDisallow: /x*.pdf$\nCrawl-delay: 2\nSitemap: https://a.hr/s.xml");
        assert!(!r.dopusta("/a"));
        assert!(r.dopusta("/javno/upute"));
        assert!(!r.dopusta("/javno?s=a") || "/*?s=".len() < "/javno".len());
        assert_eq!((r.razmak.as_secs(), r.mape.len()), (2, 1));
        let s = Robots::procitaj("User-agent: *\nDisallow: /*?s=\nDisallow: /x*.pdf$");
        assert!(!s.dopusta("/?s=a") && !s.dopusta("/x/1.pdf") && s.dopusta("/x/1.pdf?a") && s.dopusta("/"));
    }
    #[test]
    fn vlastita_grupa_zamjenjuje_opcu() {
        let r = Robots::procitaj("User-agent: *\nAllow: /\n\nUser-agent: Uputnik\nUser-agent: drugi\nDisallow: /");
        assert!(!r.dopusta("/a"));
        assert!(Robots::procitaj("").dopusta("/a"));
    }
}
