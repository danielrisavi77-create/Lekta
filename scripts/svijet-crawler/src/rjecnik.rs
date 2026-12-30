//! Rijeci na 18 jezika (`rjecnik.json`, `oblik.json`; dijeli ih i `discovery/svijet`): naziv poveznice bira sto se cita, a sadrzaj odlucuje.
use crate::adrese::{naziv_i_mjesto, nastavak};
use aho_corasick::AhoCorasick;
use spider::url::Url;
use std::collections::{BTreeMap, HashMap};
use unicode_normalization::UnicodeNormalization;

pub fn pojednostavi(tekst: &str) -> String {
    let mut out = String::with_capacity(tekst.len() + 2);
    out.push(' ');
    for c in tekst.nfkd().filter(|c| !unicode_normalization::char::is_combining_mark(*c)).flat_map(char::to_lowercase) {
        let c = match c { 'đ' => 'd', 'ł' => 'l', 'ı' => 'i', 'ø' => 'o', c => c };
        if c.is_alphanumeric() { out.push(c) } else if !out.ends_with(' ') { out.push(' ') }
    }
    if !out.ends_with(' ') { out.push(' ') }
    out
}

struct Popis { ac: AhoCorasick, vrsta: Vec<(u16, u32)>, granica: Vec<bool> }

impl Popis {
    fn novi(rijeci: Vec<(String, (u16, u32))>) -> Self {
        // Ista rijec u dva srodna jezika ("diplomski rad") smije se brojati samo jednom.
        let mut spojeno = BTreeMap::<(String, u16), u32>::new();
        for (w, (k, bit)) in rijeci { *spojeno.entry((w, k)).or_default() |= bit }
        let r: Vec<(String, (u16, u32))> = spojeno.into_iter().map(|((w, k), bit)| (w, (k, bit))).map(|(w, k)| {
            let p = pojednostavi(&w);
            (if w.ends_with(' ') { p[1..].to_string() } else { p.trim().to_string() }, k)
        }).filter(|(w, _)| !w.trim().is_empty()).collect();
        // Kinesko i japansko pismo nema razmaka izmedju rijeci, pa se ondje ne trazi pocetak rijeci.
        let granica = r.iter().map(|(w, _)| w.chars().next().is_some_and(|c| (c as u32) < 0x2E80)).collect();
        let vrsta = r.iter().map(|x| x.1).collect();
        Popis { ac: AhoCorasick::new(r.iter().map(|x| x.0.as_str())).expect("rjecnik"), vrsta, granica }
    }
    fn broji(&self, t: &str, jezici: u32, mut f: impl FnMut(u16)) {
        for m in self.ac.find_overlapping_iter(t) {
            let i = m.pattern().as_usize();
            if self.vrsta[i].1 & jezici == 0 { continue }
            if !self.granica[i] || t[..m.start()].chars().next_back().is_none_or(|c| !c.is_alphanumeric()) { f(self.vrsta[i].0) }
        }
    }
}

/// Bosanski i crnogorski nemaju svoj popis: pokrivaju ih hrvatske i srpske rijeci.
fn srodni(jezik: &str) -> std::slice::Iter<'_, &str> { match jezik { "bs" | "cnr" => ["sr", "hr"].iter(), _ => SVI.iter().find(|x| **x == jezik).map_or([].iter(), |x| std::slice::from_ref(x).iter()) } }
const SVI: [&str; 19] = ["en", "hr", "sl", "de", "fr", "es", "pt", "it", "pl", "cs", "tr", "uk", "id", "ja", "zh", "sr", "hu", "mk", "sq"];

const UPUTA: u16 = 1;
const RAD: u16 = 2;
const PUT: u16 = 4;
const NE: u16 = 8;
const SLABO: u16 = 16;
const OBJAVA: u16 = 32;
const AKTI: u16 = 64;
/// Obrasci i radnje oko rada (prijava teme, izvjesce o ocjeni): o obliku rada ne govore.
const POSTUPAK: u16 = 128;
const IZRADA: u16 = 256;
/// Primjer ili metodologija izrade: uputa, ali prevruca rijec za trazenje.
const UZOR: u16 = 512;
const CASOPIS: u16 = 1024;
/// Prazan rad s postavljenim stilovima: oblik je u datoteci, a ne u recenicama.
const PREDLOZAK: u16 = 2048;
/// Pravila cijelog studija ("Pravila doktorskih studija") znaju u jednom poglavlju propisati i oblik rada.
const STUDIJ: u16 = 4096;

