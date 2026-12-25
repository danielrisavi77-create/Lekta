import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

/**
 * UX val 1 (revizija 2026-11): IZVRSENO ponasanje stila na /saznaj-vise/, /moji-radovi/ i /rad/.
 *
 * Prva inacica gardova citala je izvorni CSS (regex i toContain), pa je ostajala zelena i kad je cijeli
 * mobilni blok zakomentiran: tekst pravila i dalje postoji, preglednik ga vise ne primjenjuje (Codex P1 na #396).
 * Ovdje se stvarna stranica (HTML bez skripti) slaze s CSS-om u Chromiumu, pa se mjeri IZRACUNATI stil i
 * geometrija pri tocnoj sirini. Granice se mjere s obje strane: 600 px (mobilni blok) i 720 px (privola).
 *
 * `cssDir` omogucuje mutaciji da isporuci kopiju CSS-a iz privremenog direktorija; zadano je repozitorij.
 */
const ROOT = resolve(__dirname, '..', '..');
const read = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

const STYLES = ['design-system.css', 'page-chrome.css', 'page-app.css'];

/** Sto se mjeri: sva podudaranja `sel` na stranici `page` pri sirini `w`. */
interface Scenario {
  page: string;
  w: number;
  sel: string;
  /** Izracunati stil ili geometrija; uvjet vrijedi za SVAKI pogodeni element. */
  prop: 'height' | 'flexDirection' | 'top' | 'fontSize' | 'opacity' | 'maxWidth' | 'backgroundColor' | 'borderTopColor' | 'colorNotRed';
  /** Tocna vrijednost (string) ili donja granica (number) za brojcana svojstva. */
  want: string | { min: number } | { not: string };
  /** Element koji stranica gradi skriptom: ubacuje se prije mjerenja. */
  inject?: string;
}

const MOBILE_TARGETS = ['.ks-priv-btn', '.ks-step', '.ks-di', '.ks-ink-btn', '#faq .faq summary'];

/**
 * Kratko pitanje koje se ne prelama ni u jednom pismu. Harness ne ucitava webfontove, pa o zamjenskom
 * pismu OS-a ovisi prelama li se pravo pitanje: prelomljeno je vise od 44 px i bez mobilnog pravila, a
 * mutacija tada na tom stroju ne grize (izmjereno na CI-ju 2026-12-24). Ovaj redak grize uvijek.
 */
const KRATKO_PITANJE = '<section id="faq"><div class="faq"><details><summary>Kako?</summary></details></div></section>';

export const SCENARIOS: Scenario[] = [
  // B-08: mete >= 44 px na mobitelu, a granica je tocno 600 (601 vise nije mobilni blok).
  ...MOBILE_TARGETS.map((sel): Scenario => ({ page: 'saznaj-vise/index.html', w: 390, sel, prop: 'height', want: { min: 44 },
    inject: sel === '#faq .faq summary' ? KRATKO_PITANJE : undefined })),
  { page: 'saznaj-vise/index.html', w: 390, sel: '.ks-alati', prop: 'flexDirection', want: 'column' },
  { page: 'saznaj-vise/index.html', w: 601, sel: '.ks-alati', prop: 'flexDirection', want: { not: 'column' } },
  // B-07: pecat granice sjeda ispod redaka oznaka samo na mobitelu.
  { page: 'saznaj-vise/index.html', w: 390, sel: '.ks-priv-glabel', prop: 'top', want: '96px' },
  { page: 'saznaj-vise/index.html', w: 601, sel: '.ks-priv-glabel', prop: 'top', want: { not: '96px' } },
  // B-06: kontrast mjernih oznaka (velicina, bez opacity, ne gola crvena).
  { page: 'saznaj-vise/index.html', w: 1280, sel: '.ks-video-dots span', prop: 'fontSize', want: { min: 11 } },
  { page: 'saznaj-vise/index.html', w: 1280, sel: '.ks-koment-code', prop: 'fontSize', want: { min: 11 } },
  { page: 'saznaj-vise/index.html', w: 1280, sel: '.ks-koment-code', prop: 'colorNotRed', want: 'ok' },
  { page: 'saznaj-vise/index.html', w: 1280, sel: '.site-stats-note', prop: 'opacity', want: '1',
    inject: '<div class="site-stats"><span class="site-stats-note">napomena</span></div>' },
  // A-17: zaglavlje /moji-radovi/ okomito, opis najvise 60ch i najmanje 17 px.
  { page: 'moji-radovi/index.html', w: 1280, sel: '#moji-radovi .ks-sec-head', prop: 'flexDirection', want: 'column' },
  { page: 'moji-radovi/index.html', w: 1280, sel: '#moji-radovi .ks-sec-sub', prop: 'fontSize', want: { min: 17 } },
  { page: 'moji-radovi/index.html', w: 1280, sel: '#moji-radovi .ks-sec-sub', prop: 'maxWidth', want: { min: 1 } },
  // A-12: oba gumba privole jednake tezine (bez punila), a na mobitelu meta >= 44 px (granica 720).
  { page: 'rad/index.html', w: 1280, sel: '.consent-banner .consent-actions .btn', prop: 'backgroundColor', want: 'rgba(0, 0, 0, 0)' },
  { page: 'rad/index.html', w: 1280, sel: '.consent-banner .consent-actions .btn', prop: 'borderTopColor', want: 'rgb(38, 34, 27)' },
  { page: 'rad/index.html', w: 720, sel: '.consent-banner .consent-actions .btn', prop: 'height', want: { min: 44 } },
];

