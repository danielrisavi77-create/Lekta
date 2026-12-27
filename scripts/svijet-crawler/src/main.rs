//! svijet --sjeme sjeme.jsonl --izlaz mapa [--stanje prethodni-izlaz] [--istodobno 1000] [--zahtjeva 60] [--ukupno 1500] [--rok 240] [--polazak 25]
use futures::StreamExt;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::path::Path;
use std::sync::{atomic::Ordering::Relaxed, Arc};
use std::time::{Duration, Instant};
use svijet::{dohvat::Mreza, obilazak::*, rjecnik::{Presuda, Rjecnik}};

fn citaj<T: serde::de::DeserializeOwned>(p: &Path) -> Vec<T> {
    std::fs::File::open(p).map(|f| BufReader::new(f).lines().map_while(Result::ok).filter_map(|l| serde_json::from_str(&l).ok()).collect()).unwrap_or_default()
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let opcija = |ime: &str| a.iter().position(|x| x == ime).and_then(|i| a.get(i + 1)).cloned();
    let broj = |ime: &str, zadano: usize| opcija(ime).and_then(|x| x.parse().ok()).unwrap_or(zadano);
    let izlaz = opcija("--izlaz").expect("--izlaz");
    let izlaz = Path::new(&izlaz);
    std::fs::create_dir_all(izlaz)?;
    let ustanove: Vec<Ustanova> = citaj(Path::new(&opcija("--sjeme").expect("--sjeme")));
    let (mut staro, mut krug) = (HashMap::<String, Vec<Zapis>>::new(), 1);
    if let Some(s) = opcija("--stanje") { for z in citaj::<Zapis>(&Path::new(&s).join("stranice.jsonl")) { krug = krug.max(z.krug + 1); staro.entry(z.ustanova.clone()).or_default().push(z) } }
    let istodobno = broj("--istodobno", 1000);
    let postavke = Postavke { ukupno: broj("--ukupno", 1500), zahtjeva: broj("--zahtjeva", 60), po_hostu: broj("--po-hostu", 30), hostova: broj("--hostova", 8), rok: Duration::from_secs(broj("--rok", 240) as u64), razmak: Duration::from_secs(1), proba: false, krug };
    let jezgri = std::thread::available_parallelism().map_or(4, |n| n.get());
    let o = Arc::new(Okolina { mreza: Mreza::nova(istodobno, Duration::from_millis(1000), Duration::from_secs(30), false), rjecnik: Rjecnik::novi(), citaca: tokio::sync::Semaphore::new(jezgri * 3), postavke });
    let (t, n) = (Instant::now(), ustanove.len());
    let mut stranice = BufWriter::new(std::fs::File::create(izlaz.join("stranice.jsonl"))?);
    let mut webovi = BufWriter::new(std::fs::File::create(izlaz.join("webovi.jsonl"))?);
    let mut upute = BufWriter::new(std::fs::File::create(izlaz.join("upute.jsonl"))?);
    let (mut gotovo, mut dostupno, mut s_uputama, mut nadjeno, mut mozda, mut krivulja) = (0, 0, 0, 0, 0, vec![]);
    // Ustanove krecu postupno: nalet od tisucu novih veza u istoj sekundi zagusi mrezu i imena prije nego obilazak pocne.
    let polazak = broj("--polazak", 25).max(1) as f64;
    let mut tok = futures::stream::iter(ustanove.into_iter().enumerate().map(|(i, u)| { let s = staro.remove(&u.id).unwrap_or_default(); let o = o.clone(); async move { tokio::time::sleep_until((t + Duration::from_secs_f64(i as f64 / polazak)).into()).await; tokio::spawn(obidi(u, s, o)).await } })).buffer_unordered(broj("--ustanova", 4000));
    let mut sat = tokio::time::interval(Duration::from_secs(10));
    loop {
        tokio::select! {
            _ = sat.tick() => { let z = o.mreza.broj.zahtjeva.load(Relaxed); krivulja.push((t.elapsed().as_secs(), z)); eprintln!("{:>4} s  {gotovo}/{n}  zahtjeva {z}  u letu {}", t.elapsed().as_secs(), o.mreza.broj.u_letu.load(Relaxed)) }
            r = tok.next() => {
                let Some(r) = r else { break };
                gotovo += 1;
                let Ok(r) = r else { eprintln!("ustanova je pala"); continue };
                dostupno += (r.stanje == "u redu") as usize; s_uputama += (r.upute > 0) as usize; nadjeno += r.upute; mozda += r.mozda;
                writeln!(webovi, "{}", serde_json::to_string(&r)?)?;
                for z in &r.zapisi {
                    writeln!(stranice, "{}", serde_json::to_string(z)?)?;
                    if matches!(z.presuda, Some(Presuda::Upute | Presuda::Mozda | Presuda::Sken | Presuda::Vanjsko)) { writeln!(upute, "{}", serde_json::json!({ "ustanova": r.id, "drzava": r.drzava, "url": z.url, "naziv": z.naziv, "vrsta": z.vrsta, "presuda": z.presuda, "sha": z.sha }))? }
                }
            }
        }
    }
    let (b, s) = (&o.mreza.broj, t.elapsed().as_secs_f64());
    let z = b.zahtjeva.load(Relaxed);
    let sazetak = serde_json::json!({ "krug": krug, "ustanova": n, "dostupno": dostupno, "sUputama": s_uputama, "uputa": nadjeno, "mozda": mozda, "sekundi": s, "zahtjeva": z, "zahtjevaUSekundi": z as f64 / s, "najviseOdjednom": b.najvise.load(Relaxed), "megabajta": b.bajtova.load(Relaxed) / 1_000_000, "nepromijenjeno": b.nepromijenjeno.load(Relaxed), "kvarova": b.gresaka.load(Relaxed), "krivulja": krivulja });
    std::fs::write(izlaz.join("sazetak.json"), serde_json::to_string_pretty(&sazetak)?)?;
    stranice.flush()?; webovi.flush()?; upute.flush()?;
    println!("{sazetak}");
    Ok(())
}
