// scripts/lib/site-chrome-shell.mjs
//
// Zajednicko zaglavlje, podnozje i asseti sitea za STATICKE stranice koje pece skripta poslije
// `vite builda` (npr. generate-faculty-pages.mjs). Traka je sustav, ne po stranici (vidi
// `src/shared/site-chrome.ts` i `site-chrome.css`): umjesto da se markup i hashirani bundle
// kopiraju rucno, uzimaju se IZ VEC IZGRADJENOG `dist/alati.html`, koji nosi istu traku i isto
// puno podnozje kao ostatak sitea. Tako izgled i ponasanje (kvacica, lampa, mobilni izbornik)
// ostaju jedan izvor, a hashevi bundlea se uvijek podudaraju s trenutnim buildom.
//
// Nema novog frameworka: samo izrezivanje cetiri bloka iz postojece stranice. Ako ijedan blok
// nedostaje, funkcija baca (generator pada na buildu, ne objavljuje stranicu bez trake).

import fs from 'node:fs';
import path from 'node:path';

export const CHROME_SOURCE_PAGE = 'alati.html';

function mustMatch(html, re, label) {
  const m = html.match(re);
  if (!m) throw new Error(`site-chrome-shell: u ${CHROME_SOURCE_PAGE} nema bloka "${label}"`);
  return m;
}

/**
 * Iz HTML-a izgradjene stranice s trakom vraca { headAssets, header, footer, bootScripts }.
 * `active` je odrediste koje traka oznacava (data-site-chrome-active), npr. 'faculties'.
 */
export function extractSiteChromeShell(html, active) {
  const head = mustMatch(html, /<head>([\s\S]*?)<\/head>/, 'head')[1];
  const fonts = head.match(/<link rel="preload" as="font"[^>]*>/g) ?? [];
  const styles = head.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
  const preloads = head.match(/<link rel="modulepreload"[^>]*>/g) ?? [];
  const scripts = head.match(/<script type="module"[^>]*src="[^"]+"[^>]*><\/script>/g) ?? [];
  if (styles.length === 0 || scripts.length === 0) {
    throw new Error(`site-chrome-shell: ${CHROME_SOURCE_PAGE} nema hashiranih stilova ili skripti bundlea`);
  }
  let header = mustMatch(html, /<header class="topbar site-chrome"[\s\S]*?<\/header>/, 'header')[0];
  const footer = mustMatch(html, /<footer class="site-footer[\s\S]*?<\/footer>/, 'footer')[0];
  header = header.replace(/data-site-chrome-active="[^"]*"/, `data-site-chrome-active="${active}"`);
  return {
    headAssets: [...fonts, ...preloads, ...styles].join('\n'),
    bootScripts: scripts.join('\n'),
    header,
    footer,
  };
}

export function loadSiteChromeShell(distDir, active) {
  const file = path.join(distDir, CHROME_SOURCE_PAGE);
  if (!fs.existsSync(file)) {
    throw new Error(`site-chrome-shell: ${file} ne postoji; pokreni poslije \`vite build\``);
  }
  return extractSiteChromeShell(fs.readFileSync(file, 'utf8'), active);
}