type Raw = { n: number; vals: string[]; red: string };

/** Slaze stranicu: HTML bez skripti i linkova, ubaceni stil, bez klase `hidden` na privoli. */
function compose(html: string, css: string, inject?: string): string {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<link[^>]*rel="stylesheet"[^>]*>/g, '')
    .replace(/(class="consent-banner) hidden"/, '$1"')
    .replace('</body>', () => (inject ?? '') + '</body>');
  return body.replace('</head>', () => '<style>' + css + '</style></head>');
}

/** Popis problema nad tablicom scenarija; prazan je cisto. */
export async function measureSaznajMobile(cssDir = resolve(ROOT, 'src', 'shared')): Promise<string[]> {
  const css = STYLES.map((f) => read(resolve(cssDir, f))).join('\n');
  const browser = await chromium.launch();
  const problems: string[] = [];
  try {
    for (const sc of SCENARIOS) {
      const page = await browser.newPage({ viewport: { width: sc.w, height: 900 } });
      try {
        await page.setContent(compose(read(resolve(ROOT, sc.page)), css, sc.inject), { waitUntil: 'load' });
        const raw: Raw = await page.evaluate(({ sel, prop }) => {
          const els = Array.from(document.querySelectorAll<HTMLElement>(sel))
            // Geometriju mjeri samo ono sto je prikazano (sklopljen element ima visinu 0 i na bazi).
            .filter((el) => prop !== 'height' || el.getBoundingClientRect().width > 0);
          const root = getComputedStyle(document.documentElement).getPropertyValue('--red').trim();
          const probe = document.createElement('i');
          probe.style.color = root;
          document.body.append(probe);
          const red = getComputedStyle(probe).color;
          probe.remove();
          const vals = els.map((el) => {
            const cs = getComputedStyle(el);
            if (prop === 'height') return String(el.getBoundingClientRect().height);
            if (prop === 'maxWidth') return String(parseFloat(cs.maxWidth) || 0);
            if (prop === 'fontSize') return String(parseFloat(cs.fontSize));
            if (prop === 'colorNotRed') return cs.color === red ? 'red' : 'ok';
            return String((cs as unknown as Record<string, string>)[prop]);
          });
          return { n: els.length, vals, red };
        }, { sel: sc.sel, prop: sc.prop });
        const id = sc.page.split('/')[0] + '@' + sc.w + ' ' + sc.sel + ' ' + sc.prop;
        if (raw.n === 0) { problems.push(id + ': nema elementa'); continue; }
        for (const v of raw.vals) {
          const w = sc.want;
          const ok = typeof w === 'string' ? v === w : 'min' in w ? Number(v) >= w.min : v !== w.not;
          // Visina ovisi o metrici fonta (OS), pa se prijavljuje presuda, ne izmjereni broj.
          if (!ok) { problems.push(id + ': ' + (sc.prop === 'height' ? 'ispod ' + (w as { min: number }).min + ' px' : v)); break; }
        }
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
  return problems;
}