pub struct Rjecnik { nazivi: Popis, oblik: Popis, rad: Popis, trazi: HashMap<String, String>, jezici: HashMap<String, u32> }

/// Rjecnik ogranicen na jezik ustanove i engleski: njemacko "Promotion" je doktorat, a englesko nije.
pub struct Citac<'a> { r: &'a Rjecnik, jezici: u32 }

#[derive(serde::Deserialize)]
struct Jezik { uputa: Vec<String>, rad: Vec<String>, put: Vec<String>, #[serde(default)] slabo: Vec<String>, #[serde(default)] objava: Vec<String>, #[serde(default)] akti: Vec<String>, #[serde(default)] postupak: Vec<String>, #[serde(default)] izrada: Vec<String>, #[serde(default)] uzor: Vec<String>, #[serde(default)] casopis: Vec<String>, #[serde(default)] predlozak: Vec<String>, #[serde(default)] studij: Vec<String>, ne: Vec<String>, trazi: String }

#[derive(Debug, PartialEq, Clone, Copy, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Presuda { Upute, Mozda, Ne, Sken, Necitljivo, Vanjsko }

impl Default for Rjecnik { fn default() -> Self { Self::novi() } }

impl Rjecnik {
    /// Otisak popisa rijeci: kad se promijeni, zapamcene stranice treba procitati iznova.
    pub fn otisak() -> String { crate::citaj::sazmi(include_bytes!("../rjecnik.json")) }

    pub fn novi() -> Self {
        let j: BTreeMap<String, Jezik> = serde_json::from_str(include_str!("../rjecnik.json")).expect("rjecnik.json");
        let o: BTreeMap<String, Vec<String>> = serde_json::from_str(include_str!("../oblik.json")).expect("oblik.json");
        let (mut n, mut rad, mut trazi, mut jezici) = (vec![], vec![], HashMap::new(), HashMap::new());
        for (i, (kod, x)) in j.into_iter().enumerate() {
            let bit = 1u32 << i;
            jezici.insert(kod.clone(), bit);
            rad.extend(x.rad.iter().map(|w| (w.clone(), (RAD, bit))));
            for (w, k) in [(x.uputa, UPUTA), (x.rad, RAD), (x.put, PUT), (x.slabo, SLABO), (x.objava, OBJAVA), (x.akti, AKTI), (x.postupak, POSTUPAK), (x.izrada, IZRADA), (x.uzor, UZOR), (x.casopis, CASOPIS), (x.predlozak, PREDLOZAK | UPUTA), (x.studij, STUDIJ), (x.ne, NE)] { n.extend(w.into_iter().map(|w| (w, (k, bit)))) }
            trazi.insert(kod, x.trazi);
        }
        // Slova A do H su vrste oblika; prve tri (font, prored, margine) nose najvise.
        let red = ["font", "prored", "margina", "citat", "literatura", "naslovnica", "numeracija", "sazetak"];
        let oblik = red.iter().enumerate().flat_map(|(i, k)| o[*k].iter().map(move |w| (w.clone(), (i as u16, u32::MAX)))).collect();
        Rjecnik { nazivi: Popis::novi(n), oblik: Popis::novi(oblik), rad: Popis::novi(rad), trazi, jezici }
    }

    /// Rijeci za pretragu WordPressa, odvojene s `|`. `jezik` smije biti popis (`bs,hr`); vrijedi prvi poznati.
    pub fn trazi(&self, jezik: &str) -> Option<&str> { jezik.split(',').flat_map(srodni).find_map(|j| self.trazi.get(*j)).map(String::as_str) }

