//! svijet --sjeme sjeme.jsonl --izlaz mapa [--stanje prethodni-izlaz] [--istodobno 1000] [--zahtjeva 60] [--ukupno 1500] [--rok 240] [--polazak 25] [--preglednik preglednik.mjs] [--odmah]
use futures::StreamExt;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::path::Path;
use std::sync::{atomic::Ordering::Relaxed, Arc};
use std::time::{Duration, Instant};
use svijet::{dohvat::Mreza, jedinice::{jedinica, preuzmi, udruzi, vlasnici}, nalazi::{razlicitih, sredi, Nalaz}, obilazak::*, preglednik::Preglednik, raspored::{prolazno, Odmor}, rjecnik::{Presuda, Rjecnik}};

fn citaj<T: serde::de::DeserializeOwned>(p: &Path) -> Vec<T> {
    std::fs::File::open(p).map(|f| BufReader::new(f).lines().map_while(Result::ok).filter_map(|l| serde_json::from_str(&l).ok()).collect()).unwrap_or_default()
}

/// Mreza jednog sveucilista zna nakratko zakazati, pa web bez odgovora dobiva jos jedan obilazak pet minuta poslije.
async fn obidi_dvaput(u: Ustanova, staro: Vec<Zapis>, o: Arc<Okolina>) -> Ishod {
    let mut r = obidi(u.clone(), staro, o.clone()).await;
    // Kasni kvar se ne ponavlja: drugi obilazak ne bi stao u krug.
    if !prolazno(&r) || r.sekundi > 200.0 { return r }
    tokio::time::sleep(Duration::from_secs(300)).await;
    let zapisi = std::mem::take(&mut r.zapisi);
    obidi(u, zapisi, o).await
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let opcija = |ime: &str| a.iter().position(|x| x == ime).and_then(|i| a.get(i + 1)).cloned();
    let broj = |ime: &str, zadano: usize| opcija(ime).and_then(|x| x.parse().ok()).unwrap_or(zadano);
    let izlaz = opcija("--izlaz").expect("--izlaz");
    let izlaz = Path::new(&izlaz);
    std::fs::create_dir_all(izlaz)?;
    // Dva obilaska na istom racunalu otimaju si procesor, pa webovi istjecu bez svoje krivnje. Drugi ceka dok prvi ne zavrsi.
    let brava = std::fs::File::create(std::env::temp_dir().join("svijet-crawler.brava"))?;
    if brava.try_lock().is_err() { eprintln!("ceka drugi obilazak na ovom racunalu"); brava.lock()? }
    let mut ustanove = udruzi(citaj(Path::new(&opcija("--sjeme").expect("--sjeme"))));
    let (mut staro, mut krug) = (HashMap::<String, Vec<Zapis>>::new(), 1);
    if let Some(s) = opcija("--stanje") { 
        let mut z = citaj::<Zapis>(&Path::new(&s).join("stranice.jsonl"));
        krug = z.iter().map(|z| z.krug + 1).max().unwrap_or(1);
        let prije = std::fs::read(Path::new(&s).join("sazetak.json")).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
        if prije.is_none_or(|x| x["rjecnik"] != Rjecnik::otisak()) { z.iter_mut().for_each(|z| z.zastari(krug)) }
        staro = preuzmi(z, &ustanove);
    }
    // Webovi koji odmaraju ne dobivaju nijedan zahtjev; `--odmah` preskace odmor procitanih, ali ne i onih koji su robota odbili.
    let (sada, odmah) = (std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs()), a.iter().any(|x| x == "--odmah"));
    let odmori: Arc<HashMap<String, Odmor>> = Arc::new(opcija("--stanje").map(|s| citaj::<Odmor>(&Path::new(&s).join("odmor.jsonl"))).unwrap_or_default().into_iter().map(|o| (o.id.clone(), o)).collect());
    if let Some(s) = opcija("--stanje") {
        let mut kandidati = HashMap::<String, Vec<String>>::new();
        for k in citaj::<Kandidat>(&Path::new(&s).join("rezerva.jsonl")).into_iter().filter(|k| !k.rucno && k.ocjena >= 8) { kandidati.entry(k.ustanova).or_default().push(k.url) }
        for u in &mut ustanove { u.kandidati = std::iter::once(&u.id).chain(u.jos.iter().map(|j| &j.0)).filter_map(|id| kandidati.remove(id)).flatten().collect() }
    }
    let istodobno = broj("--istodobno", 1000);
    let postavke = Postavke { ukupno: broj("--ukupno", 1500), zahtjeva: broj("--zahtjeva", 60), po_hostu: broj("--po-hostu", 30), hostova: broj("--hostova", 8), rok: Duration::from_secs(broj("--rok", 240) as u64), strpljenje: Duration::from_secs(120), razmak: Duration::from_secs(1), proba: false, krug };
    let jezgri = std::thread::available_parallelism().map_or(4, |n| n.get());
    let preglednik = opcija("--preglednik").and_then(|p| Preglednik::pokreni("node", &[&p, "12"], 12).map_err(|e| eprintln!("bez preglednika: {e}")).ok());
    let o = Arc::new(Okolina { mreza: Mreza::nova(istodobno, Duration::from_millis(1000), Duration::from_secs(30), false), rjecnik: Rjecnik::novi(), citaca: tokio::sync::Semaphore::new(jezgri * 3), postavke, preglednik });
    let (t, n) = (Instant::now(), ustanove.iter().map(|u| 1 + u.jos.len()).sum::<usize>());
    let jos: HashMap<String, Vec<(String, String)>> = ustanove.iter().map(|u| (u.id.clone(), u.jos.clone())).collect();
    let redom: Vec<(String, Vec<String>)> = ustanove.iter().flat_map(|u| std::iter::once((u.id.clone(), u.uz.clone())).chain(u.jos.iter().map(|j| (j.0.clone(), vec![])))).collect();
    let pocetne: HashMap<String, String> = ustanove.iter().map(|u| (u.id.clone(), u.url.clone())).collect();
    let jezici: HashMap<String, String> = ustanove.iter().flat_map(|u| std::iter::once(&u.id).chain(u.jos.iter().map(|j| &j.0)).map(|id| (id.clone(), u.jezik.clone()))).collect();
    let mut stranice = BufWriter::new(std::fs::File::create(izlaz.join("stranice.jsonl"))?);
    let mut webovi = BufWriter::new(std::fs::File::create(izlaz.join("webovi.jsonl"))?);
    let mut upute = BufWriter::new(std::fs::File::create(izlaz.join("upute.jsonl"))?);
    let mut odmor = BufWriter::new(std::fs::File::create(izlaz.join("odmor.jsonl"))?);
    let (mut gotovo, mut ishodi, mut nalazi, mut krivulja) = (0, HashMap::<String, Ishod>::new(), Vec::<Nalaz>::new(), vec![]);
    // Ustanove krecu postupno: nalet od tisucu novih veza u istoj sekundi zagusi mrezu i imena prije nego obilazak pocne.
    let polazak = broj("--polazak", 25).max(1) as f64;
    let mut tok = futures::stream::iter(ustanove.into_iter().enumerate().map(|(i, u)| { let s = staro.remove(&u.id).unwrap_or_default(); let (o, odmor) = (o.clone(), odmori.get(&u.id).filter(|x| x.traje(sada, odmah)).cloned()); async move { if let Some(x) = odmor { return Ok(x.ishod(&u.drzava, s)) } tokio::time::sleep_until((t + Duration::from_secs_f64(i as f64 / polazak)).into()).await; tokio::spawn(obidi_dvaput(u, s, o)).await } })).buffer_unordered(broj("--ustanova", 4000));
    let mut sat = tokio::time::interval(Duration::from_secs(10));
    loop {
        tokio::select! {
            _ = sat.tick() => { let z = o.mreza.broj.zahtjeva.load(Relaxed); krivulja.push((t.elapsed().as_secs(), z)); eprintln!("{:>4} s  {gotovo}/{n}  zahtjeva {z}  u letu {}", t.elapsed().as_secs(), o.mreza.broj.u_letu.load(Relaxed)) }
            r = tok.next() => {
                let Some(r) = r else { break };
                let Ok(mut r) = r else { eprintln!("ustanova je pala"); continue };
                let prije = odmori.get(&r.id);
                if let Some(x) = if r.odmara { prije.cloned() } else { Odmor::nakon(prije, &r, &pocetne[&r.id], sada) } { writeln!(odmor, "{}", serde_json::to_string(&x)?)? }
                gotovo += 1 + jos[&r.id].len();
                for (id, url) in &jos[&r.id] { ishodi.insert(id.clone(), jedinica(&r, id, url)); }
                let zapisi = std::mem::take(&mut r.zapisi);
                let cije = vlasnici(&zapisi, &jos[&r.id]);
                for (z, cija) in zapisi.into_iter().zip(cije) {
                    writeln!(stranice, "{}", serde_json::to_string(&z)?)?;
                    if let Some(presuda @ (Presuda::Upute | Presuda::Mozda | Presuda::Sken | Presuda::Vanjsko)) = z.presuda { nalazi.push(Nalaz { ustanova: cija.unwrap_or_else(|| r.id.clone()), drzava: r.drzava.clone(), url: z.url, naziv: z.naziv, vrsta: z.vrsta, presuda, sha: z.sha }) }
                }
                ishodi.insert(r.id.clone(), r);
            }
        }
    }
    let mut svi: Vec<Ishod> = redom.iter().filter_map(|(id, _)| ishodi.remove(id)).collect();
    let nalazi = sredi(nalazi, &mut svi, &jezici, &o.rjecnik);
    for x in &nalazi { writeln!(upute, "{}", serde_json::to_string(x)?)? }
    let uz: HashMap<&str, &[String]> = redom.iter().map(|(id, uz)| (id.as_str(), uz.as_slice())).collect();
    for r in &svi {
        writeln!(webovi, "{}", serde_json::to_string(r)?)?;
        // Jedinice istog weba citaju se jednom, ali svaka ima svoj redak stanja.
        for id in uz[r.id.as_str()] { writeln!(webovi, "{}", serde_json::to_string(&Ishod { id: id.clone(), drzava: r.drzava.clone(), stanje: r.stanje.clone(), web: r.web.clone(), isto: Some(r.id.clone()), ..Default::default() })?)? }
    }
    let sami = || svi.iter().filter(|r| r.isto.is_none());
    let (dostupno, s_uputama, spojeno) = (sami().filter(|r| r.stanje == "u redu").count(), sami().filter(|r| r.upute > 0).count(), n - sami().count() + redom.iter().map(|(_, uz)| uz.len()).sum::<usize>());
    let (nadjeno, mozda) = (razlicitih(&nalazi, Presuda::Upute), razlicitih(&nalazi, Presuda::Mozda));
    let (b, s) = (&o.mreza.broj, t.elapsed().as_secs_f64());
    let z = b.zahtjeva.load(Relaxed);
    let sazetak = serde_json::json!({ "krug": krug, "rjecnik": Rjecnik::otisak(), "ustanova": n, "spojeno": spojeno, "dostupno": dostupno, "sUputama": s_uputama, "uputa": nadjeno, "mozda": mozda, "odmara": sami().filter(|r| r.odmara).count(), "dovrseno": sami().filter(|r| r.dovrseno).count(), "sekundi": s, "zahtjeva": z, "zahtjevaUSekundi": z as f64 / s, "najviseOdjednom": b.najvise.load(Relaxed), "megabajta": b.bajtova.load(Relaxed) / 1_000_000, "iscrtano": o.preglednik.as_ref().map_or(0, |p| p.iscrtano.load(Relaxed)), "nepromijenjeno": b.nepromijenjeno.load(Relaxed), "kvarova": b.gresaka.load(Relaxed), "krivulja": krivulja });
    std::fs::write(izlaz.join("sazetak.json"), serde_json::to_string_pretty(&sazetak)?)?;
    stranice.flush()?; webovi.flush()?; upute.flush()?; odmor.flush()?;
    println!("{sazetak}");
    Ok(())
}
