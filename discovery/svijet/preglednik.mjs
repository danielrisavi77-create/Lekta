/**
 * Poveznice sa stranice koju slaze tek JavaScript. Skupo je, pa se zove samo kad obican dohvat ne nadje nijednu
 * poveznicu, i samo za adresu koju je dohvatitelj vec smio otvoriti (robots.txt). Slike i fontovi se ne ucitavaju.
 */
import { existsSync } from 'node:fs';

const UGRADEN = '/opt/pw-browsers/chromium';

export function createPreglednik({ timeoutMs = 25_000, istodobno = 2 } = {}) {
  let pokrenut = null; let radi = 0; const cekaju = [];
  const mjesto = async () => { if (radi >= istodobno) await new Promise((r) => { cekaju.push(r); }); radi += 1; };
  const oslobodi = () => { radi -= 1; cekaju.shift()?.(); };
  const start = async () => {
    const { chromium } = await import('@playwright/test');
    return chromium.launch({ ...(existsSync(UGRADEN) && { executablePath: UGRADEN }), ...(process.env.HTTPS_PROXY && { proxy: { server: process.env.HTTPS_PROXY } }) });
  };
  return {
    /** { title, links, text } ili null kad se stranica ni tako ne slozi. */
    async read(url) {
      await mjesto();
      let kontekst = null;
      try {
        pokrenut ??= start();
        kontekst = await (await pokrenut).newContext({ serviceWorkers: 'block' });
        const stranica = await kontekst.newPage();
        await stranica.route('**/*', (r) => (['image', 'font', 'media'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
        await stranica.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
        await stranica.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        const citaj = (okvir) => okvir.evaluate(() => ({
          title: document.title, text: document.body?.innerText?.slice(0, 400_000) ?? '',
          links: [...document.querySelectorAll('a[href]')].slice(0, 3000).map((a) => ({ href: a.href, text: (a.innerText || a.title || '').replace(/\s+/g, ' ').trim().slice(0, 300) })),
        })).catch(() => null);
        const dijelovi = (await Promise.all(stranica.frames().map(citaj))).filter(Boolean);
        const links = dijelovi.flatMap((d) => d.links);
        return links.length ? { title: dijelovi[0].title, links, text: dijelovi.map((d) => d.text).join('\n') } : null;
      } catch { return null; } finally { await kontekst?.close().catch(() => {}); oslobodi(); }
    },
    close: async () => { await (await pokrenut?.catch(() => null))?.close(); },
  };
}