    /// Nepoznat jezik znaci sve rijeci.
    pub fn za(&self, jezik: &str) -> Citac<'_> { Citac { r: self, jezici: match jezik.split(',').flat_map(srodni).filter_map(|j| self.jezici.get(*j)).fold(0, |a, b| a | b) { 0 => u32::MAX, b => b | self.jezici["en"] } } }
}

impl Citac<'_> {
    fn oznake(&self, naziv: &str) -> u16 { let mut z = 0; self.r.nazivi.broji(&pojednostavi(naziv), self.jezici, |k| z |= k); z }

    /// Govori li naziv ili adresa o studentskom radu (stranica o radovima daje kontekst svojim poveznicama).
    pub fn o_radu(&self, naziv: &str) -> bool { self.oznake(naziv) & RAD != 0 }

    /// "Obrana diplomskog rada" je objava, a "Upute za izradu i obranu diplomskog rada" uputa: uputa o radu nadjacava odbijanje.
    fn odbij(z: u16) -> bool { z & NE != 0 || z & OBJAVA != 0 && z & (UPUTA | RAD) != UPUTA | RAD }

    pub fn odbijeno(&self, naziv: &str) -> bool { Self::odbij(self.oznake(naziv)) }

    /// `naziv` je tekst poveznice i zadnji dio adrese, `mjesto` ostatak adrese. Odbijaju samo rijeci iz naziva.
    pub fn dokument(&self, naziv: &str, mjesto: &str, na_stranici_o_radu: bool) -> u32 {
        let z = self.oznake(naziv);
        if Self::odbij(z) { return 0 }
        let blizu = na_stranici_o_radu || self.o_radu(mjesto);
        match (z & UPUTA != 0, z & RAD != 0, blizu) { (true, true, _) => 10, (true, _, true) => 7, (_, true, true) => 4, (true, ..) if z & STUDIJ != 0 => 6, _ => 0 }
    }

    /// "Propisi i dokumenta" je popis akata i kad ga web drzi medu vijestima; "Dokumenti za upis kandidata na studij" je vijest.
    pub fn popis_akata(&self, naziv: &str) -> bool {
        let z = self.oznake(naziv);
        z & AKTI != 0 && z & (NE | OBJAVA) == 0 && naziv.split_whitespace().count() <= 4
    }

    pub fn stranica(&self, naziv: &str, mjesto: &str) -> u32 {
        let z = self.oznake(naziv);
        if Self::odbij(z) { return 0 }
        let blizu = self.o_radu(mjesto);
        match (z & UPUTA != 0, z & RAD != 0, z & PUT != 0) { (true, true, _) => 10, (true, ..) if blizu => 9, (_, true, true) => 7, (_, true, _) => 6, _ if z & AKTI != 0 => 6, (_, _, true) => 5, (true, ..) => 4, _ if blizu || z & SLABO != 0 => 3, _ => 0 }
    }

    /// Zadnja rijec o nalazu, prema nazivu i adresi: sadrzaj stranice studija ili gotovog rada zna izgledati kao uputa.
    /// `None` znaci da nije nalaz. Vrijedi i za presude iz prijasnjih krugova.
    pub fn nalaz(&self, presuda: Presuda, dokument: bool, naziv: &str, url: &Url) -> Option<Presuda> {
        let (ime, mjesto) = naziv_i_mjesto(naziv, url);
        let z = self.oznake(&ime);
        // Casopis se prepoznaje i po poddomeni: `casopis.f.rs/.../Authors_Guidelines`.
        let gdje = self.oznake(&mjesto) | self.oznake(url.host_str().unwrap_or(""));
        if z & POSTUPAK != 0 && z & IZRADA == 0 || (z | gdje) & CASOPIS != 0 || dokument && Self::odbij(z) { return None }
        let (uputa, rad) = (z & (UPUTA | UZOR) != 0, z & RAD != 0);
        match presuda {
            // Naslov stranice nosi i ime weba, pa se ondje trazi izricita uputa o radu.
            Presuda::Upute if !dokument && !uputa => Some(Presuda::Mozda),
            Presuda::Mozda if !dokument && !(uputa && (rad || self.o_radu(&mjesto))) => None,
            // PDF nazvan samo po radu najcesce je predani rad; prazni predlozak je Word.
            Presuda::Upute if dokument && !uputa && rad && nastavak(url) == "pdf" => Some(Presuda::Mozda),
            Presuda::Mozda if dokument && !uputa && rad && nastavak(url) == "pdf" => None,
            p => Some(p),
        }
    }

