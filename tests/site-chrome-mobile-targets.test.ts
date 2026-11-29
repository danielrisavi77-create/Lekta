/**
 * METE ZAGLAVLJA NA MOBITELU I PECAT NA MARKETINSKOJ TRACI (revizija D-01 i D-02).
 *
 * D-01: logo, ploca profila, pecat, lampa i hamburger su na 390 px bili 24 do 36 px visoki. Pravilo
 * `.icon-btn,.lampa-btn{min-height:44px}` iz `tool-page.css` je (0,1,0) i gubilo je od
 * `.site-chrome .lampa-btn` (0,2,0), pa tekst lista "postoji pravilo od 44 px" nije dokaz. Zato ovaj
 * test ne cita tekst nego RACUNATI stil: happy-dom slaze kaskadu (specificnost, redoslijed, `@media`
 * prema sirini prozora) nad stvarnim listovima i stvarnim zaglavljem stranice.
 *
 * D-02: na mobitelu je marketinska traka skrivala jedini crveni pecat "Provjeri rad" i ostavljala
 * plocu profila. Sada je obrnuto; ulaz `/` zadrzava plocu, `/rad/` ni jedno ni drugo.
 *
 * Pikselne mjere (stvarna visina okvira, prelijevanje na 320 px) happy-dom ne racuna jer nema
 * raspored; njih mjeri snimka u Chromiumu opisana u PR-u i UX specovi u `tests/ux/`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8').split('\r\n').join('\n');

/** `@import` drawera nije potreban za traku, a happy-dom bi ga pokusao dohvatiti. */
const CHROME = read('src/shared/site-chrome.css').replace(/@import[^;]*;/g, '');
const PAGE_CHROME = read('src/shared/page-chrome.css');
const TOOL_PAGE = read('src/shared/tool-page.css');
/** Isti list bez pravila `.icon-btn,.lampa-btn{...44px}`: mete ne smiju ovisiti o njemu. */
const TOOL_PAGE_BEZ_44 = TOOL_PAGE.replace('.icon-btn,.lampa-btn{min-width:44px;min-height:44px}', '');

const STRANICE = {
  marketing: ['alati.html', 'citat.html', 'saznaj-vise/index.html', 'moji-radovi/index.html', 'landing_usporedba.html'],
  intake: ['index.html'],
  workspace: ['rad/index.html'],
} as const;

const METE = ['.site-chrome__logo', '.site-chrome__plate', '.site-chrome__stamp', '#themeBtn', '.site-chrome__burger'] as const;

function zaglavlje(html: string): string {
  const od = html.indexOf('<header class="topbar site-chrome"');
  const doIdx = html.indexOf('</header>', od);
  if (od < 0 || doIdx < 0) throw new Error('stranica ne nosi traku');
  return html.slice(od, doIdx + '</header>'.length);
}

function inlineStilovi(html: string): string[] {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
}

export interface StanjeMete { prikazan: boolean; minHeight: string; minWidth: string }

/**
 * Racunato stanje meta zaglavlja stranice `rel` na sirini `w`. Cista funkcija nad listovima koje
 * prima, pa se smije mutirati: mutacija mijenja IZVOR (list), ne predikat.
 */
export function stanjeMeta(rel: string, w: number, listovi: { chrome: string; toolPage: string }): Record<string, StanjeMete | null> {
  const html = read(rel);
  const win = new Window({ width: w, height: 844 });
  const doc = win.document;
  const stilovi = [listovi.chrome, PAGE_CHROME, listovi.toolPage, ...inlineStilovi(html)];
  doc.head.innerHTML = stilovi.map((s) => `<style>${s}</style>`).join('');
  doc.body.innerHTML = zaglavlje(html);
  // `wireSiteChrome` oznacava traku; hamburger se u baznom sloju prikazuje tek tada.
  doc.querySelector('[data-site-chrome]')?.setAttribute('data-site-menu-wired', '');
  const iscrtan = (el: Element): boolean => {
    for (let c: Element | null = el; c; c = c.parentElement) {
      if (win.getComputedStyle(c as unknown as HTMLElement).display === 'none') return false;
    }
    return true;
  };
  const out: Record<string, StanjeMete | null> = {};
  for (const sel of METE) {
    const el = doc.querySelector(sel);
    if (!el) { out[sel] = null; continue; }
    const cs = win.getComputedStyle(el as unknown as HTMLElement);
    out[sel] = { prikazan: iscrtan(el), minHeight: cs.minHeight, minWidth: cs.minWidth };
  }
  win.close();
  return out;
}

/** Popis problema za mobilnu sirinu; prazan je cisto. */
export function mobilneMeteProblemi(rel: string, varijanta: keyof typeof STRANICE, stanje: Record<string, StanjeMete | null>): string[] {
  const p: string[] = [];
  for (const [sel, s] of Object.entries(stanje)) {
    if (!s || !s.prikazan) continue;
    if (s.minHeight !== '44px') p.push(`${rel} ${sel}: min-height ${s.minHeight || 'nema'}`);
    if (s.minWidth !== '44px') p.push(`${rel} ${sel}: min-width ${s.minWidth || 'nema'}`);
  }
  const vidljiv = (sel: string): boolean => stanje[sel]?.prikazan === true;
  for (const sel of ['.site-chrome__logo', '#themeBtn', '.site-chrome__burger']) {
    if (!vidljiv(sel)) p.push(`${rel} ${sel}: nije prikazan`);
  }
  if (varijanta === 'marketing') {
    if (!vidljiv('.site-chrome__stamp')) p.push(`${rel}: pecat "Provjeri rad" skriven`);
    if (vidljiv('.site-chrome__plate')) p.push(`${rel}: ploca profila prikazana umjesto pecata`);
  }
  if (varijanta === 'intake' && !vidljiv('.site-chrome__plate')) p.push(`${rel}: ploca profila skrivena na ulazu`);
  if (varijanta === 'workspace' && vidljiv('.site-chrome__plate')) p.push(`${rel}: ploca profila prikazana na /rad/`);
  return p;
}

