//! Pravi preglednik za stranice koje slaze tek JavaScript. Radi kao zaseban proces (`preglednik.mjs`): red JSON-a po
//! stranici u oba smjera. Kad procesa nema ili padne, crawler radi dalje kao bez njega.
use serde::Deserialize;
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex as Brava};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{oneshot, Mutex, Semaphore};

#[derive(Deserialize, Debug)]
pub struct Poveznica { pub href: String, pub text: String }
#[derive(Deserialize, Debug)]
pub struct Slozena { pub url: String, pub title: String, pub text: String, pub links: Vec<Poveznica>, #[serde(default)] pub embeds: Vec<String> }
#[derive(Deserialize)]
struct Odgovor { id: u64, stranica: Option<Slozena> }
type Cekaju = Arc<Brava<Option<HashMap<u64, oneshot::Sender<Option<Slozena>>>>>>;

pub struct Preglednik { ulaz: Mutex<ChildStdin>, cekaju: Cekaju, mjesta: Semaphore, pub iscrtano: AtomicU64, _proces: Child }

impl Preglednik {
    pub fn pokreni(program: &str, argumenti: &[&str], istodobno: usize) -> std::io::Result<Self> {
        let mut proces = Command::new(program).args(argumenti).stdin(Stdio::piped()).stdout(Stdio::piped()).kill_on_drop(true).spawn()?;
        let (ulaz, izlaz) = (proces.stdin.take().expect("ulaz"), proces.stdout.take().expect("izlaz"));
        let cekaju: Cekaju = Arc::new(Brava::new(Some(HashMap::new())));
        let c = cekaju.clone();
        tokio::spawn(async move {
            let mut redovi = BufReader::new(izlaz).lines();
            while let Ok(Some(r)) = redovi.next_line().await {
                let Ok(o) = serde_json::from_str::<Odgovor>(&r) else { continue };
                if let Some(t) = c.lock().expect("brava").as_mut().and_then(|m| m.remove(&o.id)) { let _ = t.send(o.stranica); }
            }
            // Proces je zavrsio: svi koji cekaju odmah dobivaju prazno, a novi se vise ne primaju.
            c.lock().expect("brava").take();
        });
        Ok(Preglednik { ulaz: Mutex::new(ulaz), cekaju, mjesta: Semaphore::new(istodobno), iscrtano: AtomicU64::new(0), _proces: proces })
    }

    pub async fn slozi(&self, url: &str) -> Option<Slozena> {
        let _mjesto = self.mjesta.acquire().await.ok()?;
        let (id, (salje, prima)) = (self.iscrtano.fetch_add(1, Relaxed), oneshot::channel());
        self.cekaju.lock().expect("brava").as_mut()?.insert(id, salje);
        let red = format!("{}\n", serde_json::json!({ "id": id, "url": url }));
        self.ulaz.lock().await.write_all(red.as_bytes()).await.ok()?;
        let o = tokio::time::timeout(Duration::from_secs(60), prima).await;
        if o.is_err() { if let Some(m) = self.cekaju.lock().expect("brava").as_mut() { m.remove(&id); } }
        o.ok()?.ok()?
    }
}
