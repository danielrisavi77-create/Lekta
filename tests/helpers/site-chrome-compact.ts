/**
 * USKA TRAKA U TRI STUPNJA: presuda nad RACUNATIM stilom (revizija D-02, Codex na PR-u 395).
 *
 * Pragovi u `src/shared/site-chrome.css` stoje iznad najuze sirine na kojoj puni oblik trake stane
 * (razmak stupaca od 16 px izmedju sadrzaja logotipa i desne skupine). Te sirine su izmjerene u
 * Chromiumu i ovdje stoje kao brojevi, jer happy-dom nema raspored; geometriju na svakoj sirini od
 * 320 do 480 px mjeri `tests/ux/site-chrome-fit.spec.ts`. Ovaj helper mjeri drugu polovicu: da
 * kaskada (specificnost, redoslijed, `@media` prema sirini prozora) stvarno PRIMIJENI uski oblik na
 * svakoj sirini ispod mjere, ukljucujuci sirinu tocno ispod nje. Prijasnji jedinstveni prag od
 * 340 px pada ovdje na 341 px.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Window } from 'happy-dom';

const ROOT = resolve(__dirname, '..', '..');
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8').split('\r\n').join('\n');

/** Najuza sirina (px) na kojoj puni oblik stane, izmjereno u Chromiumu nad alati.html i index.html. */
export const MJERE = {
  /** Marketinska traka s punim pecatom (sa strelicom). */
  pecatSaStrelicom: 372,
  /** Marketinska traka s kompaktnim pecatom i vidljivom rijeci "Lekta". */
  rijecLogotipa: 351,
  /** Ulaz `/` s punim natpisom ploce profila. */
  punaPloca: 365,
} as const;

/** Sirina na kojoj se sve mora vratiti u puni oblik (tipican mobitel). */
const SIROKA = 390;

interface Prizor { strelica: string; rijec: string; natpis: string }

function prizor(rel: string, w: number, chrome: string): Prizor {
  const html = read(rel);
  const od = html.indexOf('<header class="topbar site-chrome"');
  const doIdx = html.indexOf('</header>', od);
  if (od < 0 || doIdx < 0) throw new Error(`${rel}: stranica ne nosi traku`);
  const inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  const listovi = [chrome.replace(/@import[^;]*;/g, ''), read('src/shared/page-chrome.css'), read('src/shared/tool-page.css'), ...inline];
  const win = new Window({ width: w, height: 700 });
  const doc = win.document;
  doc.head.innerHTML = listovi.map((s) => `<style>${s}</style>`).join('');
  doc.body.innerHTML = html.slice(od, doIdx + '</header>'.length);
  const cs = (sel: string, prop: 'display' | 'clipPath' | 'maxWidth'): string => {
    const el = doc.querySelector(sel);
    return el ? win.getComputedStyle(el as unknown as HTMLElement)[prop] : 'NEMA';
  };
  const out = {
    strelica: cs('.site-chrome__stamp > [aria-hidden="true"]', 'display'),
    rijec: cs('.site-chrome__logo .logo-word', 'clipPath'),
    natpis: cs('.site-chrome__plate [data-site-chrome-profile-label]', 'maxWidth'),
  };
  win.close();
  return out;
}

/** Popis problema; prazan je cisto. `chrome` je izvor lista (mutacija mijenja njega). */
export function uskaTrakaProblemi(chrome: string): string[] {
  const p: string[] = [];
  const sirine = (mjera: number): number[] => [...new Set([320, 340, 341, 350, mjera - 1])].filter((w) => w < mjera).sort((a, b) => a - b);

  for (const w of sirine(MJERE.pecatSaStrelicom)) {
    if (prizor('alati.html', w, chrome).strelica !== 'none') p.push(`alati.html na ${w} px: pecat zadrzava strelicu, a puni pecat treba ${MJERE.pecatSaStrelicom} px`);
  }
  for (const w of sirine(MJERE.rijecLogotipa)) {
    if (prizor('alati.html', w, chrome).rijec !== 'inset(50%)') p.push(`alati.html na ${w} px: rijec "Lekta" vidljiva, a uz kompaktni pecat treba ${MJERE.rijecLogotipa} px`);
  }
  for (const w of sirine(MJERE.punaPloca)) {
    const n = prizor('index.html', w, chrome).natpis;
    if (n === 'none' || n === '' || n === 'NEMA') p.push(`index.html na ${w} px: natpis ploce nije skracen, a puni natpis treba ${MJERE.punaPloca} px`);
  }
  const alati = prizor('alati.html', SIROKA, chrome);
  if (alati.strelica === 'none') p.push(`alati.html na ${SIROKA} px: pecat je izgubio strelicu`);
  if (alati.rijec === 'inset(50%)') p.push(`alati.html na ${SIROKA} px: rijec "Lekta" skrivena`);
  const ulaz = prizor('index.html', SIROKA, chrome);
  if (ulaz.natpis !== 'none' && ulaz.natpis !== '') p.push(`index.html na ${SIROKA} px: natpis ploce skracen`);
  return p;
}