const SVE = (Object.entries(STRANICE) as Array<[keyof typeof STRANICE, readonly string[]]>)
  .flatMap(([varijanta, rels]) => rels.map((rel) => [rel, varijanta] as const));

describe('zaglavlje na mobitelu (390 px): mete od 44 px i pecat na marketinskoj traci', () => {
  it.each(SVE)('%s (%s)', (rel, varijanta) => {
    expect(mobilneMeteProblemi(rel, varijanta, stanjeMeta(rel, 390, { chrome: CHROME, toolPage: TOOL_PAGE }))).toEqual([]);
  });

  it.each(SVE)('%s (%s) i bez pravila od 44 px u tool-page.css', (rel, varijanta) => {
    expect(TOOL_PAGE_BEZ_44, 'podmetanje se nije primilo; provjeri tekst pravila').not.toBe(TOOL_PAGE);
    expect(mobilneMeteProblemi(rel, varijanta, stanjeMeta(rel, 390, { chrome: CHROME, toolPage: TOOL_PAGE_BEZ_44 }))).toEqual([]);
  });

  it('prag je 819 px: na 819 px vrijedi mobilno pravilo, na 820 px vise ne', () => {
    const uska = stanjeMeta('alati.html', 819, { chrome: CHROME, toolPage: TOOL_PAGE });
    const siroka = stanjeMeta('alati.html', 820, { chrome: CHROME, toolPage: TOOL_PAGE });
    expect(uska['.site-chrome__plate']?.prikazan).toBe(false);
    expect(siroka['.site-chrome__plate']?.prikazan).toBe(true);
  });
});

describe('320 px: pecat bez strelice, rijec logotipa skrivena samo vizualno', () => {
  function prizor(w: number): { strelica: string; rijec: string; rijecTekst: string } {
    const html = read('alati.html');
    const win = new Window({ width: w, height: 700 });
    const doc = win.document;
    doc.head.innerHTML = [CHROME, PAGE_CHROME, TOOL_PAGE, ...inlineStilovi(html)].map((s) => `<style>${s}</style>`).join('');
    doc.body.innerHTML = zaglavlje(html);
    const strelica = doc.querySelector('.site-chrome__stamp > [aria-hidden="true"]')!;
    const rijec = doc.querySelector('.site-chrome__logo .logo-word')!;
    const out = {
      strelica: win.getComputedStyle(strelica as unknown as HTMLElement).display,
      rijec: win.getComputedStyle(rijec as unknown as HTMLElement).clipPath,
      rijecTekst: rijec.textContent ?? '',
    };
    win.close();
    return out;
  }

  it('na 320 px strelica odlazi, a rijec "Lekta" ostaje u stablu s clip-pathom', () => {
    const s = prizor(320);
    expect(s.strelica).toBe('none');
    expect(s.rijec).toBe('inset(50%)');
    expect(s.rijecTekst).toBe('Lekta');
  });

  it('na 390 px pecat i logotip su puni', () => {
    const s = prizor(390);
    expect(s.strelica).not.toBe('none');
    expect(s.rijec).not.toBe('inset(50%)');
  });
});

describe('siroki zaslon (1366 px) ostaje kakav je bio', () => {
  it.each(STRANICE.marketing)('%s: marketinska traka nosi i plocu profila i pecat', (rel) => {
    const s = stanjeMeta(rel, 1366, { chrome: CHROME, toolPage: TOOL_PAGE });
    expect(s['.site-chrome__plate']?.prikazan).toBe(true);
    expect(s['.site-chrome__stamp']?.prikazan).toBe(true);
  });
});

describe('MUTACIJA: gard pada kad popravak nestane iz izvora', () => {
  const MOBILNE_METE = /\n {2}\.site-chrome \.site-chrome__logo,\n {2}\.site-chrome \.site-chrome__plate,\n {2}\.site-chrome \.site-chrome__stamp,\n {2}\.site-chrome \.lampa-btn,\n {2}\.site-chrome \.site-chrome__burger \{ min-width: 44px; min-height: 44px; \}/;
  const PECAT = '\n  .site-chrome[data-site-chrome="marketing"] .site-chrome__stamp { display: inline-flex; justify-content: center; padding-block: 0; }';

  it('bez pravila meta su lampa i hamburger 24 px visoki', () => {
    const mutant = CHROME.replace(MOBILNE_METE, '');
    expect(mutant, 'podmetanje se nije primilo').not.toBe(CHROME);
    const p = mobilneMeteProblemi('alati.html', 'marketing', stanjeMeta('alati.html', 390, { chrome: mutant, toolPage: TOOL_PAGE_BEZ_44 }));
    expect(p).toContain('alati.html #themeBtn: min-height 24px');
    expect(p).toContain('alati.html .site-chrome__burger: min-height 24px');
    expect(p).toContain('alati.html .site-chrome__stamp: min-height 24px');
  });

  it('bez pravila pecata marketinska traka na mobitelu skriva "Provjeri rad"', () => {
    expect(CHROME).toContain(PECAT);
    const mutant = CHROME.replace(PECAT, '');
    expect(mobilneMeteProblemi('citat.html', 'marketing', stanjeMeta('citat.html', 390, { chrome: mutant, toolPage: TOOL_PAGE })))
      .toEqual(['citat.html: pecat "Provjeri rad" skriven']);
  });
});
