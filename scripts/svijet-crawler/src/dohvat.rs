//! Mreza na Spideru: njegov klijent, pamcenje imena, uvjetni dohvat i prilagodba razmaka brzini posluzitelja.
use crate::adrese::privatna;
use crate::robots::AGENT;
use futures::StreamExt;
use spider::client::dns::{Addrs, Name, Resolve, Resolving};
use spider::client::{redirect, Client};
use spider::utils::auto_throttle::{AutoThrottle, AutoThrottleConfig};
use spider::utils::dns_cache::DnsCache;
use spider::utils::etag_cache::ETagCache;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering::Relaxed};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;

struct Imena(Arc<DnsCache>);
impl Resolve for Imena {
    fn resolve(&self, ime: Name) -> Resolving {
        let c = self.0.clone();
        Box::pin(async move {
            let ip = c.resolve(ime.as_str()).await.unwrap_or_default();
            let javne: Vec<SocketAddr> = ip.into_iter().filter(|a| !privatna(*a)).map(|a| SocketAddr::new(a, 0)).collect();
            if javne.is_empty() { return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "nema javne adrese").into()) }
            Ok(Box::new(javne.into_iter()) as Addrs)
        })
    }
}

#[derive(Default)]
pub struct Brojila { pub zahtjeva: AtomicU64, pub bajtova: AtomicU64, pub nepromijenjeno: AtomicU64, pub gresaka: AtomicU64, pub u_letu: AtomicUsize, pub najvise: AtomicUsize }

pub struct Mreza { klijent: Client, mjesta: Semaphore, pub razmak: AutoThrottle, pub broj: Brojila }

#[derive(Debug)]
pub enum Odgovor {
    Tijelo { vrsta: String, bajtovi: Vec<u8>, etag: Option<String>, izmjena: Option<String> },
    Isto,
    Preusmjeren(String),
    /// Kod i trazena pauza; 0 je mrezni kvar.
    Kvar(u16, Option<Duration>, String),
}

impl Mreza {
    pub fn nova(istodobno: usize, najmanji_razmak: Duration, rok: Duration, proba: bool) -> Self {
        let mut g = Client::builder().user_agent(format!("{AGENT}/0.1 (academic guidelines index; respects robots.txt)"))
            .redirect(redirect::Policy::none()).timeout(rok).connect_timeout(Duration::from_secs(20)).read_timeout(Duration::from_secs(20))
            .pool_max_idle_per_host(1).pool_idle_timeout(Duration::from_secs(20)).gzip(true).brotli(true).deflate(true);
        g = if proba { g.no_proxy() } else { g.dns_resolver(Arc::new(Imena(Arc::new(DnsCache::new(Duration::from_secs(1800)))))) };
        if let Some(put) = std::env::var_os("SSL_CERT_FILE") {
            for c in std::fs::read(put).ok().and_then(|b| spider::reqwest::Certificate::from_pem_bundle(&b).ok()).unwrap_or_default() { g = g.add_root_certificate(c) }
        }
        let razmak = AutoThrottle::new(AutoThrottleConfig { target_concurrency: 1.0, min_delay_ms: najmanji_razmak.as_millis() as u64, max_delay_ms: 10_000, alpha: 0.3, enabled: true });
        Mreza { klijent: g.build().expect("klijent"), mjesta: Semaphore::new(istodobno), razmak, broj: Brojila::default() }
    }

    /// Mjesto se drzi samo dok zahtjev traje, nikad za vrijeme pristojnog cekanja.
    pub async fn dohvati(&self, url: &str, host: &str, jezik: &str, znano: &ETagCache, granica: usize) -> Odgovor {
        let _mjesto = self.mjesta.acquire().await.expect("semafor");
        self.broj.zahtjeva.fetch_add(1, Relaxed);
        self.broj.najvise.fetch_max(self.broj.u_letu.fetch_add(1, Relaxed) + 1, Relaxed);
        let t = Instant::now();
        let mut z = self.klijent.get(url).header("accept-language", if jezik.is_empty() { "*".into() } else { format!("{jezik},en;q=0.5,*;q=0.3") });
        for (k, v) in znano.conditional_headers(url) { z = z.header(k, v.as_str()) }
        let o = match z.send().await { Ok(r) => { self.razmak.record_latency(host, t.elapsed()); self.tijelo(r, granica).await } Err(e) => Odgovor::Kvar(0, None, razlog(&e)) };
        self.broj.u_letu.fetch_sub(1, Relaxed);
        match &o { Odgovor::Isto => { self.broj.nepromijenjeno.fetch_add(1, Relaxed); } Odgovor::Kvar(..) => { self.broj.gresaka.fetch_add(1, Relaxed); } _ => {} }
        o
    }

    async fn tijelo(&self, r: spider::client::Response, granica: usize) -> Odgovor {
        let kod = r.status().as_u16();
        let z = |ime: &str| r.headers().get(ime).and_then(|v| v.to_str().ok()).map(str::to_string);
        if kod == 304 { return Odgovor::Isto }
        if matches!(kod, 301 | 302 | 303 | 307 | 308) { return z("location").map_or(Odgovor::Kvar(kod, None, "bez odredista".into()), Odgovor::Preusmjeren) }
        if !(200..300).contains(&kod) {
            let zid = z("cf-mitigated").is_some();
            return Odgovor::Kvar(kod, z("retry-after").and_then(|s| s.trim().parse().ok()).map(Duration::from_secs), if zid { crate::raspored::ZASTITA.into() } else { format!("HTTP {kod}") });
        }
        let (vrsta, etag, izmjena) = (z("content-type").unwrap_or_default().to_ascii_lowercase(), z("etag"), z("last-modified"));
        if ["image/", "video/", "audio/", "font/"].iter().any(|v| vrsta.starts_with(v)) || r.content_length().is_some_and(|n| n > granica as u64) { return Odgovor::Kvar(kod, None, "prevelik ili krive vrste".into()) }
        let (mut b, mut tok) = (Vec::new(), r.bytes_stream());
        while let Some(k) = tok.next().await {
            let k = match k { Ok(k) => k, Err(e) => return Odgovor::Kvar(0, None, razlog(&e)) };
            self.broj.bajtova.fetch_add(k.len() as u64, Relaxed);
            if b.len() + k.len() > granica { return Odgovor::Kvar(kod, None, "prevelik ili krive vrste".into()) }
            b.extend_from_slice(&k);
        }
        Odgovor::Tijelo { vrsta, bajtovi: b, etag, izmjena }
    }
}

fn razlog(e: &spider::client::Error) -> String {
    if e.is_timeout() { return "isteklo vrijeme".into() }
    let mut s: &dyn std::error::Error = e;
    while let Some(i) = s.source() { s = i }
    let t = s.to_string();
    if t.contains("certificate") { "certifikat".into() } else if t.contains("no record") || t.contains("nema javne") || t.contains("dns") { "ime ne postoji".into() } else { t.chars().take(80).collect() }
}