    pub fn predlozak(&self, naziv: &str) -> bool { self.oznake(naziv) & PREDLOZAK != 0 }

    /// Koliko puta tekst govori kao uputa ili pravilnik; sam studentski rad to ne cini.
    fn pravila(&self, t: &str) -> usize { let mut n = 0; self.r.nazivi.broji(t, self.jezici, |k| n += (k & UPUTA != 0) as usize); n }

    /// Uputa mora govoriti o radu i o vise vrsta oblikovanja, od kojih barem jedna nije tek dio rada.
    /// Kad vec naziv kaze da je rijec o uputi za rad (ocjena 10), dovoljna je jedna jaka vrsta, a pravilnik o radu bez
    /// oblikovanja ostaje mozda.
    pub fn presudi(&self, tekst: &str, ocjena: u32) -> Presuda {
        let t = pojednostavi(tekst);
        if t.chars().take(200).count() < 200 { return Presuda::Sken }
        // Predani studentski rad ima sve dijelove rada, ali je dug i na pocetku se ne predstavlja kao uputa.
        if ocjena < 7 && t.len() > 40_000 && self.pravila(&t.chars().take(4000).collect::<String>()) == 0 { return Presuda::Ne }
        let (mut radova, mut vrste) = (0, 0u8);
        self.r.rad.broji(&t, self.jezici, |_| radova += 1);
        self.r.oblik.broji(&t, self.jezici, |k| vrste |= 1 << k);
        let sigurno = ocjena == 10;
        let (sve, jake) = (vrste.count_ones(), (vrste & 0b111).count_ones());
        if radova >= 2 && (jake >= 2 && sve >= 4 || sigurno && jake >= 1 && sve >= 4) { Presuda::Upute } else if radova >= 2 && jake >= 1 && sve >= 3 || sigurno && radova >= 4 && sve >= 2 && self.pravila(&t) >= 3 { Presuda::Mozda } else { Presuda::Ne }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nazivi_na_vise_jezika() {
        let r = Rjecnik::novi();
        let r = r.za("");
        for n in ["Upute za izradu diplomskog rada", "Thesis formatting guidelines", "Leitfaden Bachelorarbeit", "Guía para la tesis", "Вимоги до оформлення кваліфікаційної роботи", "修士論文の手引き", "硕士学位论文格式规范", "Tez yazım kılavuzu", "Pedoman Penulisan Skripsi", "Pokyny pro diplomové práce"] {
            assert_eq!(r.dokument(n, "", false), 10, "{n}");
        }
        assert_eq!(r.dokument("Thesis defense event guidelines", "", false), 0);
        assert_eq!(r.dokument("Template", "", true), 7);
        assert_eq!(r.dokument("Template", "", false), 0);
        // Popis obranjenih radova nije uputa: naslov rada unutar mape o radovima vrijedi manje od same stranice.
        assert!(r.stranica("Umweltethik", "/abschlussarbeiten") < r.stranica("Abschlussarbeiten", "/forschung"));
        let svi = Rjecnik::novi();
        assert!(!svi.za("en").o_radu("Promotion of health") && svi.za("de").o_radu("Promotion"));
        let h = svi.za("hr");
        assert_eq!(h.dokument("Pravilnik o završnom radu", "", false), 10);
        assert_eq!(h.dokument("Predložak-ocjenski radovi", "", false), 10);
        assert_eq!(h.dokument("Upute za izradu i obranu diplomskog rada", "", false), 10);
        assert_eq!((h.dokument("Upute autorima", "/diplomski-rad", true), h.stranica("Obrana diplomskog rada", "")), (0, 0));
        assert_eq!((h.dokument("Obavijest o javnoj obrani teme doktorskog rada", "", true), h.stranica("Obavijest o javnoj obrani doktorske disertacije", "")), (0, 0));
        assert_eq!(h.dokument("Priručnik za izradu i obranu završnih radova", "", false), 10);
        for (j, n) in [("hr", "Preporuke za pisanje diplomskih radova"), ("sr", "Metodološka uputstva"), ("sr", "Препоруке за израду завршног рада"), ("sl", "Priporočila za izdelavo diplomskega dela"), ("hu", "Ajánlások a szakdolgozat elkészítéséhez"), ("de", "Empfehlungen zur Erstellung einer Masterarbeit")] { assert_eq!(svi.za(j).dokument(n, "", false), 10, "{n}") }
        // Preporuke su i dio gotovog rada, pa sama rijec nije uputa.
        assert_eq!((h.dokument("Preporuke Vijeća Europe", "", true), svi.za("en").dokument("graduate_manual_2025_2026.pdf", "", false)), (0, 6));
        for n in ["DR.08 formalno oblikovanje rada", "Dokumentacija_za_izradu_zavrsnih_radova"] { assert_eq!(h.dokument(n, "", false), 10, "{n}") }
        // Predani rad na uvidu nosi ime studenta i nije uputa; oblikovanje i dokumentacija bez rada nisu nista.
        assert_eq!((h.dokument("Ana Anić (javni uvid do 15. prosinca)", "/zavrsni-rad", true), h.dokument("Oblikovanje web stranice", "", false), h.dokument("Natječajna dokumentacija", "", false)), (0, 0, 0));
        let s = svi.za("sr");
        assert_eq!((s.dokument("Обавештење о одбрани мастер рада", "", true), s.dokument("Izveštaj Komisije za ocenu master rada", "", true), s.dokument("Правилник о изради и одбрани завршног рада", "", false)), (0, 0, 10));
        assert_eq!((h.dokument("Obrazac za prijavu završnog rada", "", true), h.dokument("Upute za prijavu i izradu završnog rada", "", true)), (0, 10));
        assert!(h.stranica("Studenti", "") > h.stranica("Studiji", "") && h.stranica("Studiji", "") > 0);
        assert!(h.stranica("Dokumenti", "") > h.stranica("Studenti", ""), "na sporom webu popis akata ide prije opcih stranica");
        // Pocetak rijeci: "hypothesis" nije "thesis".
        assert!(!r.o_radu("hypothesis") && r.o_radu("bachelor-thesis"));
    }
    #[test]
    fn naziv_ima_zadnju_rijec() {
        let r = Rjecnik::novi();
        let h = r.za("hr");
        let n = |p, dokument, naziv: &str, put: &str| h.nalaz(p, dokument, naziv, &Url::parse(&format!("https://f.hr{put}")).unwrap());
        let (u, m) = (Presuda::Upute, Presuda::Mozda);
        for (naziv, put) in [("Prijava teme doktorskog rada", "/Obrazac_04.doc"), ("DR.10 Izvještaj o ocjeni doktorskog rada s uputama", "/a.doc"), ("Upute za prijavu teme doktorskog rada", "/a.doc"), ("Molba za produljenje predaje završnog rada", "/a.doc"), ("Ana Anić (javni uvid do 8. rujna)", "/zavrsni-rad.pdf"), ("Manuscript preparation", "/casopis/a.pdf")] {
            assert_eq!(n(u, true, naziv, put), None, "{naziv}");
        }
        for (naziv, put) in [("Naputak za prijavu, oblikovanje i opremu diplomskog rada", "/a.pdf"), ("Upute za prijavu, izradu i obranu završnog rada", "/a.pdf"), ("Primjer diplomskog rada", "/a.pdf"), ("Preuzimanje", "/1.pdf"), ("Obrazac br. 9 Specijalistički rad", "/a.docx")] {
            assert_eq!(n(u, true, naziv, put), Some(u), "{naziv}");
        }
        assert_eq!((n(u, true, "Doktorski rad Ana Anić", "/a.pdf"), n(m, true, "Doktorski rad Ana Anić", "/a.pdf"), n(m, true, "Završni rad", "/a.dotx")), (Some(m), None, Some(m)));
        // Stranica studija nabraja sve o radu, ali nije uputa; casopis daje upute svojim autorima.
        assert_eq!((n(u, false, "Socijalna pedagogija", "/studiji/diplomski"), n(m, false, "Socijalna pedagogija", "/studiji/diplomski"), n(u, false, "Acta", "/nakladnistvo/acta")), (Some(m), None, None));
        assert_eq!((n(u, false, "Upute za pisanje seminarskih radova", "/upute"), n(m, false, "Smjernice", "/diplomski-rad/smjernice")), (Some(u), Some(m)));
        assert_eq!(n(m, false, "Pravila za pisanje i izrada diplomskog rada", "/diplomandi"), Some(m));
        assert_eq!(r.za("sl").nalaz(u, true, "Skupne usmeritve za pripravo zaključnih del", &Url::parse("https://f.si/a.pdf").unwrap()), Some(u));
    }
    #[test]
    fn popis_akata_nije_vijest() {
        let r = Rjecnik::novi();
        for (j, n) in [("cnr", "Propisi i dokumenta"), ("sr", "Прописи"), ("hr", "Pravilnici"), ("sl", "Pravilniki"), ("hu", "Szabályzatok")] { assert!(r.za(j).popis_akata(n), "{n}") }
        for (j, n) in [("hr", "Studenti"), ("hr", "Potrebni dokumenti za upis kandidata na studij"), ("cnr", "Rektorka primila goste")] { assert!(!r.za(j).popis_akata(n), "{n}") }
    }
    /// Sto se nauci na jednoj zemlji vrijedi za sve: predlozak u Wordu prepoznaje se na svakom jeziku.
    #[test]
    fn predlozak_i_zavrsetak_studija() {
        let r = Rjecnik::novi();
        for (j, n) in [("en", "Thesis template"), ("hr", "Predložak za Završni rad"), ("sl", "Predloga za diplomsko delo"), ("de", "Vorlage Bachelorarbeit"), ("fr", "Modèle de mémoire"), ("es", "Plantilla TFG"), ("pt", "Modelo de TCC"), ("it", "Modello tesi di laurea"), ("pl", "Szablon pracy dyplomowej"), ("cs", "Šablona diplomové práce"), ("tr", "Tez şablonu"), ("uk", "Шаблон дипломної роботи"), ("id", "Template skripsi"), ("ja", "論文テンプレート"), ("zh", "学位论文模板"), ("sr", "Шаблон за мастер рад"), ("hu", "Szakdolgozat sablon"), ("mk", "Шаблон за магистерски труд")] {
            assert!(r.za(j).predlozak(n), "{n}");
            assert_eq!(r.za(j).dokument(n, "", false), 10, "{n}");
        }
        // Pravila studija ne spominju rad u nazivu, a znaju propisati njegov oblik, pa ne cekaju iza stranica za studente (5); opci akti i dalje ne vrijede zahtjeva.
        for (j, n) in [("cnr", "Pravila doktorskih studija"), ("hr", "Pravilnik o doktorskom studiju"), ("sr", "Правилник о докторским студијама"), ("sl", "Pravilnik o podiplomskem študiju"), ("hu", "Doktori szabályzat"), ("mk", "Правилник за втор циклус студии"), ("en", "Doctoral studies regulations"), ("pl", "Regulamin studiów")] {
            assert_eq!(r.za(j).dokument(n, "", false), 6, "{n}");
        }
        assert_eq!((r.za("cnr").dokument("Pravila kućnog reda", "", false), r.za("hr").dokument("Raspored doktorskog studija", "", false)), (0, 0));
        assert!(!r.za("hr").predlozak("Upute za završni rad") && !r.za("hr").predlozak("Predstavljanje studija"));
        for (j, n) in [("hr", "Pravilnik o postupku provedbe završetka studija za studije STRO"), ("sr", "Правилник о завршетку студија"), ("sl", "Pravilnik o zaključku študija"), ("hu", "Záróvizsga szabályzat"), ("cs", "Pravidla státních závěrečných zkoušek"), ("pl", "Regulamin egzaminu dyplomowego"), ("es", "Reglamento de trabajos de titulación"), ("mk", "Правилник за завршување на студии")] {
            assert_eq!(r.za(j).dokument(n, "", false), 10, "{n}");
        }
        let predlozak = "ZAVRŠNI RAD Ime Prezime Zagreb. ZAVRŠNI RAD Mentor Student. Izjavljujem da sam ovaj rad izradio samostalno koristeći znanja stečena tijekom studija i navedenu literaturu. SADRŽAJ POPIS SLIKA POPIS TABLICA SAŽETAK SUMMARY UVOD Podnaslov uvoda NASLOV POGLAVLJA ZAKLJUČAK LITERATURA PRILOZI ";
        assert_eq!((r.za("hr").presudi(predlozak, 10), r.za("hr").presudi(&format!("{predlozak} font  prored  margin "), 10)), (Presuda::Ne, Presuda::Upute));
    }
    /// Objave ocjena ima na tisuce, a "zavrsni ispit" i "predlog ocjena" zvuce kao predlozak zavrsnog rada.
    #[test]
    fn rezultati_ispita_nisu_upute() {
        let r = Rjecnik::novi();
        for (j, n) in [("cnr", "rezultati-zavrsnog-ispita-i-predlog-ocjena"), ("cnr", "bodovno-stanje-sa-predlogom-ocjena-nakon-zavrsnog-ispita"), ("sr", "Резултати завршног испита и предлог оцена"), ("hr", "Rezultati popravnog završnog ispita"), ("sl", "Rezultati izpita iz predmeta Diplomsko delo"), ("hu", "Záróvizsga eredmények szabályzat")] {
            assert_eq!((r.za(j).stranica(n, ""), r.za(j).dokument(n, "", false)), (0, 0), "{n}");
        }
        for (j, n) in [("cnr", "uputstvo-za-izradu-zavrsnog-ispita"), ("cnr", "smjernice-za-pisanje-master-rada"), ("hr", "Predložak završnog rada")] { assert_eq!(r.za(j).stranica(n, ""), 10, "{n}") }
    }
    /// Izvjestaj o necijem doktoratu nije uputa, a u nazivu nosi ime doktoranda.
    #[test]
    fn izvjestaj_o_doktoratu_nije_nalaz() {
        let (r, u) = (Rjecnik::novi(), Url::parse("https://f.xx/dok/Obrazac-6-Ime-Prezime.pdf").unwrap());
        for (j, n) in [("sr", "Извештај о оцени урађене докторске дисертације"), ("sr", "Извјештај о урађеној докторској дисертацији – Име Презиме"), ("sr", "Izveštaj o oceni doktorske disertacije"), ("bs,hr", "Izvještaj o ocjeni urađene doktorske disertacije"), ("sl", "Poročilo o oceni doktorske disertacije"), ("hu", "Opponensi vélemény doktori értekezés"), ("mk", "Извештај за оцена на докторска дисертација")] {
            for p in [Presuda::Upute, Presuda::Mozda, Presuda::Sken] { assert_eq!(r.za(j).nalaz(p, true, n, &u), None, "{n}") }
        }
        for (j, n) in [("sr", "Упутство за израду докторске дисертације"), ("sl", "Navodila za izdelavo doktorske disertacije"), ("hu", "Doktori értekezés formai követelmények")] { assert_eq!(r.za(j).nalaz(Presuda::Upute, true, n, &u), Some(Presuda::Upute), "{n}") }
    }
    #[test]
    fn casopis_i_izdavastvo_nisu_uputa_za_rad() {
        let r = Rjecnik::novi();
        let n = |j: &str, naziv: &str, url: &str| r.za(j).nalaz(Presuda::Upute, true, naziv, &Url::parse(url).unwrap());
        for (j, naziv) in [("hr", "Pravilnik o izdavačkoj djelatnosti"), ("bs", "Pravilnik o izdavačkoj djelatnosti"), ("sr", "Правилник о издавачкој делатности"), ("sr", "Упутство за ауторе"), ("sl", "Pravilnik o založniški dejavnosti"), ("sl", "Navodila za avtorje"), ("hu", "Kiadói szabályzat"), ("mk", "Правилник за издавачка дејност"), ("de", "Hinweise für Autoren"), ("es", "Normas para autores"), ("pl", "Wytyczne dla autorów")] { assert_eq!(n(j, naziv, "https://f.xx/a.pdf"), None, "{naziv}") }
        assert_eq!(n("sr", "Authors Guidelines", "https://casopis.f.rs/index.php/a/Authors_Guidelines"), None);
        for (j, naziv) in [("sl", "Navodila avtorjem pisnih nalog"), ("sr", "Упутство за израду мастер рада"), ("hu", "Szakdolgozat útmutató"), ("fr", "Guide du mémoire et de la revue de littérature")] { assert_eq!(n(j, naziv, "https://f.xx/a.pdf"), Some(Presuda::Upute), "{naziv}") }
    }
    #[test]
    fn srodni_jezici() {
        let r = Rjecnik::novi();
        assert_eq!(r.jezici.len(), SVI.len());
        for (j, n) in [("sl", "NAVODILA ZA OBLIKOVANJE PISNIH IZDELKOV"), ("sl", "TEHNICNA-NAVODILA-2025"), ("mk", "Упатство за изработка на магистерски труд"), ("sr", "Упутство за израду мастер рада"), ("sr", "Uputstvo za izradu završnog rada"), ("bs,hr", "Pravilnik o završnom radu i završni rad"), ("cnr", "Pravila za magistarski rad"), ("hu", "Szakdolgozat formai követelmények")] {
            assert_eq!(r.za(j).dokument(n, "", false), 10, "{n}");
        }
        assert!(!r.za("hr").o_radu("szakdolgozat") && r.trazi("cnr") == r.trazi("sr") && r.trazi("xx").is_none());
        let mut n = 0;
        r.za("bs").r.rad.broji(&pojednostavi("diplomski rad"), r.za("bs").jezici, |_| n += 1);
        assert_eq!(n, 1, "zajednicka rijec broji se jednom");
    }
    #[test]
    fn sadrzaj_odlucuje() {
        let r = Rjecnik::novi();
        let r = r.za("");
        let uputa = "The thesis must use Times New Roman 12, double spacing and margins of 2.5 cm. Every thesis has a title page, an abstract and a list of references. ".repeat(2);
        assert_eq!(r.presudi(&uputa, 0), Presuda::Upute);
        assert_eq!(r.presudi(&"This thesis studies rivers. The abstract and the list of references follow the title page. ".repeat(4), 10), Presuda::Ne);
        assert_eq!(r.presudi("  ", 0), Presuda::Sken);
        let oblika = |t: &str| { let mut z = 0; r.r.oblik.broji(&pojednostavi(t), u32::MAX, |k| z |= 1 << k); z & 1 };
        assert_eq!(["Fontos tudnivalók a fontosabb lépésekről", "Fontana", "Font: Arial", "pisati fontom", "Betűtípus"].map(oblika), [0, 0, 1, 1, 1]);
        let predan = "Sveučilište, doktorski rad. Sažetak. Doktorski rad pisan je fontom Times New Roman, prored 1,5, margine 2,5 cm. Literatura i citati navedeni su na kraju. Naslovnica doktorskog rada, ključne riječi i sadržaj. Doktorski rad. ".repeat(200);
        assert_eq!((Rjecnik::novi().za("hr").presudi(&predan, 4), Rjecnik::novi().za("hr").presudi(&predan, 10)), (Presuda::Ne, Presuda::Upute));
        let pravilnik = "Ovim Pravilnikom uređuje se završni rad: prijava teme i mentor. Pravilnik propisuje da završni rad ima sažetak i popis literature. Završni rad ocjenjuje povjerenstvo prema ovom Pravilniku, a završni rad se pohranjuje. ";
        let hr = Rjecnik::novi();
        assert_eq!((hr.za("hr").presudi(pravilnik, 10), hr.za("hr").presudi(pravilnik, 7)), (Presuda::Mozda, Presuda::Ne));
    }
}
