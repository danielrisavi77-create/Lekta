/**
 * Poveznice sa stranice koju slaze tek JavaScript. Skupo je, pa se zove samo kad obican dohvat ne nadje poveznice, i
 * samo za adresu koju je dohvatitelj vec smio otvoriti (robots.txt). Isti ga modul daje i crawleru
 * (`scripts/svijet-crawler/preglednik.mjs`). Pregledavanje je samo citanje: bez slika, fontova i obrazaca, a provjere
 * posjetitelja ("Just a moment") se ne rjesavaju.
 */
import { existsSync } from 'node:fs';
import { isPublicHttpUrl, parseRobots } from '../../scripts/source-watch/fetcher.mjs';

const UGRADEN = process.env.PREGLEDNIK_PUT || '/opt/pw-browsers/chromium';
const bezWww = (host) => host.replace(/^www\./, '');
const NEPOTREBNO = ['image', 'font', 'media', 'websocket', 'eventsource', 'ping', 'manifest'];

/**
 * Sto stranica smije ucitati: robots.txt vrijedi i za podatke koje stranica sama trazi. Tudja skripta ili stil
 * (biblioteka s CDN-a) dio je stranice, pa se za nju robots.txt ne pita.
 */
export function createDopustenje(citajRobots) {
  const poHostu = new Map();
  return async ({ url, vrsta, metoda, stranica }) => {
    if (NEPOTREBNO.includes(vrsta) || !isPublicHttpUrl(url)) return false;
    const u = new URL(url);
    const isti = bezWww(u.host) === bezWww(new URL(stranica).host);
    // Dio webova sadrzaj trazi POST-om; to smije samo skripta stranice prema vlastitom hostu, nikad obrazac ni tudje mjerenje.
    if (metoda !== 'GET' && !(metoda === 'POST' && isti && ['xhr', 'fetch'].includes(vrsta))) return false;
    if (u.pathname.startsWith('/cdn-cgi/')) return false;
    if (['script', 'stylesheet'].includes(vrsta) && !isti) return true;
    if (!poHostu.has(u.origin)) poHostu.set(u.origin, citajRobots(`${u.origin}/robots.txt`).catch(() => ({ status: 0 })));
    const { status, text = '' } = await poHostu.get(u.origin);
    // RFC 9309: 4xx znaci bez ogranicenja, 5xx i mrezni kvar potpunu zabranu.
    if (status >= 400 && status < 500 && status !== 429) return true;
    return status >= 200 && status < 300 && parseRobots(text).allows(u.pathname + u.search);
  };
}

/** Stranica je slozena kad se broj poveznica i duljina teksta sekundu ne mijenjaju; mreza zbog mjerenja posjeta zna nikad ne stati. */
async function smiri(stranica, rokMs = 9000) {
  let prije = ''; let mirno = 0;
  for (const kraj = Date.now() + rokMs; Date.now() < kraj && mirno < 4;) {
    await new Promise((r) => { setTimeout(r, 250); });
    const [veza, znakova] = await stranica.evaluate(() => [document.querySelectorAll('a[href]').length, document.body?.innerText.length ?? 0]).catch(() => [0, 0]);
    mirno = veza >= 3 && `${veza}:${znakova}` === prije ? mirno + 1 : 0;
    prije = `${veza}:${znakova}`;
  }
}

export function createPreglednik({ timeoutMs = 25_000, istodobno = 2 } = {}) {
  let pokrenut = null; let radi = 0; const cekaju = [];
  const mjesto = async () => { if (radi >= istodobno) await new Promise((r) => { cekaju.push(r); }); radi += 1; };
  const oslobodi = () => { radi -= 1; cekaju.shift()?.(); };
  const start = async () => {
    const { chromium } = await import('@playwright/test');
    const b = await chromium.launch({ args: ['--disable-gpu', '--disable-software-rasterizer'], ...(existsSync(UGRADEN) && { executablePath: UGRADEN }), ...(process.env.HTTPS_PROXY && { proxy: { server: process.env.HTTPS_PROXY } }) });
    const proba = await b.newPage();
    const userAgent = `${await proba.evaluate(() => navigator.userAgent)} uputnik/0.1`;
    await proba.close();
    const zahtjevi = (await b.newContext({ userAgent })).request;
    const smije = createDopustenje(async (url) => { const r = await zahtjevi.get(url, { timeout: 15_000 }); return { status: r.status(), text: await r.text() }; });
    return { b, userAgent, smije };
  };
  return {
    /** { url, title, links, embeds, text } ili null kad se stranica ni tako ne slozi. */
    async read(url) {
      await mjesto();
      let kontekst = null; let sat;
      // Zauzeta skripta stranice zna zauvijek drzati evaluate i goto, pa cijelo citanje ima rok.
      const rok = new Promise((_, odbij) => { sat = setTimeout(() => odbij(new Error('rok')), timeoutMs + 20_000); });
      const citanje = async () => {
        pokrenut ??= start();
        const { b, userAgent, smije } = await pokrenut;
        kontekst = await b.newContext({ serviceWorkers: 'block', userAgent, reducedMotion: 'reduce' });
        const stranica = await kontekst.newPage();
        await stranica.route('**/*', async (r) => {
          const z = r.request();
          const da = await smije({ url: z.url(), vrsta: z.resourceType(), metoda: z.method(), stranica: url });
          await (da ? r.continue() : r.abort()).catch(() => {});
        });
        await stranica.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
        await smiri(stranica);
        const citaj = (okvir) => okvir.evaluate(() => ({
          title: document.title, text: document.body?.innerText?.slice(0, 400_000) ?? '',
          links: [...document.querySelectorAll('a[href]')].slice(0, 3000).map((a) => ({ href: a.href, text: (a.innerText || a.textContent || a.title || '').replace(/\s+/g, ' ').trim().slice(0, 300) })),
          embeds: [...document.querySelectorAll('iframe[src], embed[src], object[data]')].slice(0, 3).map((e) => new URL(e.getAttribute('src') ?? e.getAttribute('data'), document.baseURI).href),
        })).catch(() => null);
        const dijelovi = (await Promise.all(stranica.frames().map(citaj))).filter(Boolean);
        const links = dijelovi.flatMap((d) => d.links);
        return links.length ? { url: stranica.url(), title: dijelovi[0].title, links, embeds: dijelovi[0].embeds, text: dijelovi.map((d) => d.text).join('\n') } : null;
      };
      try { return await Promise.race([citanje(), rok]); } catch { return null; } finally {
        clearTimeout(sat);
        await Promise.race([kontekst?.close().catch(() => {}), new Promise((r) => { setTimeout(r, 5000); })]);
        oslobodi();
      }
    },
    close: async () => { await (await pokrenut?.catch(() => null))?.b.close(); },
  };
}
