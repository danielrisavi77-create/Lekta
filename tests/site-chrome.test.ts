/**
 * TRAKA I PODNOZJE KAO SUSTAV (ALIGNMENT Z15, prvi krug).
 *
 * ZASTO BAS OVAJ GARD. Markup trake je STATICAN i stoji u svakoj stranici (obrazlozenje je u
 * zaglavlju `src/shared/site-chrome.ts`: produkcijski gardovi ga citaju iz HTML-a, a navigacija
 * mora raditi bez JavaScripta). Staticki markup po stranicama se, medjutim, moze RAZICI, i tada
 * "jedan izvor" postaje obecanje bez mjere. Ovaj list zato mjeri dvoje:
 *
 *   1. SVE stranice nose ISTU traku (cetiri odredista, isti identiteti, isti natpisi, isti
 *      poredak, jedna kvacica, jedna lampa, jedan mobilni list) i ISTO pravno podnozje.
 *   2. Ponasanje iz `site-chrome.ts` radi NAD TIM STVARNIM markupom, ne nad izmisljenim: svaki
 *      DOM test uzima zaglavlje i podnozje iz prave datoteke.
 *
 * Svaka tvrdnja ima mutaciju, i svaka mutacija ima baseline nad neizmijenjenim markupom: gard koji
 * vristi na sve jednako je bezvrijedan kao gard koji ne vidi nista.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import {
  SITE_CHROME_DESTINATIONS,
  SITE_CHROME_SCROLL_EXIT,
  SITE_CHROME_SCROLL_THRESHOLD,
  siteChromeScrolled,
  applySiteChromeStage,
  disposeSiteChrome,
  isSiteChromeStage,
  lampOverlayTheme,
  markActiveDestination,
  dropUnsourcedNotes,
  mountSiteChrome,
  placeSiteChromeMarker,
  siteChromeLowestPrice,
  siteChromeSteps,
  siteChromeToolCount,
  siteChromePlateLabel,
  setSiteChromeScore,
  setSiteChromePlate,
  setSiteChromeStage,
  SITE_CHROME_PLATE_EMPTY,
} from '../src/shared/site-chrome';
import { unitKratica } from '../src/coverage/site-stats';
import { BETA_FOOTER_NOTE } from '../src/legal/legal-content';
import {
  DESK_NO_WORK,
  INK_CLASS,
  SITE_STATS_DESK,
  deskLastWork,
  deskLabel,
  deskRules,
  deskRulesVersion,
  deskSources,
  fillDeskState,
  lampLine,
  mountFullFooter,
  wireInkSignature,
} from '../src/shared/site-footer-full';
import {
  backdropFilterProblems,
  deskStateSourceProblems,
  footerCopyFromTemplate,
  footerLinkProblems,
  fullFooterBlock,
  fullFooterProblems,
  inkObserverProblems,
  inkSignatureCssProblems,
  markerMotionProblems,
  markerTravelProblems,
  scrolledBarProblems,
  shortStepperProblems,
} from './helpers/site-footer-guards';
import { releasedPublicRouteGroups } from '../src/routes/shared/public-route-directory';
import { DEFAULT_PRODUCTION_CONFIG } from '../src/config/production-config';
import { WORK_TYPE_ORDER, WORK_TYPE_TIERS, formatEurAmount } from '../src/report/pricing';
import { legalDocuments } from '../src/legal/legal-content';

const ROOT = resolve(__dirname, '..');
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8');

/** Stil bez komentara: gard nad CSS-om ne smije naci tvrdnju u tekstu koji preglednik ne cita. */
const bezKomentara = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * SVE stranice koje po nalogu Z15 nose traku. Popis je IMENOVAN, ne prebrojan: nova stranica koja
 * traku zaboravi montirati mora se vidjeti kao izostanak imena, ne kao promjena broja.
 */
const STRANICE = [
  'index.html',
  'rad/index.html',
  'alati.html',
  'citat.html',
  'izjava.html',
  'kartice.html',
  'literatura.html',
  'naslovnica.html',
  'citati-i-literatura.html',
  'landing_usporedba.html',
  'landing_benchmark.html',
  'saznaj-vise/index.html',
  'moji-radovi/index.html',
] as const;

/**
 * STRANICE S PUNIM PODNOZJEM (Z15 drugi krug): "saznaj vise, cjenik, pribor, po fakultetu".
 * Cjenik je odjeljak `/saznaj-vise/#cjenik`, ne vlastita stranica; `/fakulteti/` pece
 * `scripts/generate-faculty-pages.mjs` iz izgradjenog `dist/alati.html` (F9 ukinut 2026-11-29),
 * pa ga mjeri `tests/generate-faculty-pages.test.ts`, ne ova datoteka. Sve
 * ostale stranice s trakom (ulaz, `/rad/`, pojedinacni alati, usporedba, benchmark, moji radovi)
 * ostaju s pravnim minimumom.
 */
const PUNO_PODNOZJE = ['saznaj-vise/index.html', 'alati.html'] as const;
const S_PRAVNIM_MINIMUMOM = STRANICE.filter((rel) => !(PUNO_PODNOZJE as readonly string[]).includes(rel));

/** Zaglavlje kao tekst; usporedbe su neosjetljive na CR (CLAUDE.md, tekstualne usporedbe). */
function zaglavlje(html: string): string {
  const od = html.indexOf('<header class="topbar site-chrome"');
  const doIdx = html.indexOf('</header>', od);
  expect(od, 'stranica ne nosi traku Z15').toBeGreaterThan(-1);
  expect(doIdx, 'zaglavlje trake nije zatvoreno').toBeGreaterThan(od);
  return html.slice(od, doIdx + '</header>'.length).split('\r\n').join('\n');
}

function podnozje(html: string): string {
  const od = html.indexOf('<footer class="site-footer" data-site-footer="legal">');
  const doIdx = html.indexOf('</footer>', od);
  expect(od, 'stranica ne nosi pravni minimum podnozja').toBeGreaterThan(-1);
  return html.slice(od, doIdx + '</footer>'.length).split('\r\n').join('\n');
}

/** Cista funkcija nad tekstom, pa se smije mutirati: odredista iz `[data-site-chrome-dests]`. */
export function odredistaIzTrake(header: string): Array<{ id: string; href: string; label: string }> {
  const od = header.indexOf('data-site-chrome-dests');
  const doIdx = header.indexOf('</nav>', od);
  if (od < 0 || doIdx < 0) return [];
  const blok = header.slice(od, doIdx);
  return [...blok.matchAll(/<a class="site-chrome__dest" data-site-chrome-dest="([^"]+)" href="([^"]+)">([^<]+)<\/a>/g)]
    .map((m) => ({ id: m[1], href: m[2], label: m[3] }));
}

/**
 * Pravilo za natpis koraka iz MOBILNOG bloka (`@media (max-width: 819px)`), ne iz cijelog lista.
 * Cista funkcija nad tekstom, pa se smije mutirati; prazan rezultat znaci da pravila ondje nema.
 */
export function mobilnoPraviloNatpisa(css: string): string {
  const bezK = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const mobilni = bezK.match(/@media \(max-width: 819px\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  return mobilni.match(/\.site-chrome__step-label \{[^}]*\}/)?.[0] ?? '';
}

/**
 * Tijela svih inline `<style>` blokova stranice, BEZ komentara. Cista funkcija nad tekstom, pa se
 * smije mutirati; prazan niz znaci da stranica inline stila nema (i gard nad njom bi bio prazan).
 */
export function inlineStilovi(html: string): string[] {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
    .map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, ' '));
}

/** Odrediste poveznice "Sve pravno" iz podnozja; cista funkcija nad tekstom, pa se smije mutirati. */
export function svePravnoOdrediste(foot: string): string | null {
  return foot.match(/<a class="site-footer__sve" href="([^"]+)">/)?.[1] ?? null;
}

/** Kanonska poveznica stvarne stranice, iz `<link rel="canonical">` u njenom `<head>`. */
function kanonskaOd(rel: string): string {
  const html = read(rel);
  const m = html.match(/<link rel="canonical" href="([^"]+)">/);
  if (!m) throw new Error(`${rel}: nema <link rel="canonical">`);
  return m[1]!;
}

/**
 * `canonicalHref` je izostavljiv jer vecina testova ne ovisi o identitetu STRANICE, samo o
 * markupu trake; `null` (zadano) ostavlja `<head>` prazan, pa `markActiveDestination` ne moze
 * pogresno tvrditi "ovo JE ta stranica" (Z15 popravak F4). `document.head` se ovdje UVIJEK
 * postavlja, ne samo kad je argument dan, jer test koji dodje NAKON testa sa kanonskim linkom
 * bi ga inace naslijedio (isti `document` kroz cijeli list).
 */
function dom(html: string, canonicalHref: string | null = null): Document {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-motion');
  document.head.innerHTML = canonicalHref ? `<link rel="canonical" href="${canonicalHref}">` : '';
  document.body.innerHTML = html;
  return document;
}

describe('Z15 traka: ISTI markup na svim stranicama', () => {
  it.each(STRANICE)('%s nosi traku s cetiri kanonska odredista u tocnom poretku', (rel) => {
    const odredista = odredistaIzTrake(zaglavlje(read(rel)));
    expect(odredista).toEqual(SITE_CHROME_DESTINATIONS.map((d) => ({ id: d.id, href: d.href, label: d.label })));
  });

  it('D-05: odrediste alata se zove "Alati", ne "Pribor", u traci i mobilnom listu', () => {
    const header = zaglavlje(read('index.html'));
    expect(header).not.toContain('>Pribor<');
    expect((header.match(/data-site-chrome-dest="tools" href="\/alati\.html">Alati</g) ?? []).length).toBe(2);
  });

  it('MUTACIJA: izbaceno, preimenovano i prerasporedjeno odrediste svi padaju', () => {
    const header = zaglavlje(read('alati.html'));
    const osnovica = odredistaIzTrake(header);
    // BASELINE: neizmijenjena traka je cista, inace tvrdnje ispod nista ne dokazuju.
    expect(osnovica).toHaveLength(4);

    const bezCjenika = header.replace(/<a class="site-chrome__dest" data-site-chrome-dest="pricing"[^>]*>[^<]*<\/a>\n?/, '');
    expect(bezCjenika, 'podmetanje se nije primilo; provjeri oznaku odredista').not.toBe(header);
    expect(odredistaIzTrake(bezCjenika)).toHaveLength(3);

    const preimenovan = header.replace('>Kako radi<', '>Kako to radi<');
    expect(preimenovan).not.toBe(header);
    expect(odredistaIzTrake(preimenovan).map((d) => d.label)).not.toEqual(osnovica.map((d) => d.label));

    const drugiHref = header.replace('href="/fakulteti/"', 'href="/fakulteti.html"');
    expect(drugiHref).not.toBe(header);
    expect(odredistaIzTrake(drugiHref)).not.toEqual(osnovica);
  });

  it.each(STRANICE)('%s nosi JEDNU kvacicu, JEDNU lampu i JEDAN mobilni list', (rel) => {
    const header = zaglavlje(read(rel));
    expect((header.match(/data-site-chrome-marker/g) ?? []).length).toBe(1);
    expect((header.match(/id="themeBtn"/g) ?? []).length).toBe(1);
    expect((header.match(/id="mobileNav"/g) ?? []).length).toBe(1);
    expect((header.match(/id="mobileMenuBtn"/g) ?? []).length).toBe(1);
    // Hamburger MORA imenovati list koji otvara, inace citac ekrana ne zna gdje se stanje mijenja.
    expect(header).toContain('aria-controls="mobileNav"');
    expect(header).toContain('aria-expanded="false"');
  });

  it.each(STRANICE)('%s: mobilni list je navigacijska prekretnica s imenom', (rel) => {
    const header = zaglavlje(read(rel));
    // `<nav>` JE landmark po HTML-u, pa `role="navigation"` na njemu nije potreban; ime jest, jer
    // stranica ima vise navigacija (traka, list, podnozje) i bez imena se ne razlikuju.
    expect(header).toMatch(/<nav class="site-chrome__sheet" id="mobileNav" aria-label="Mobilna navigacija">/);
  });

  it('MUTACIJA: list bez imena i list bez landmarka padaju', () => {
    const header = zaglavlje(read('alati.html'));
    const bezImena = header.replace(' aria-label="Mobilna navigacija"', '');
    expect(bezImena).not.toBe(header);
    expect(bezImena).not.toMatch(/<nav class="site-chrome__sheet" id="mobileNav" aria-label="Mobilna navigacija">/);
    const div = header.replace('<nav class="site-chrome__sheet" id="mobileNav"', '<div class="site-chrome__sheet" id="mobileNav"');
    expect(div).not.toBe(header);
    expect(div).not.toMatch(/<nav class="site-chrome__sheet" id="mobileNav" aria-label="Mobilna navigacija">/);
    // BASELINE.
    expect(header).toMatch(/<nav class="site-chrome__sheet" id="mobileNav" aria-label="Mobilna navigacija">/);
  });
});

describe('Z15: pecat i sredina po vrsti stranice', () => {
  it('marketinske stranice nose pecat "Provjeri rad", `/rad/` ga NE nosi', () => {
    for (const rel of ['alati.html', 'citat.html', 'saznaj-vise/index.html', 'moji-radovi/index.html']) {
      expect(zaglavlje(read(rel)), rel).toContain('class="site-chrome__stamp"');
    }
    // Na `/rad/` korisnik VEC provjerava rad; pecat bi vodio na ekran na kojem je dosao.
    expect(zaglavlje(read('rad/index.html'))).not.toContain('site-chrome__stamp');
    // Ulaz `/` je isti slucaj: pecat bi vodio na sam sebe, a ekran ima jednu radnju (papir).
    expect(zaglavlje(read('index.html'))).not.toContain('site-chrome__stamp');
  });

  it('`/rad/`: sredina trake nosi ime dokumenta, ocjenu i stepper', () => {
    const header = zaglavlje(read('rad/index.html'));
    expect(header).toContain('id="radDocName"');
    expect(header).toContain('data-site-chrome-score');
    expect(header).toContain('data-site-chrome-steps');
    // Z15 popravak: pocetna faza je BEZ koraka ("01 Nalazi" jos nije tocna tvrdnja dok dokument
    // nije ni odabran). `site-chrome.ts` je preuzima na mount i tok analize je mijenja dalje
    // (`tests/site-chrome.test.ts` "tok analize STVARNO zove setSiteChromeStage" ispod).
    expect(header).toContain('data-site-chrome-stage="scanning"');
    const koraci = [...header.matchAll(/data-site-chrome-step="([^"]+)"/g)].map((m) => m[1]);
    expect(koraci).toEqual(['findings', 'plan', 'payment', 'done']);
  });

  it('stepper je OTISAO iz kokpita rezultata: jedan izvor, jedno mjesto', () => {
    // Do Z15 ga je crtao kokpit, pa je stajao ISPOD ljepljive trake i bio djelomicno skriven.
    const kokpit = read('src/ui/results/results-cockpit.ts');
    expect(kokpit).not.toContain('cockpitStepsHtml(');
    expect(kokpit).not.toContain('export function cockpitSteps');
    expect(read('src/ui/results/result-visuals.css')).not.toContain('.cockpit-step {');
  });

  it('nijedna stranica OSIM `/rad/` ne nosi stepper u traki', () => {
    for (const rel of STRANICE.filter((r) => r !== 'rad/index.html')) {
      expect(zaglavlje(read(rel)), rel).not.toContain('data-site-chrome-steps');
    }
  });
});

describe('Z15 koraci: model i primjena', () => {
  it('stanje analize nema korake, jer nalaza jos nema', () => {
    expect(siteChromeSteps('scanning')).toEqual([]);
    expect(siteChromeSteps('findings')).toHaveLength(4);
    expect(siteChromeSteps('findings').filter((k) => k.active)).toHaveLength(1);
  });

  it('faza iz atributa se PROVJERAVA, jer je atribut tekst', () => {
    expect(isSiteChromeStage('plan')).toBe(true);
    expect(isSiteChromeStage('nepoznato')).toBe(false);
    expect(isSiteChromeStage(undefined)).toBe(false);
  });

  it('primjena faze ostavlja TOCNO jedan aktivan korak, ostali su aria-disabled', () => {
    const doc = dom(zaglavlje(read('rad/index.html')));
    const host = doc.querySelector<HTMLElement>('[data-site-chrome-steps]')!;
    applySiteChromeStage(host, 'payment');
    const koraci = [...host.querySelectorAll('[data-site-chrome-step]')];
    expect(koraci.filter((k) => k.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(koraci.find((k) => k.getAttribute('aria-current') === 'step')!.getAttribute('data-site-chrome-step')).toBe('payment');
    for (const korak of koraci.filter((k) => !k.hasAttribute('aria-current'))) {
      expect(korak.getAttribute('aria-disabled')).toBe('true');
      // `disabled` na `li` preglednik tiho zanemari, pa bi korak izgledao dostupan.
      expect(korak.hasAttribute('disabled')).toBe(false);
      expect(korak.tagName).toBe('LI');
    }
  });

  it('MUTACIJA: dvije aktivne faze ne mogu nastati, a scanning sve sklapa', () => {
    const doc = dom(zaglavlje(read('rad/index.html')));
    const host = doc.querySelector<HTMLElement>('[data-site-chrome-steps]')!;
    applySiteChromeStage(host, 'plan');
    applySiteChromeStage(host, 'done');
    expect([...host.querySelectorAll('[aria-current="step"]')]).toHaveLength(1);
    applySiteChromeStage(host, 'scanning');
    expect(host.hidden).toBe(true);
    // BASELINE: povratak u fazu ga vraca, pa `hidden` nije jednosmjerna vrata.
    applySiteChromeStage(host, 'findings');
    expect(host.hidden).toBe(false);
  });
});

describe('D-09: bilješke izbornika bez izvora se ne prikazuju', () => {
  it('"3 min" i "besplatno" nestaju, bilješke s izvorom ostaju', () => {
    const doc = dom(zaglavlje(read('alati.html')), kanonskaOd('alati.html'));
    const prije = doc.body.textContent ?? '';
    // Staticki markup vise ne nosi nijednu od tvrdnji (A-06/D-09), pa ne mogu zastarjeti.
    expect(prije).not.toContain('3 min');
    expect(prije).not.toContain('besplatno');
    mountSiteChrome(doc);
    const poslije = doc.body.textContent ?? '';
    expect(poslije).not.toContain('3 min');
    expect(poslije).not.toContain('besplatno');
    const sBiljeskom = [...doc.querySelectorAll('.site-chrome__sheet-note')];
    expect(sBiljeskom.length).toBeGreaterThan(0);
    for (const b of sBiljeskom) expect(b.hasAttribute('data-site-chrome-note')).toBe(true);
    const cjenik = doc.querySelector('[data-site-chrome-note="tools"]')!;
    expect(cjenik.textContent).toBe(`${siteChromeToolCount()} alata`);
    dropUnsourcedNotes(doc);
    expect(doc.querySelectorAll('.site-chrome__sheet-note').length).toBe(sBiljeskom.length);
    disposeSiteChrome(doc);
  });
});

describe('Z15 kvacica: prati aktivno odrediste', () => {
  it('stranica pribora ima TOCNO jedno `aria-current="page"`, i to Pribor', () => {
    const doc = dom(zaglavlje(read('alati.html')), kanonskaOd('alati.html'));
    mountSiteChrome(doc);
    const aktivni = [...doc.querySelectorAll('[data-site-chrome-dest][aria-current="page"]')];
    // Dva su: jedan u traci, jedan u mobilnom listu; oba su ISTO odrediste.
    expect(new Set(aktivni.map((a) => a.getAttribute('data-site-chrome-dest')))).toEqual(new Set(['tools']));
    const marker = doc.querySelector<HTMLElement>('[data-site-chrome-marker]')!;
    expect(marker.dataset.siteChromeMarkerFor).toBe('tools');
    expect(marker.hidden).toBe(false);
  });

  it('kvacica PUTUJE: promjena aktivnog odredista pomice metu', () => {
    // Bez kanonske poveznice ovaj test namjerno ne tvrdi "page" naspram "true" (to je F4 test
    // ispod); ovdje je predmet SAMO da se metu pomakne tocno jedno odrediste.
    const doc = dom(zaglavlje(read('alati.html')));
    const chrome = doc.querySelector<HTMLElement>('[data-site-chrome]')!;
    const marker = doc.querySelector<HTMLElement>('[data-site-chrome-marker]')!;
    markActiveDestination(chrome, 'tools');
    expect(marker.dataset.siteChromeMarkerFor).toBe('tools');
    markActiveDestination(chrome, 'faculties');
    expect(marker.dataset.siteChromeMarkerFor).toBe('faculties');
    expect([...doc.querySelectorAll('[data-site-chrome-dests] [aria-current]')]
      .map((a) => a.getAttribute('data-site-chrome-dest'))).toEqual(['faculties']);
  });

  it('bez aktivnog odredista kvacice NEMA, umjesto da stoji na prvom', () => {
    // Ulaz `/` i `/rad/` nisu nijedno od cetiri odredista; kvacica na prvom bi lagala.
    const doc = dom(zaglavlje(read('index.html')));
    mountSiteChrome(doc);
    const marker = doc.querySelector<HTMLElement>('[data-site-chrome-marker]')!;
    expect(marker.hidden).toBe(true);
    expect(marker.dataset.siteChromeMarkerFor).toBeUndefined();
    expect(doc.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  });

  it('MUTACIJA: nepoznat identitet aktivnog odredista ne oznaci nista i ne pogodi pogresno', () => {
    const doc = dom(zaglavlje(read('alati.html')), kanonskaOd('alati.html'));
    const chrome = doc.querySelector<HTMLElement>('[data-site-chrome]')!;
    markActiveDestination(chrome, 'nepostojece');
    expect(doc.querySelectorAll('[aria-current]')).toHaveLength(0);
    // BASELINE i kontrola smjera: poznat identitet i dalje oznaci tocno jedno odrediste u traci.
    markActiveDestination(chrome, 'tools');
    expect(doc.querySelectorAll('[data-site-chrome-dests] [aria-current="page"]')).toHaveLength(1);
  });

  /**
   * F4 (Z15 popravak): `aria-current="page"` samo kad odrediste vodi BAS na ovu stranicu.
   * Sest alat-stranica (citat, izjava, kartice, literatura, naslovnica, citati-i-literatura)
   * dijeli `data-site-chrome-active="tools"` s `alati.html`, ali "Pribor" vodi NA `/alati.html`,
   * ne na njih: prije popravka su sve dobivale "page", cega citac ekrana ne bi trebao tvrditi
   * na sest razlicitih stranica istovremeno.
   */
  it('F4: sest alat-stranica dijeli odjeljak "tools" ali SAMO alati.html je "page"', () => {
    for (const rel of ['citat.html', 'izjava.html', 'kartice.html', 'literatura.html', 'naslovnica.html', 'citati-i-literatura.html']) {
      const doc = dom(zaglavlje(read('alati.html')), kanonskaOd(rel));
      mountSiteChrome(doc);
      const pribor = doc.querySelector('[data-site-chrome-dests] [data-site-chrome-dest="tools"]')!;
      expect(pribor.getAttribute('aria-current'), `${rel}: "Pribor" ne bi smio tvrditi da je ova stranica`).toBe('true');
      expect(doc.querySelectorAll('[aria-current="page"]'), rel).toHaveLength(0);
    }
    const nula = dom(zaglavlje(read('alati.html')), kanonskaOd('alati.html'));
    mountSiteChrome(nula);
    expect(nula.querySelector('[data-site-chrome-dests] [data-site-chrome-dest="tools"]')!.getAttribute('aria-current')).toBe('page');
  });
});

describe('Z15 lampa: overlay ciljne teme, tema i pohrana', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-motion');
  });
  afterEach(() => disposeSiteChrome(document));

  it('klik mijenja `data-theme` I pohranu `lekta.theme`', () => {
    const doc = dom(zaglavlje(read('alati.html')));
    doc.documentElement.dataset.theme = 'dark';
    mountSiteChrome(doc);
    doc.getElementById('themeBtn')!.click();
    expect(doc.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('lekta.theme')).toBe('light');
    doc.getElementById('themeBtn')!.click();
    expect(doc.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('lekta.theme')).toBe('dark');
  });

  it('overlay je boje CILJNE teme i nestaje; pod `data-motion="reduce"` ga NEMA', () => {
    const doc = dom(zaglavlje(read('alati.html')));
    doc.documentElement.dataset.theme = 'dark';
    mountSiteChrome(doc);
    expect(lampOverlayTheme(doc)).toBe('light');
    doc.getElementById('themeBtn')!.click();
    const overlay = doc.querySelector<HTMLElement>('.site-chrome__reveal');
    expect(overlay, 'lampa nije nacrtala overlay').not.toBeNull();
    expect(overlay!.dataset.siteChromeReveal).toBe('light');
    // Z15 popravak F5: overlay nosi VLASTITI data-theme (ciljne teme), da CSS procita
    // `var(--desk)` cilja umjesto onoga sto trenutno stoji na <html>-u.
    expect(overlay!.dataset.theme).toBe('light');
    overlay!.remove();

    // PRIGUSEN POKRET: samo swap, bez otkrivanja. Isto vrijedi za `prefers-reduced-motion`, koji
    // `pokretPrigusen` cita iz istog izvora kao i ovaj atribut.
    doc.documentElement.dataset.motion = 'reduce';
    doc.getElementById('themeBtn')!.click();
    expect(doc.querySelector('.site-chrome__reveal')).toBeNull();
    // Tema se I DALJE mijenja: prigusen pokret gasi otkrivanje, ne kontrolu. Prvi klik iznad je
    // vec prebacio u `light`, pa je ovaj drugi klik natrag u `dark`.
    expect(doc.documentElement.dataset.theme).toBe('dark');
  });

  it('BOJA OVERLAYA NE OVISI O REDOSLIJEDU MONTAZE: panel Z6 prebaci temu, krug je ipak ciljne boje', () => {
    // KVAR KOJI OVO CUVA. `mountDisplaySettings` se na `/` i `/rad/` zove pri evaluaciji modula
    // (`routes/intake/main.ts`, `routes/workspace/main.ts`), a `mountSiteChrome` na
    // `DOMContentLoaded`, pa je panel svoj rukovatelj registrirao PRVI. Dok je lampa slusala klik
    // na samom gumbu, rukovatelji su se izvodili po redoslijedu registracije: panel je temu vec
    // prebacio, a `playLamp` je citao promijenjeno stanje i crtao krug boje iz koje se IZLAZI.
    // Izmjereno: tema poslije klika `light`, overlay `dark`, dakle taman krug preko svijetle
    // stranice. Popravak je faza KAPTURE na dokumentu, koja ide prije ciljne faze na gumbu.
    const doc = dom(zaglavlje(read('rad/index.html')));
    doc.documentElement.dataset.theme = 'dark';
    const btn = doc.getElementById('themeBtn')!;
    // TUDJI RUKOVATELJ, REGISTRIRAN PRVI, tocno kao panel Z6: preuzme vlasnistvo i prebaci temu.
    btn.dataset.themeOwner = 'display-settings';
    btn.addEventListener('click', () => {
      doc.documentElement.dataset.theme = doc.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    });
    mountSiteChrome(doc);
    btn.click();
    expect(doc.documentElement.dataset.theme, 'sentinel: vlasnik nije prebacio temu').toBe('light');
    const overlay = doc.querySelector<HTMLElement>('.site-chrome__reveal');
    expect(overlay, 'lampa nije nacrtala overlay').not.toBeNull();
    expect(overlay!.dataset.siteChromeReveal, 'krug nije boje CILJNE teme').toBe('light');
    // KONTROLA SMJERA, dakle dokaz da tvrdnja gore nije vakuumska: da se boja racunala POSLIJE
    // swapa (stari kod), `lampOverlayTheme` bi nad istim dokumentom vratio suprotnu vrijednost.
    expect(lampOverlayTheme(doc)).toBe('dark');
  });

  it('VLASNISTVO: kad gumb preuzme panel Z6, traka temu NE mijenja (inace se preklopi dvaput)', () => {
    const doc = dom(zaglavlje(read('rad/index.html')));
    doc.documentElement.dataset.theme = 'dark';
    const btn = doc.getElementById('themeBtn')!;
    btn.dataset.themeOwner = 'display-settings';
    mountSiteChrome(doc);
    btn.click();
    expect(doc.documentElement.dataset.theme, 'traka je pregazila vlasnika gumba').toBe('dark');
    expect(localStorage.getItem('lekta.theme')).toBeNull();
    // Overlay je i dalje nacrtan: pokret pripada traci, odluka o temi vlasniku.
    expect(doc.querySelector('.site-chrome__reveal')).not.toBeNull();
    // BASELINE: bez tudjeg vlasnika ista traka temu mijenja, pa tvrdnja gore nije vakuumska.
    disposeSiteChrome(doc);
    const drugi = dom(zaglavlje(read('rad/index.html')));
    drugi.documentElement.dataset.theme = 'dark';
    mountSiteChrome(drugi);
    drugi.getElementById('themeBtn')!.click();
    expect(drugi.documentElement.dataset.theme).toBe('light');
  });
});

describe('Z15 mobilni list: otvaranje, Esc i fokus', () => {
  afterEach(() => disposeSiteChrome(document));

  it('hamburger otvara list, Esc ga zatvara i VRACA fokus na hamburger', () => {
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const btn = doc.getElementById('mobileMenuBtn')!;
    const sheet = doc.getElementById('mobileNav')!;
    expect(sheet.classList.contains('open')).toBe(false);

    btn.click();
    expect(sheet.classList.contains('open')).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    // Fokus ulazi U LIST: bez toga tipkovnicni korisnik otvori izbornik i ostane izvan njega.
    expect(sheet.contains(doc.activeElement)).toBe(true);

    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(sheet.classList.contains('open')).toBe(false);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(btn);
  });

  it('klik IZVAN lista zatvara, klik unutar lista ne zatvara sam po sebi', () => {
    const doc = dom(zaglavlje(read('alati.html')) + '<main id="izvan">tekst</main>');
    mountSiteChrome(doc);
    const btn = doc.getElementById('mobileMenuBtn')!;
    const sheet = doc.getElementById('mobileNav')!;
    btn.click();
    expect(sheet.classList.contains('open')).toBe(true);
    sheet.querySelector<HTMLElement>('.site-chrome__sheet-eyebrow')!.click();
    expect(sheet.classList.contains('open'), 'klik unutar lista ga je zatvorio').toBe(true);
    doc.getElementById('izvan')!.click();
    expect(sheet.classList.contains('open')).toBe(false);
  });

  it('MUTACIJA: drugi klik na hamburger zatvara, a ne otvara dvaput', () => {
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const btn = doc.getElementById('mobileMenuBtn')!;
    const sheet = doc.getElementById('mobileNav')!;
    btn.click();
    btn.click();
    expect(sheet.classList.contains('open')).toBe(false);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
  });

  /**
   * F10 (odluka 2026-09-23): "Aa i Prikaz" U LISTU JE OTVARAC, NE POSREDNIK.
   *
   * Do F10 je panel "Prilagodi prikaz" zivio samo na `/` i `/rad/`, pa je gumb u listu bio
   * posrednik (`data-site-chrome-display-proxy`) koji je klik proslijedivao na `#displayBtn`, a
   * na ostalih 11 stranica se pri montazi UKLANJAO: kontrola koja se obeca i onda nestane.
   * Panel se od F10 montira na svim rutama kroz `ui-boot.ts`, pa je gumb obican otvarac.
   *
   * OVAJ LIST MJERI SAMO TRAKU. Da otvarac stvarno otvara panel mjeri `tests/display-settings.test.ts`
   * (ondje je i panel), jer traka panel NE UVOZI. Ovdje se cuva ono sto je trakin posao:
   * posrednika vise nema, otvarac stoji na svakoj stranici, `#displayBtn` je jedinstven, i klik
   * na otvarac ZATVARA list (inace panel iskoci ispod lista koji ga prekriva).
   */
  it('otvarac panela stoji u listu i NIJE uklonjen, a posrednika vise nema', () => {
    for (const rel of ['alati.html', 'rad/index.html', 'saznaj-vise/index.html']) {
      const doc = dom(zaglavlje(read(rel)));
      mountSiteChrome(doc);
      expect(doc.querySelector('[data-display-open]'), `${rel}: otvarac je uklonjen`).not.toBeNull();
      expect(doc.querySelector('[data-site-chrome-display-proxy]'), `${rel}: posrednik je ostao`).toBeNull();
      expect(doc.querySelectorAll('#displayBtn'), `${rel}: #displayBtn nije jedinstven`).toHaveLength(1);
      disposeSiteChrome(doc);
    }
  });

  it('klik na otvarac panela ZATVARA mobilni list', () => {
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const btn = doc.getElementById('mobileMenuBtn')!;
    const sheet = doc.getElementById('mobileNav')!;
    btn.click();
    // BASELINE: list je otvoren, inace tvrdnja ispod ne dokazuje nista.
    expect(sheet.classList.contains('open')).toBe(true);
    doc.querySelector<HTMLElement>('[data-display-open]')!.click();
    expect(sheet.classList.contains('open'), 'panel bi iskocio ispod otvorenog lista').toBe(false);
  });

  it('MUTACIJA: preimenovan otvarac ostavlja list otvoren, i traka vise ne uvozi posrednik', () => {
    const header = zaglavlje(read('alati.html'));
    // BASELINE je u testu iznad; ovdje se mjeri da tvrdnja ovisi BAS o imenu atributa.
    const preimenovan = header.replace('data-display-open', 'data-nesto-drugo');
    expect(preimenovan, 'podmetanje se nije primilo; provjeri oznaku otvaraca').not.toBe(header);
    const doc = dom(preimenovan);
    mountSiteChrome(doc);
    doc.getElementById('mobileMenuBtn')!.click();
    doc.querySelector<HTMLElement>('.site-chrome__sheet-aa')!.click();
    expect(doc.getElementById('mobileNav')!.classList.contains('open'),
      'mutacija nije promijenila ishod; gard ne mjeri ime atributa').toBe(true);
    disposeSiteChrome(doc);

    // Posrednik je UKLONJEN iz modula, ne ostavljen kao rezerva (Z15 pravilo).
    const modul = read('src/shared/site-chrome.ts');
    expect(modul).not.toContain('function wireDisplayProxy');
    expect(modul).toContain("'a, [data-display-open], [data-site-command]'");
  });
});

describe('Z15 stanje nakon skrola', () => {
  afterEach(() => disposeSiteChrome(document));

  it('prag je 40px: ispod njega trake nema u tankom stanju, iznad ima', () => {
    expect(SITE_CHROME_SCROLL_THRESHOLD).toBe(40);
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const chrome = doc.querySelector<HTMLElement>('[data-site-chrome]')!;
    expect(chrome.classList.contains('site-chrome--scrolled')).toBe(false);
    Object.defineProperty(doc.defaultView!, 'scrollY', { value: 41, configurable: true });
    doc.defaultView!.dispatchEvent(new Event('scroll'));
    expect(chrome.classList.contains('site-chrome--scrolled')).toBe(true);
    Object.defineProperty(doc.defaultView!, 'scrollY', { value: 12, configurable: true });
    doc.defaultView!.dispatchEvent(new Event('scroll'));
    expect(chrome.classList.contains('site-chrome--scrolled')).toBe(false);
  });

  it('histereza: pomak koji izazove sama traka (do 17 px, izmjereno) ne vraca je preko praga', () => {
    // Bez histereze je 41 -> 27 -> 41 petlja: traka se prebacuje svaki kadar (vidi SITE_CHROME_SCROLL_EXIT).
    expect(SITE_CHROME_SCROLL_THRESHOLD - SITE_CHROME_SCROLL_EXIT).toBeGreaterThan(17);
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const chrome = doc.querySelector<HTMLElement>('[data-site-chrome]')!;
    const skrol = (y: number): boolean => {
      Object.defineProperty(doc.defaultView!, 'scrollY', { value: y, configurable: true });
      doc.defaultView!.dispatchEvent(new Event('scroll'));
      return chrome.classList.contains('site-chrome--scrolled');
    };
    expect(skrol(41)).toBe(true);
    expect(skrol(41 - 17)).toBe(true);
    expect(skrol(SITE_CHROME_SCROLL_EXIT + 1)).toBe(true);
    expect(skrol(SITE_CHROME_SCROLL_EXIT)).toBe(false);
    // Na putu dolje debelo stanje ostaje do istog praga ulaska kao i prije.
    expect(skrol(30)).toBe(false);
    expect(skrol(SITE_CHROME_SCROLL_THRESHOLD)).toBe(false);
    expect(skrol(SITE_CHROME_SCROLL_THRESHOLD + 1)).toBe(true);
  });

  it('siteChromeScrolled: ulaz iznad praga, izlaz tek ispod nizeg praga', () => {
    expect(siteChromeScrolled(SITE_CHROME_SCROLL_THRESHOLD + 1, false)).toBe(true);
    expect(siteChromeScrolled(SITE_CHROME_SCROLL_THRESHOLD, false)).toBe(false);
    expect(siteChromeScrolled(SITE_CHROME_SCROLL_EXIT + 1, true)).toBe(true);
    expect(siteChromeScrolled(SITE_CHROME_SCROLL_EXIT, true)).toBe(false);
  });

  it('`rad/index.html` pocinje bez faze (scanning): nijedan korak nije aktivan i traka je skrivena', () => {
    // Z15 popravak: prije Z15 popravka je statican atribut tvrdio "findings" od prvog kadra, dakle
    // prije nego je dokument uopce odabran. `scanning` vraca PRAZAN popis koraka (site-chrome.ts),
    // pa `applySiteChromeStage` host sakrije - to je isto stanje kao "jos nema koraka".
    expect(read('rad/index.html')).toContain('data-site-chrome-stage="scanning"');
    expect(read('rad/index.html')).not.toContain('data-site-chrome-stage="findings"');
    const doc = dom(zaglavlje(read('rad/index.html')));
    mountSiteChrome(doc);
    const steps = doc.querySelector<HTMLElement>('[data-site-chrome-steps]')!;
    expect(steps.hidden).toBe(true);
    for (const item of [...steps.querySelectorAll('[data-site-chrome-step]')]) {
      expect(item.hasAttribute('aria-current')).toBe(false);
      expect(item.getAttribute('aria-disabled')).toBe('true');
    }
  });

  it('`setSiteChromeStage` je uzak izlaz prema traci: findings otkriva korake, scanning ih ponovno skriva', () => {
    const doc = dom(zaglavlje(read('rad/index.html')));
    mountSiteChrome(doc);
    setSiteChromeStage(doc, 'findings');
    const steps = doc.querySelector<HTMLElement>('[data-site-chrome-steps]')!;
    expect(steps.hidden).toBe(false);
    const nalazi = steps.querySelector('[data-site-chrome-step="findings"]')!;
    expect(nalazi.getAttribute('aria-current')).toBe('step');
    setSiteChromeStage(doc, 'scanning');
    expect(steps.hidden).toBe(true);
    expect(nalazi.hasAttribute('aria-current')).toBe(false);
  });

  it('wizard je jedini pisac koraka analize, kokpit i ruta ga ne nadglasavaju', () => {
    // Ponasanje niza faza provjerava wizard-view-single-writer.test.ts; ovdje cuvamo vlasnistvo.
    expect(read('src/ui/wizard-view.ts')).toContain('setSiteChromeStage(doc,');
    expect(read('src/routes/workspace/main.ts')).not.toContain('setSiteChromeStage');
    expect(read('src/ui/results/results-cockpit.ts')).not.toContain('setSiteChromeStage');
  });

  it('`setSiteChromePlate` je uzak izlaz prema traci: ponovno cita pohranu bez reloada', () => {
    const doc = dom(zaglavlje(read('rad/index.html')));
    mountSiteChrome(doc);
    const slot = doc.querySelector<HTMLElement>('[data-site-chrome-profile-label]')!;
    expect(slot.textContent).toBe(SITE_CHROME_PLATE_EMPTY);
    localStorage.setItem('lekta.preferences.v2', JSON.stringify({ unit: 'fpzg', workType: 'graduate' }));
    setSiteChromePlate(doc);
    expect(slot.textContent).toBe('FPZG · Dipl.');
    // Bez montirane trake je no-op, ne baca.
    disposeSiteChrome(doc);
    const golDoc = dom('<p>bez trake</p>');
    expect(() => setSiteChromePlate(golDoc)).not.toThrow();
  });

  it('tok odabira STVARNO zove `setSiteChromePlate`, ne samo definira ga (mutacija: brisanje poziva)', () => {
    // Isti razlog kao gard iznad za `setSiteChromeStage`: tekstualna tvrdnja umjesto punog mounta
    // rute `/rad/` (`app.ts` vuce puni analizator i DOM cijele radne povrsine).
    const app = read('src/ui/app.ts');
    expect(app).toContain('setSiteChromePlate');
    expect(app).toContain('setSiteChromePlate(document)');
    // MUTACIJA: poziv bez definicije (uvoz uklonjen) ne bi prosao TypeScript, provjereno `npx tsc`;
    // ovaj gard hvata obrnuto, cesce zaboravljen smjer - definicija bez stvarnog poziva u toku.
    const bezPoziva = app.replace(';setSiteChromePlate(document)', '');
    expect(bezPoziva, 'mutacija se nije primila; provjeri tocan tekst poziva').not.toBe(app);
    expect(bezPoziva).not.toContain('setSiteChromePlate(document)');
  });

  it('ocjena u traci se prazni pri novom dokumentu, ne cim novi kokpit nacrta svoju', () => {
    // Bez ovoga bi traka do prvog nacrtanog kokpita pokazivala ocjenu PROSLOG dokumenta dok
    // Lekta cita novi - ista lazna tvrdnja kao stepper prije Z15 popravka gore, samo na broju.
    const main = read('src/routes/workspace/main.ts');
    expect(main).toContain('setSiteChromeScore');
    expect(main).toContain('setSiteChromeScore(document, null)');
  });

  it('sredina `/rad/` NE odlazi pod 820px, jer Z16 trazi stepper u dva reda', () => {
    // Bez ove tvrdnje bi pravilo "logo, lampa, hamburger" (Z15, marketinska traka) tiho odnijelo i
    // identitet dokumenta na radnoj povrsini, sto dva Playwright garda na 390 px mjere kao kvar.
    //
    // KOMENTARI SE ODREZUJU PRIJE MJERENJA. Prva verzija ovog garda je trazila `grid-column: 1 / -1`
    // po cijelom listu i ostala zelena nakon sto je pravilo preslo na `grid-area`, jer je taj niz
    // nasla u KOMENTARU koji opisuje stari kvar. Gard koji cita komentar ne mjeri stil.
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    expect(css).toContain('.site-chrome[data-site-chrome="workspace"] .site-chrome__mid');
    // Ocjena i dalje odlazi na 720px, kako je odluceno prije Z15 (znacka "Lokalno" je od ovog
    // kruga popravka preselila iz trake u tijelo, pa vise nije njen sadrzaj).
    expect(css).toMatch(/@media \(max-width: 720px\) \{\s*\.site-chrome__score/);
  });

  /**
   * KRUG POPRAVKA (izmjereno na snimkama): sredina radne povrsine se na 1180px lomila u cetiri
   * retka, jer je pilula `.site-chrome__doc` uz tocku i ime nosila i "Spremljeno HH:MM", znacku
   * "Lokalno" i gumb "Ucitaj novu verziju ovog rada". Popravak razdvaja SADRZAJ (pilula nosi samo
   * tocku, ime, ocjenu) od SMJESTAJA (sredina je na workspaceu IZRICITO stupac: pilula pa stepper,
   * ne oslanjanje na `flex-wrap`), i preseljava preostala tri elementa u tijelo.
   */
  it('KRUG POPRAVKA: sredina radne povrsine je IZRICITO dvoredna (stupac), ne oslonjena na wrap', () => {
    const bazniSloj = (() => {
      const puni = bezKomentara(read('src/shared/site-chrome.css'));
      const prviMedia = puni.indexOf('@media');
      return prviMedia === -1 ? puni : puni.slice(0, prviMedia);
    })();
    const pravilo = bazniSloj.match(/\.site-chrome\[data-site-chrome="workspace"\] \.site-chrome__mid\s*\{[^}]*\}/)?.[0] ?? '';
    expect(pravilo, 'sentinel: nema pravila za sredinu na workspaceu u baznom sloju').not.toBe('');
    expect(pravilo).toMatch(/flex-direction:\s*column/);
    expect(pravilo).not.toMatch(/flex-wrap:\s*wrap\b/);
  });

  it('KRUG POPRAVKA: nakon skrola se sredina vraca u JEDAN red (prizor "03 NAKON SKROLA")', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    const pravilo = css.match(/\.site-chrome--scrolled\[data-site-chrome="workspace"\] \.site-chrome__mid\s*\{[^}]*\}/)?.[0] ?? '';
    expect(pravilo, 'sentinel: nema pravila za tanko stanje sredine na workspaceu').not.toBe('');
    expect(pravilo).toMatch(/flex-direction:\s*row/);
  });

  it('KRUG POPRAVKA: workspace traka NE prikazuje cetiri odredista, ni na jednoj sirini', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    const bazniSloj = (() => {
      const prviMedia = css.indexOf('@media');
      return prviMedia === -1 ? css : css.slice(0, prviMedia);
    })();
    // Pravilo je u BAZNOM sloju (izvan @media), pa vrijedi na svakoj sirini, ne samo na uskoj
    // gdje ih vec skriva zajednicko mobilno pravilo za sve varijante.
    expect(bazniSloj).toMatch(/\.site-chrome\[data-site-chrome="workspace"\] \.site-chrome__dests[^{]*\{[^}]*display:\s*none/s);
  });

  it('MUTACIJA: uklonjeno pravilo za sakrivanje odredista na workspaceu pada', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    // BASELINE.
    expect(css).toContain('.site-chrome[data-site-chrome="workspace"] .site-chrome__dests');
    const bezPravila = css.replace(/\.site-chrome\[data-site-chrome="workspace"\] \.site-chrome__dests,\r?\n\.site-chrome\[data-site-chrome="workspace"\] \.site-chrome__hairline \{ display: none; \}\r?\n/, '');
    expect(bezPravila, 'podmetanje se nije primilo; provjeri tocan tekst pravila').not.toBe(css);
    expect(bezPravila).not.toContain('.site-chrome[data-site-chrome="workspace"] .site-chrome__dests');
  });

  it('PR #410 review: workspace pokazuje gumb izbornika i na desktopu (odredista su skrivena)', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    const bazniSloj = css.slice(0, css.indexOf('@media'));
    const pravilo = /\.site-chrome\[data-site-chrome="workspace"\]\[data-site-menu-wired\] \.site-chrome__burger\s*\{[^}]*display:\s*inline-flex[^}]*\}/;
    expect(bazniSloj).toMatch(pravilo);
    // NEGATIVNA KONTROLA: bez pravila u baznom sloju desktop workspace nema puta do navigacije.
    expect(bazniSloj.replace(pravilo, '')).not.toMatch(/\[data-site-menu-wired\] \.site-chrome__burger/);
  });

  it('KRUG POPRAVKA: pilula `/rad/` NE sadrzi vise znacku, spremanje ni gumb nove verzije', () => {
    const header = zaglavlje(read('rad/index.html'));
    const od = header.indexOf('id="radDocBar"');
    expect(od, 'sentinel: nema #radDocBar').toBeGreaterThanOrEqual(0);
    const doIdx = header.indexOf('<ol class="site-chrome__steps"', od);
    expect(doIdx, 'sentinel: nema stepera nakon pilule').toBeGreaterThan(od);
    const pilula = header.slice(od, doIdx);
    expect(pilula).not.toContain('local-badge');
    expect(pilula).not.toContain('data-save-state');
    expect(pilula).not.toContain('data-testid="load-new-version"');
    // BASELINE: pilula i dalje nosi tocku, ime i ocjenu.
    expect(pilula).toContain('id="radDocName"');
    expect(pilula).toContain('data-site-chrome-score');
  });

  it('KRUG POPRAVKA: znacka, spremanje i gumb nove verzije su PRISUTNI u tijelu rute, ne izgubljeni', () => {
    const rad = read('rad/index.html');
    const mainOd = rad.indexOf('<main id="workspace"');
    const mainDo = rad.indexOf('</main>');
    const tijelo = rad.slice(mainOd, mainDo);
    expect(tijelo, 'sentinel: nema #radDocMeta u tijelu').toContain('id="radDocMeta"');
    expect(tijelo).toContain('local-badge');
    expect(tijelo).toContain('data-privacy-badge');
    expect(tijelo).toContain('id="radDocSave"');
    expect(tijelo).toContain('data-save-state="idle"');
    expect(tijelo).toContain('id="radDocNewVersion"');
    expect(tijelo).toContain('data-testid="load-new-version"');
  });

  it('MUTACIJA: brisanje #radDocMeta iz tijela vraca elemente u izgubljeno stanje', () => {
    const rad = read('rad/index.html');
    const od = rad.indexOf('<div class="rad-doc-meta shell hidden" id="radDocMeta">');
    expect(od, 'sentinel: nema #radDocMeta bloka').toBeGreaterThanOrEqual(0);
    const doIdx = rad.indexOf('</div>', rad.indexOf('radDocNewVersionInput', od)) + '</div>'.length;
    const bezBloka = rad.slice(0, od) + rad.slice(doIdx);
    expect(bezBloka).not.toBe(rad);
    expect(bezBloka).not.toContain('id="radDocMeta"');
    // `data-testid="load-new-version"` se NE koristi ovdje: tekst se pojavljuje i u OBJASNJENJU
    // (komentar iznad bloka, koji ostaje), pa bi test bio slijep na stvarno brisanje. `id=` gumba
    // taj sukob nema.
    expect(bezBloka).not.toContain('id="radDocNewVersion"');
  });

  it('KRUG POPRAVKA: ime dokumenta u pilili ima nowrap + ellipsis u CSS-u, ne lomi u vise redaka', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    const pravilo = css.match(/\.rad-doc-name\s*\{[^}]*\}/)?.[0] ?? '';
    expect(pravilo, 'sentinel: nema pravila za .rad-doc-name').not.toBe('');
    expect(pravilo).toMatch(/white-space:\s*nowrap/);
    expect(pravilo).toMatch(/text-overflow:\s*ellipsis/);
    expect(pravilo).toMatch(/overflow:\s*hidden/);
  });

  it('MUTACIJA: brisanje nowrap/ellipsis pravila s imena dokumenta pada', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    const bezPravila = css.replace(/\.rad-doc-name\s*\{[^}]*\}\n?/, '');
    expect(bezPravila, 'podmetanje se nije primilo; provjeri tocan tekst selektora').not.toBe(css);
    expect(bezPravila.match(/\.rad-doc-name\s*\{[^}]*\}/)).toBeNull();
  });

  it('mobilna mreza ima IZRICITO mjesto: logo i kontrole u prvom redu, sredina u drugom', () => {
    // Auto-placement je uz `grid-column: 1 / -1` na sredini davao TRI reda (logo / dokument /
    // lampa+hamburger) i zaglavlje od 177 px na 390 px. Izricito mjesto to rjesava, a visinu na
    // pravom pregledniku mjeri `tests/ux/workspace-viewports.spec.ts` (proracun 124 px).
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    const mobilni = css.match(/@media \(max-width: 819px\) \{[\s\S]*?\n\}/)?.[0] ?? '';
    expect(mobilni, 'sentinel: nema mobilnog bloka').not.toBe('');
    expect(mobilni).toMatch(/\.site-chrome__left \{ grid-area: 1 \/ 1 \/ 2 \/ 2; \}/);
    expect(mobilni).toMatch(/\.site-chrome__right \{ grid-area: 1 \/ 2 \/ 2 \/ 3; \}/);
    expect(mobilni).toMatch(/grid-area: 2 \/ 1 \/ 3 \/ -1;/);
    // Tanko stanje na mobitelu NE smije dodavati 16 px: izmjereno 122 px naspram 113 px.
    expect(mobilni).toMatch(/header\.site-chrome--scrolled \{ padding-block: 2px; \}/);
  });

  /**
   * F13 (odluka 2026-09-23): ISPOD 820px KORACI SU "01 02 03 04", BEZ NATPISA.
   *
   * Cetiri pilule s natpisima su 330 px, pa na 390 px ne stoje uz ime dokumenta i zaglavlje probija
   * proracun od 124 px koji mjeri `tests/ux/workspace-viewports.spec.ts`. `display: none` bi natpis
   * izbacio i iz PRISTUPACNOG drveta, pa bi citac ekrana citao samo "01": zato vizualno skrivanje
   * (`clip-path`), koje natpis ostavlja u imenu koraka.
   *
   * PRAVILO MORA BITI UNUTAR `@media (max-width: 819px)`, i to se mjeri odvojeno. Isti `clip-path`
   * u OSNOVNOM sloju sakrio bi natpise na svakoj sirini, dakle i na 1180 px, gdje je stepper s
   * natpisima cijela poanta koraka. Tvrdnja "pravilo postoji negdje u listu" bi oba stanja
   * proglasila jednakima.
   */
  it('natpis koraka se na mobitelu skriva VIZUALNO, ne iz pristupacnog imena', () => {
    const header = zaglavlje(read('rad/index.html'));
    const natpisi = [...header.matchAll(/class="site-chrome__step-label">([^<]+)</g)].map((m) => m[1]);
    // Natpisi dolaze iz MODELA koraka, ne iz prepisanog popisa: preimenovan korak pada ovdje.
    expect(natpisi).toEqual(siteChromeSteps('findings').map((k) => k.label));
    // Broj ostaje vidljiv, jer je on cijeli mobilni stepper ("01 02 03 04").
    const brojevi = [...header.matchAll(/class="site-chrome__step-num">([^<]+)</g)].map((m) => m[1]);
    expect(brojevi).toEqual(siteChromeSteps('findings').map((k) => k.ordinal));

    const pravilo = mobilnoPraviloNatpisa(read('src/shared/site-chrome.css'));
    expect(pravilo, 'sentinel: u mobilnom bloku nema pravila za natpis koraka').not.toBe('');
    expect(pravilo).toContain('clip-path: inset(50%)');
    expect(pravilo, 'natpis nestao iz pristupacnog drveta').not.toContain('display: none');
  });

  it('pravilo NIJE u osnovnom sloju, pa na sirokom zaslonu natpisi ostaju', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    const prviMedia = css.indexOf('@media');
    const bazniSloj = prviMedia === -1 ? css : css.slice(0, prviMedia);
    expect(bazniSloj, 'sentinel: nema baznog sloja').not.toBe('');
    expect(bazniSloj, 'natpisi koraka bi nestali i na 1180 px').not.toContain('.site-chrome__step-label');
  });

  it('MUTACIJA: pravilo izvan mobilnog bloka i `display: none` umjesto clip-patha oba padaju', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    // BASELINE: nad stvarnim listom pravilo je u mobilnom bloku i skriva vizualno.
    expect(mobilnoPraviloNatpisa(css)).toContain('clip-path: inset(50%)');

    // 1. Preseljeno u osnovni sloj: `mobilnoPraviloNatpisa` ga vise ne nalazi, pa gard pada.
    const izvanBloka = css.replace(/ {2}\.site-chrome__step-label \{[^}]*\}\r?\n/, '');
    expect(izvanBloka, 'podmetanje se nije primilo; provjeri uvlaku pravila').not.toBe(css);
    expect(mobilnoPraviloNatpisa(izvanBloka)).toBe('');

    // 2. `display: none` u mobilnom bloku: natpis nestaje i iz pristupacnog drveta.
    const sakriven = css.replace('clip-path: inset(50%)', 'display: none');
    expect(sakriven).not.toBe(css);
    expect(mobilnoPraviloNatpisa(sakriven)).toContain('display: none');
    expect(mobilnoPraviloNatpisa(sakriven)).not.toContain('clip-path: inset(50%)');
  });

  /**
   * TANKO STANJE BEZ ZAMUCENJA (Z15 drugi krug, F22). Nalog je trazio zamucenje od 14px, Z31 ga
   * na javnim stranicama zabranjuje; traka zato nosi punu pozadinu `--desk`. Tvrdnja je okrenuta
   * u odnosu na prvi krug, koji je zamucenje zahtijevao.
   */
  it('list nosi ucinke tankog stanja: padding 8px, puna pozadina --desk, crvena nit i logo 24px', () => {
    const css = read('src/shared/site-chrome.css');
    expect(scrolledBarProblems(css)).toEqual([]);
  });

  it('MUTACIJA: prozirna pozadina ili izgubljen padding tankog stanja padaju', () => {
    const css = read('src/shared/site-chrome.css').split('\r\n').join('\n');
    const prozirno = css.replace(/(header\.site-chrome--scrolled \{[^}]*)background: var\(--desk\);/, '$1background: color-mix(in srgb, var(--desk) 82%, transparent);');
    expect(prozirno, 'podmetanje se nije primilo').not.toBe(css);
    expect(scrolledBarProblems(prozirno)).toContain('tanko stanje nema punu pozadinu var(--desk)');
    const bezPaddinga = css.replace(/(header\.site-chrome--scrolled \{[^}]*)padding-block: 8px;/, '$1');
    expect(bezPaddinga).not.toBe(css);
    expect(scrolledBarProblems(bezPaddinga)).toContain('tanko stanje nema padding 8px');
  });
});

describe('Z15 ocjena u traki', () => {
  it('ocjena se ispise samo kad je poznata; `null` je skriva', () => {
    const doc = dom(zaglavlje(read('rad/index.html')));
    setSiteChromeScore(doc, 71);
    const cell = doc.querySelector<HTMLElement>('[data-site-chrome-score]')!;
    expect(cell.hidden).toBe(false);
    expect(cell.textContent).toBe('71');
    setSiteChromeScore(doc, null);
    expect(cell.hidden).toBe(true);
    expect(cell.textContent).toBe('');
  });

  it('bez trake je no-op, pa kokpit ne mora znati na kojoj je ruti', () => {
    dom('<main></main>');
    expect(() => setSiteChromeScore(document, 71)).not.toThrow();
  });
});

/**
 * F8: MJEDENA PLOCICA NOSI "FPZG · Dipl.", IZ PECENOG INDEKSA.
 *
 * Tri stvari se mjere odvojeno, jer padaju iz razlicitih razloga:
 *   1. INDEKS je pecen, i pecena vrijednost odgovara svjezem izracunu (to cuva `tests/site-stats.test.ts`);
 *      ovdje se tvrdi samo da indeks NOSI kljuceve koje plocica cita.
 *   2. NATPIS je cista funkcija nad zapisom pohrane, pa se pokriva bez DOM-a i bez pohrane.
 *   3. MARKUP nosi zamjenski natpis staticki, jer stranica bez JavaScripta pohranu ne cita.
 */
describe('F8 plocica profila: kratica iz pecenog indeksa', () => {
  afterEach(() => { localStorage.clear(); disposeSiteChrome(document); });

  const STATS = JSON.parse(read('data/coverage/site-stats.json')) as {
    units: Record<string, { kratica: string }>;
    workTypes: Record<string, string>;
  };

  it('peceni indeks nosi jedinice i razine koje plocica cita', () => {
    // SENTINEL: bez ovoga bi svaka tvrdnja nize prolazila nad praznim indeksom.
    expect(Object.keys(STATS.units).length).toBeGreaterThan(100);
    expect(STATS.units.fpzg?.kratica).toBe('FPZG');
    // Kratice razina su doslovno one iz naloga F8; kljuc je POHRANJENI identifikator (F15).
    expect(STATS.workTypes).toEqual({
      seminar: 'Sem.', final: 'Zavr.', graduate: 'Dipl.', specialist: 'Spec.', doctoral: 'Dokt.',
    });
  });

  it('pravilo izvodjenja kratice je deterministicko i zapisano, ne pogodjeno', () => {
    // Akronim (najvise sest slova) ide u verzal; ime ide u veliko pocetno slovo.
    expect(unitKratica('fpzg')).toBe('FPZG');
    expect(unitKratica('pmf')).toBe('PMF');
    expect(unitKratica('sois-ft')).toBe('SOIS-FT');
    expect(unitKratica('algebra')).toBe('Algebra');
    expect(unitKratica('matematika')).toBe('Matematika');
    // Pravilo mora stajati U KODU, jer izvedena vrijednost nije tvrdnja s izvorom (CLAUDE.md).
    const izvor = read('src/coverage/site-stats.ts');
    expect(izvor).toContain('DETERMINISTICKI IZVEDENA, NE VERIFICIRANA TVRDNJA');
    // Svaka pecena kratica se mora dati REPRODUCIRATI istim pravilom; inace je negdje prepisana.
    for (const [unitId, unit] of Object.entries(STATS.units)) {
      expect(unit.kratica, unitId).toBe(unitKratica(unitId));
    }
  });

  it('poznat unit + workType daje "FPZG · Dipl."', () => {
    expect(siteChromePlateLabel({ unit: 'fpzg', workType: 'graduate' })).toBe('FPZG · Dipl.');
    expect(siteChromePlateLabel({ unit: 'pmf', workType: 'doctoral' })).toBe('PMF · Dokt.');
  });

  it('bez preferenci, s nepoznatim unitom i s pokvarenim zapisom daje zamjenski natpis', () => {
    expect(siteChromePlateLabel(null)).toBe(SITE_CHROME_PLATE_EMPTY);
    expect(siteChromePlateLabel({})).toBe(SITE_CHROME_PLATE_EMPTY);
    // NEPOZNAT UNIT NE BACA I NE POGADJA: stara pohrana ili rucno uredjen `localStorage`.
    expect(() => siteChromePlateLabel({ unit: 'ne-postoji', workType: 'graduate' })).not.toThrow();
    expect(siteChromePlateLabel({ unit: 'ne-postoji', workType: 'graduate' })).toBe(SITE_CHROME_PLATE_EMPTY);
    // Zapis koji nije objekt, i polja koja nisu tekst (JSON iz tudje ruke).
    expect(siteChromePlateLabel('fpzg')).toBe(SITE_CHROME_PLATE_EMPTY);
    expect(siteChromePlateLabel({ unit: 7, workType: 'graduate' })).toBe(SITE_CHROME_PLATE_EMPTY);
  });

  it('razina bez kratice daje SAMO kraticu ustanove, ne poluprazno "FPZG · "', () => {
    // `article` i `project` nisu razine studija, pa kratice nemaju (site-stats.ts).
    expect(siteChromePlateLabel({ unit: 'fpzg', workType: 'article' })).toBe('FPZG');
    expect(siteChromePlateLabel({ unit: 'fpzg' })).toBe('FPZG');
    expect(siteChromePlateLabel({ unit: 'fpzg', workType: 'nepoznato' })).toBe('FPZG');
  });

  it('montaza upise natpis iz pohrane, a odabir profila je dostupna kontrola', () => {
    localStorage.setItem('lekta.preferences.v2', JSON.stringify({ unit: 'fpzg', workType: 'graduate' }));
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const plate = doc.querySelector<HTMLElement>('[data-site-chrome-profile]')!;
    expect(plate.textContent).toContain('FPZG · Dipl.');
    expect(plate.getAttribute('aria-disabled')).toBeNull();
    expect(plate.getAttribute('title')).toBeNull();
    expect(plate.getAttribute('aria-haspopup')).toBe('dialog');
    expect(plate.getAttribute('aria-expanded')).toBe('false');
  });

  it('bez pohrane montaza ostavlja zamjenski natpis, ne prazan gumb', () => {
    localStorage.clear();
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const slot = doc.querySelector<HTMLElement>('[data-site-chrome-profile-label]')!;
    expect(slot.textContent).toBe(SITE_CHROME_PLATE_EMPTY);
  });

  it.each(STRANICE)('%s: plocica nosi mjesto za natpis i staticki "Odaberi profil"', (rel) => {
    const header = zaglavlje(read(rel));
    expect(header).toContain('<span data-site-chrome-profile-label>Odaberi profil</span>');
    // Stari prepisan natpis "Profil" ne smije ostati uz novi (Z15 pravilo: uklonjeno, ne oboje).
    expect(header).not.toContain('aria-hidden="true"></span>Profil</button>');
  });

  it('MUTACIJA: prepisan natpis u markupu i prazan indeks oba padaju', () => {
    const header = zaglavlje(read('alati.html'));
    // BASELINE.
    expect(header).toContain('<span data-site-chrome-profile-label>Odaberi profil</span>');
    expect(siteChromePlateLabel({ unit: 'fpzg', workType: 'graduate' })).toBe('FPZG · Dipl.');

    // Prepisan natpis: montaza ga ne bi imala gdje upisati, pa bi plocica lagala o profilu.
    const prepisan = header.replace('<span data-site-chrome-profile-label>Odaberi profil</span>', 'FPZG · Dipl.');
    expect(prepisan, 'podmetanje se nije primilo; provjeri oznaku plocice').not.toBe(header);
    const doc = dom(prepisan);
    localStorage.setItem('lekta.preferences.v2', JSON.stringify({ unit: 'pmf', workType: 'doctoral' }));
    mountSiteChrome(doc);
    expect(doc.querySelector('[data-site-chrome-profile-label]'), 'mutacija nije uklonila mjesto').toBeNull();
    expect(doc.querySelector<HTMLElement>('[data-site-chrome-profile]')!.textContent)
      .not.toContain('PMF · Dokt.');
    disposeSiteChrome(doc);

    // Prazan indeks: natpis pada na zamjenski, ne na pogodjenu kraticu iz `unitId`-a.
    expect(siteChromePlateLabel({ unit: 'nema-ga-u-indeksu' })).toBe(SITE_CHROME_PLATE_EMPTY);
    expect(siteChromePlateLabel({ unit: 'nema-ga-u-indeksu' })).not.toBe('Nema-Ga-U-Indeksu');
  });

  it('plocica cita MALI pecen indeks (ne cijeli site-stats.json), iz ISTOG izracuna kao traka s brojkama', () => {
    // Bez ove tvrdnje bi plocica mogla dobiti drugi (zivi) izvor kratica, dakle drugi izvor istine.
    // Krug popravka 2026-09-23: traka je uvozila `site-stats.json` (s nazivom svake jedinice, F16),
    // sto ju je gurnulo na 8001 B gzip, 191 B ispod granice (`tests/route-shell-budget.test.ts`).
    // Sada uvozi mali `unit-kratice.json`, bez `naziv` polja, pecen istim generatorom.
    const chrome = read('src/shared/site-chrome.ts');
    const strip = read('src/routes/shared/site-stats-strip.ts');
    const generator = read('scripts/gen-site-stats.mts');
    expect(chrome).toContain("data/coverage/unit-kratice.json'");
    expect(chrome, 'traka vise ne smije uvoziti puni JSON s nazivima').not.toContain("data/coverage/site-stats.json'");
    expect(strip).toContain("data/coverage/site-stats.json'");
    expect(generator, 'oba artefakta pece ISTA skripta').toContain('unit-kratice.json');
    expect(generator).toContain('site-stats.json');
    expect(chrome, 'traka ne smije vuci registar profila').not.toContain('profile-registry');
    expect(chrome, 'traka ne smije vuci katalog').not.toContain('catalog-loader');
  });
});

describe('Z15 brojke mobilnog lista dolaze IZ IZVORA', () => {
  it('najniza cijena se IZVODI iz `src/report/pricing.ts`, ne prepisuje', () => {
    const najniza = Math.min(...WORK_TYPE_ORDER.map((w) => WORK_TYPE_TIERS[w].priceEur));
    expect(siteChromeLowestPrice()).toBe(`od ${formatEurAmount(najniza)} €`);
    // KONTROLA SMJERA: predlozak crta "od 4,99 €", a to nije iznos iz cjenika. Da je natpis
    // prepisan iz predloska, ova tvrdnja bi pala, i zato stoji.
    expect(siteChromeLowestPrice()).not.toBe('od 4,99 €');
  });

  it('broj alata se IZVODI iz javnog direktorija, bez samog rasadnika', () => {
    expect(siteChromeToolCount()).toBeGreaterThan(0);
    const direktorij = JSON.parse(read('src/routes/shared/public-route-directory.json')) as {
      groups: Array<{ id: string; destinations: Array<{ id: string; release: string }> }>;
    };
    const skupina = direktorij.groups.find((g) => g.id === 'free-tools')!;
    const ocekivano = skupina.destinations.filter((d) => d.release === 'core' && d.id !== 'tools').length;
    expect(siteChromeToolCount()).toBe(ocekivano);
  });

  it('montaza puni napomene lista, i nijedna ne ostaje prazna bez razloga', () => {
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const cijena = doc.querySelector<HTMLElement>('[data-site-chrome-note="price"]')!;
    const alati = doc.querySelector<HTMLElement>('[data-site-chrome-note="tools"]')!;
    const profili = doc.querySelector<HTMLElement>('[data-site-chrome-note="profiles"]')!;
    expect(cijena.textContent).toBe(siteChromeLowestPrice());
    expect(alati.textContent).toBe(`${siteChromeToolCount()} alata`);
    expect(profili.textContent).toMatch(/^[0-9.]+ profil/);
    disposeSiteChrome(doc);
  });

  it('napomena o radovima IZOSTAJE kad je pohrana prazna, umjesto da tvrdi nulu iz zraka', () => {
    localStorage.clear();
    const doc = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(doc);
    const radovi = doc.querySelector<HTMLElement>('[data-site-chrome-note="work"]')!;
    expect(radovi.hidden).toBe(true);
    expect(radovi.textContent).toBe('');
    disposeSiteChrome(doc);

    localStorage.setItem('lekta.history.v2', JSON.stringify([{ a: 1 }, { a: 2 }]));
    const drugi = dom(zaglavlje(read('alati.html')));
    mountSiteChrome(drugi);
    expect(drugi.querySelector<HTMLElement>('[data-site-chrome-note="work"]')!.textContent).toBe('2 rada');
    localStorage.clear();
    disposeSiteChrome(drugi);
  });
});

describe('Z15 podnozje: pravni minimum', () => {
  const S_PODNOZJEM = S_PRAVNIM_MINIMUMOM;

  it.each(S_PODNOZJEM)('%s nosi cetiri pravne poveznice, "Sve pravno" i jednu recenicu', (rel) => {
    const foot = podnozje(read(rel));
    const poveznice = [...foot.matchAll(/<a class="legal-open" data-legal="([^"]+)" href="([^"]+)">([^<]+)<\/a>/g)];
    expect(poveznice.map((m) => m[1])).toEqual(['privacy', 'terms', 'processing', 'cookies']);
    expect(foot).toContain('Sve pravno');
    expect(foot).toContain('Automatska provjera je lokalna');
    expect(foot).toContain('Nije provjera plagijata ni službena potvrda fakulteta');
    // T86 (kriterij 6 T81): podnozje kaze da se tijekom besplatne bete nista ne naplacuje.
    expect(foot).toContain(BETA_FOOTER_NOTE);
    // JEDNA recenica, ne odlomak: podnozje nije mjesto za odricanje od odgovornosti u cijelosti.
    expect((foot.match(/<p class="site-footer__nota">/g) ?? []).length).toBe(1);
  });

  it('MUTACIJA: izbacena pravna poveznica i izgubljeno "Sve pravno" padaju', () => {
    const foot = podnozje(read('index.html'));
    const bezKolacica = foot.replace(/<a class="legal-open" data-legal="cookies"[^>]*>[^<]*<\/a>\n?/, '');
    expect(bezKolacica).not.toBe(foot);
    expect([...bezKolacica.matchAll(/data-legal="([^"]+)"/g)].map((m) => m[1])).not.toContain('cookies');
    const bezSvega = foot.replace('Sve pravno', 'Pravno');
    expect(bezSvega).not.toBe(foot);
    // BASELINE.
    expect(foot).toContain('Sve pravno');
    expect([...foot.matchAll(/data-legal="([^"]+)"/g)].map((m) => m[1])).toContain('cookies');
  });

  /**
   * F6: "Sve pravno" VODI NA STRANICU KOJA POSTOJI.
   *
   * Odluka 2026-09-23 (docs/agents/orchestrator-backlog.md, Track F): do Z20 poveznica vodi na
   * `/privatnost.html`, jer indeks `/pravno/` jos nije stvoren. Tvrdnja zato nije "href je ovaj
   * tekst" nego "odrediste je medju stranicama koje generator STVARNO pece": prvo je prepisana
   * vrijednost, drugo je mjera. Do 2026-09-23 je odrediste bilo `/uvjeti-koristenja.html`, isto
   * tako generirana stranica; promijenjena je odlukom, ne kvarom.
   */
  const GENERIRANI_SLUGOVI = Object.values(legalDocuments()).map((doc) => doc.slug);
  const GENERIRANA_ODREDISTA = GENERIRANI_SLUGOVI.map((slug) => `/${slug}.html`);

  it('generator pravnih stranica NABRAJA "privatnost", pa odrediste nije obecanje', () => {
    expect(GENERIRANI_SLUGOVI).toContain('privatnost');
    // Popis se cita iz `legalDocuments()`, a generator mora pisati BAS te slugove: bez ove dvije
    // tvrdnje bi gard mjerio modul koji skripta ne koristi, dakle ne bi mjerio nista o `dist/`.
    const generator = read('scripts/generate-legal-pages.mjs');
    expect(generator).toContain('legal.legalDocuments(');
    expect(generator).toContain('`${doc.slug}.html`');
  });

  it.each(S_PRAVNIM_MINIMUMOM)('%s: "Sve pravno" vodi na /privatnost.html i najavljuje Z20 indeks', (rel) => {
    const foot = podnozje(read(rel));
    expect(svePravnoOdrediste(foot)).toBe('/privatnost.html');
    expect(GENERIRANA_ODREDISTA, 'odrediste nije medju pecenim pravnim stranicama')
      .toContain(svePravnoOdrediste(foot));
    // Privremenost mora stajati U MARKUPU, inace je sljedeca sesija cita kao konacnu odluku.
    expect(foot, `${rel} ne najavljuje Z20 indeks`).toContain('Z20');
    expect(foot).toContain('/pravno/');
  });

  it('MUTACIJA: odrediste koje generator ne pece pada, a izgubljena najava Z20 takodjer', () => {
    const foot = podnozje(read('index.html'));
    // BASELINE: neizmijenjeno podnozje je cisto, inace tvrdnje ispod nista ne dokazuju.
    expect(svePravnoOdrediste(foot)).toBe('/privatnost.html');
    expect(GENERIRANA_ODREDISTA).toContain('/privatnost.html');

    // Z20 indeks JOS NE POSTOJI: da ga netko upise prije nego ga generator pece, gard pada.
    const naIndeks = foot.replace('href="/privatnost.html">Sve pravno', 'href="/pravno/">Sve pravno');
    expect(naIndeks, 'podmetanje se nije primilo; provjeri oznaku poveznice').not.toBe(foot);
    expect(GENERIRANA_ODREDISTA).not.toContain(svePravnoOdrediste(naIndeks));

    // Vracanje na staro odrediste je i dalje VALJANO (i ono je generirano), pa ovaj gard ne bi pao
    // na njemu; ono sto pada je tvrdnja o dogovorenom odredistu, i zato stoji doslovno gore.
    const staro = foot.replace('href="/privatnost.html">Sve pravno', 'href="/uvjeti-koristenja.html">Sve pravno');
    expect(GENERIRANA_ODREDISTA).toContain(svePravnoOdrediste(staro));
    expect(svePravnoOdrediste(staro)).not.toBe('/privatnost.html');

    const bezNajave = foot.split('Z20').join('Z-dvadeset');
    expect(bezNajave).not.toBe(foot);
    expect(bezNajave).not.toContain('Z20');
  });

  it('`/rad/` zadrzava "Postavke privatnosti", jer privola se mora dati promijeniti', () => {
    expect(podnozje(read('rad/index.html'))).toContain('id="privacySettingsBtn"');
  });

  /**
   * PODJELA JE IMENOVANA, NE PREBROJANA (Z15 drugi krug). Ulaz, `/rad/` i pojedinacni alati
   * ostaju s pravnim minimumom; puno podnozje nose samo imenovane stranice, i svaka stranica s
   * trakom nosi TOCNO JEDNO od dva podnozja.
   */
  it('ulaz, `/rad/` i pojedinacni alati ostaju s pravnim minimumom; puno nose samo imenovane', () => {
    for (const rel of ['index.html', 'rad/index.html', 'citat.html', 'izjava.html', 'kartice.html', 'literatura.html', 'naslovnica.html']) {
      expect(S_PRAVNIM_MINIMUMOM, rel).toContain(rel);
    }
    for (const rel of STRANICE) {
      const html = read(rel);
      const legal = (html.match(/data-site-footer="legal"/g) ?? []).length;
      const full = (html.match(/data-site-footer="full"/g) ?? []).length;
      const ocekujePuno = (PUNO_PODNOZJE as readonly string[]).includes(rel);
      expect([legal, full], rel).toEqual(ocekujePuno ? [0, 1] : [1, 0]);
    }
    // Obecanje iz prvog kruga je ispunjeno, pa TODO ne smije ostati kao lazna najava.
    expect(read('saznaj-vise/index.html')).not.toContain('TODO (Z15, drugi krug)');
  });
});

/**
 * PUNO PODNOZJE (Z15, DRUGI KRUG).
 *
 * Copy se ne prepisuje u test: citac `footerCopyFromTemplate` ga vadi iz PREDLOSKA
 * (`design/templates/chrome/Chrome.dc.html`, prizor 05), a isti citac cita stranicu. Svaka
 * tvrdnja ima mutaciju u `tests/gate-mutations.test.ts` (id `z15b/...`) i baseline ovdje.
 */
describe('Z15 drugi krug: puno podnozje', () => {
  const PREDLOZAK = footerCopyFromTemplate(read('design/templates/chrome/Chrome.dc.html'));

  it('citac predloska stvarno cita prizor 05, ne prazninu', () => {
    // SENTINEL: bez ovoga bi prazan predlozak i prazno podnozje bili "jednaki".
    expect(PREDLOZAK).not.toBeNull();
    expect(PREDLOZAK!.stupci.map((c) => c.naziv)).toEqual(['Proizvod', 'Pribor', 'Pravno']);
    expect(PREDLOZAK!.stupci.flatMap((c) => c.stavke)).toHaveLength(19);
    // T86: peta granica je recenica besplatne bete (predlozak i obje stranice).
    expect(PREDLOZAK!.granice).toHaveLength(5);
    expect(PREDLOZAK!.granice).toContain(BETA_FOOTER_NOTE);
    expect(PREDLOZAK!.moto).toContain('Mjeri, ne piše.');
  });

  it.each(PUNO_PODNOZJE)('%s: kolofon od cetiri stupca, copy doslovno iz predloska, 01 do 19', (rel) => {
    expect(fullFooterProblems(fullFooterBlock(read(rel)), PREDLOZAK)).toEqual([]);
  });

  it('isti blok na obje stranice (jedan izvor, dvije kopije koje se ne smiju raziciti)', () => {
    const [prva, druga] = PUNO_PODNOZJE.map((rel) => fullFooterBlock(read(rel)));
    expect(prva).not.toBeNull();
    expect(prva).toBe(druga);
  });

  it('kolofon je u auto-fit stupcima, ne u fiksnoj mrezi', () => {
    const css = bezKomentara(read('src/shared/site-chrome.css'));
    expect(css).toMatch(/\.site-footer__kolofon \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 200px\), 1fr\)\);/);
  });

  /** Poznata odredista: javni direktorij, odredista trake i pravne stranice koje generator pece. */
  const POZNATE = new Set<string>([
    ...releasedPublicRouteGroups.flatMap((g) => g.destinations.map((d) => d.href)),
    ...SITE_CHROME_DESTINATIONS.map((d) => d.href),
    ...Object.values(legalDocuments()).map((d) => `/${d.slug}.html`),
  ]);

  it.each(PUNO_PODNOZJE)('%s: svaka poveznica vodi na postojecu stranicu ili na kontakt iz konfiguracije', (rel) => {
    expect(footerLinkProblems(fullFooterBlock(read(rel)), POZNATE, DEFAULT_PRODUCTION_CONFIG.contactEmail)).toEqual([]);
  });

  it('pravni stupac nabraja SVIH sedam pravnih dokumenata koje generator pece, plus kontakt', () => {
    const foot = fullFooterBlock(read('alati.html'))!;
    const pravno = foot.slice(foot.indexOf('aria-label="Pravno"'));
    for (const doc of Object.values(legalDocuments())) {
      expect(pravno, doc.slug).toContain(`href="/${doc.slug}.html"`);
    }
    expect(pravno).toContain(`href="mailto:${DEFAULT_PRODUCTION_CONFIG.contactEmail}"`);
  });

  it('"Stanje stola" cita pecen site-stats.json i povijest kroz siguran omotac', () => {
    const baked = JSON.parse(read('data/coverage/site-stats.json')) as { profiles: number; rulesVersion: string | null; sourcesCheckedAt: string | null };
    expect(deskStateSourceProblems(read('src/shared/site-footer-full.ts'), baked)).toEqual([]);
    // Isti uvoz koji modul cita, ne druga kopija: vrijednosti su jednake pecenima.
    expect(SITE_STATS_DESK).toEqual({ profiles: baked.profiles, rulesVersion: baked.rulesVersion, sourcesCheckedAt: baked.sourcesCheckedAt });
    // SENTINEL: pecene vrijednosti nisu prazne, inace bi redak "Pravila" bio samo broj profila.
    expect(baked.rulesVersion).toMatch(/^[0-9a-f]{7}$/);
    expect(baked.sourcesCheckedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('retci "Stanja stola": zadnji rad BEZ ocjene, verzija pravila s profilima, datum izvora', () => {
    expect(deskLastWork([{ fileName: 'diplomski-rad-final-v3.docx', score: 70.6 }, { fileName: 'stari.docx', score: 12 }]))
      // Zapis ne kaze ima li profil sluzbena pravila, pa broj ovdje ne smije stajati ni zaokruzen ni sirov.
      .toBe('diplomski-rad-final-v3.docx');
    expect(deskLastWork([{ fileName: 'bez-ocjene.docx' }])).toBe('bez-ocjene.docx');
    expect(deskRules({ profiles: 407, rulesVersion: '8ce3bee', sourcesCheckedAt: null })).toBe('407 profila');
    expect(deskRulesVersion({ profiles: 407, rulesVersion: '8ce3bee', sourcesCheckedAt: null })).toBe('v8ce3bee');
    expect(deskRules({ profiles: 401, rulesVersion: null, sourcesCheckedAt: null })).toBe('401 profil');
    expect(deskSources({ profiles: 1, rulesVersion: null, sourcesCheckedAt: '2026-08-24' })).toBe('24. 8. 2026.');
  });

  it('D-10: hash gradnje nije u vidljivom tekstu (samo u title/data-verzija) i oznake su bez dvotocke', () => {
    for (const stranica of ['alati.html', 'saznaj-vise/index.html']) {
      localStorage.clear();
      const doc = dom(fullFooterBlock(read(stranica))!);
      const footer = doc.querySelector<HTMLElement>('[data-site-footer="full"]')!;
      fillDeskState(footer, null, { profiles: 423, rulesVersion: '053d8c1', sourcesCheckedAt: '2026-08-24' });
      const blok = footer.querySelector<HTMLElement>('[data-site-footer-stanje]')!;
      expect(blok.textContent, stranica).not.toContain('053d8c1');
      expect(footer.querySelector('[data-site-footer-stat="pravila"]')!.textContent).toBe('423 profila');
      expect((footer.querySelector('[data-site-footer-stat="pravila"]') as HTMLElement).title).toContain('v053d8c1');
      expect((footer.querySelector('[data-site-footer-stat="pravila"]') as HTMLElement).dataset.verzija).toBe('v053d8c1');
      const oznake = [...blok.querySelectorAll('dt')].map((dt) => dt.textContent);
      expect(oznake, stranica).toEqual(['Zadnji rad', 'Pravila', 'Zadnja provjera izvora']);
    }
    expect(deskLabel('Zadnja provjera izvora:')).toBe('Zadnja provjera izvora');
    expect(deskLabel('Pravila')).toBe('Pravila');
  });

  it('BEZ ZAPISA redak to kaze istinito, i pokvaren zapis ne izmislja rad', () => {
    for (const zapis of [null, undefined, [], {}, 'x', [null], [{ score: 50 }], [{ fileName: '  ', score: 50 }]]) {
      expect(deskLastWork(zapis), JSON.stringify(zapis) ?? 'undefined').toBe(DESK_NO_WORK);
    }
    expect(deskSources({ profiles: 1, rulesVersion: null, sourcesCheckedAt: null })).toBe('datum provjere nije zabilježen');
  });

  it('montaza upise "Stanje stola" iz pohrane i otkrije blok; bez JS-a blok ostaje skriven', () => {
    localStorage.clear();
    const foot = fullFooterBlock(read('saznaj-vise/index.html'))!;
    const doc = dom(foot);
    const footer = doc.querySelector<HTMLElement>('[data-site-footer="full"]')!;
    const blok = footer.querySelector<HTMLElement>('[data-site-footer-stanje]')!;
    // BASELINE: staticki markup je skriven (bez JavaScripta nema tvrdnje).
    expect(blok.hidden).toBe(true);
    const kontroler = new AbortController();
    mountFullFooter(footer, kontroler.signal);
    expect(blok.hidden).toBe(false);
    expect(footer.querySelector('[data-site-footer-stat="rad"]')!.textContent).toBe(DESK_NO_WORK);
    expect(footer.querySelector('[data-site-footer-stat="pravila"]')!.textContent).toBe(deskRules(SITE_STATS_DESK));
    expect(footer.querySelector('[data-site-footer-stat="izvori"]')!.textContent).toBe(deskSources(SITE_STATS_DESK));
    kontroler.abort();

    localStorage.setItem('lekta.history.v2', JSON.stringify([{ fileName: 'zavrsni.docx', score: 83 }]));
    const drugi = dom(foot);
    const f2 = drugi.querySelector<HTMLElement>('[data-site-footer="full"]')!;
    fillDeskState(f2, JSON.parse(localStorage.getItem('lekta.history.v2')!));
    expect(f2.querySelector('[data-site-footer-stat="rad"]')!.textContent).toBe('zavrsni.docx');
    localStorage.clear();
  });

  it('traka LIJENO ucita podnozje samo kad ga stranica nosi, i ono se stvarno upise', async () => {
    localStorage.clear();
    const html = read('saznaj-vise/index.html');
    const doc = dom(`${zaglavlje(html)}${fullFooterBlock(html)!}`, kanonskaOd('saznaj-vise/index.html'));
    mountSiteChrome(doc);
    await import('../src/shared/site-footer-full');
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelector<HTMLElement>('[data-site-footer-stanje]')!.hidden).toBe(false);
    disposeSiteChrome(doc);
  });

  it('redak lampe prati STVARNU temu, i mijenja se kad se tema promijeni', async () => {
    const doc = dom(fullFooterBlock(read('alati.html'))!);
    doc.documentElement.dataset.theme = 'dark';
    const footer = doc.querySelector<HTMLElement>('[data-site-footer="full"]')!;
    const kontroler = new AbortController();
    mountFullFooter(footer, kontroler.signal);
    const redak = footer.querySelector('[data-site-footer-lampa]')!;
    expect(redak.textContent).toBe('Radna lampa upaljena');
    doc.documentElement.dataset.theme = 'light';
    await new Promise((r) => setTimeout(r, 0));
    expect(lampLine(doc)).toBe('Danje svjetlo');
    expect(redak.textContent).toBe('Danje svjetlo');
    kontroler.abort();
  });
});

/**
 * POTPIS KOJI SE PUNI TINTOM. `IntersectionObserver` u happy-domu ne okida, pa se podmece
 * promatrac koji test sam pokrene; tvrdi se PRAG (.5), `.motion-offscreen` izvan pogleda (Z31) i
 * da je pod prigusenim pokretom potpis ODMAH popunjen.
 */
describe('Z15 drugi krug: potpis se puni tintom', () => {
  type Unos = { isIntersecting: boolean; intersectionRatio: number };
  let okini: ((unosi: Unos[]) => void) | null = null;
  let pragovi: number[] = [];
  const izvorni = window.IntersectionObserver;

  beforeEach(() => {
    okini = null;
    pragovi = [];
    class Lazni {
      constructor(cb: (unosi: Unos[]) => void, opcije?: { threshold?: number | number[] }) {
        okini = cb;
        pragovi = ([] as number[]).concat(opcije?.threshold ?? []);
      }
      observe(): void {}
      disconnect(): void {}
    }
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = Lazni;
  });
  afterEach(() => {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = izvorni;
  });

  const potpisIz = (doc: Document): HTMLElement => doc.querySelector<HTMLElement>('[data-site-footer-potpis]')!;

  it('tinta dolazi TEK kad je pola potpisa u pogledu; izvan pogleda potpis nosi .motion-offscreen', () => {
    const doc = dom(fullFooterBlock(read('alati.html'))!);
    const potpis = potpisIz(doc);
    const kontroler = new AbortController();
    wireInkSignature(potpis, kontroler.signal);
    expect(pragovi).toContain(0.5);
    expect(potpis.classList.contains(INK_CLASS)).toBe(false);
    okini!([{ isIntersecting: false, intersectionRatio: 0 }]);
    expect(potpis.classList.contains('motion-offscreen')).toBe(true);
    okini!([{ isIntersecting: true, intersectionRatio: 0.3 }]);
    expect(potpis.classList.contains(INK_CLASS), 'tinta na 30% vidljivosti').toBe(false);
    expect(potpis.classList.contains('motion-offscreen')).toBe(false);
    okini!([{ isIntersecting: true, intersectionRatio: 0.5 }]);
    expect(potpis.classList.contains(INK_CLASS)).toBe(true);
    kontroler.abort();
  });

  it('pod prigusenim pokretom potpis je ODMAH popunjen, bez promatraca', () => {
    const doc = dom(fullFooterBlock(read('alati.html'))!);
    doc.documentElement.dataset.motion = 'reduce';
    const potpis = potpisIz(doc);
    wireInkSignature(potpis, new AbortController().signal);
    expect(potpis.classList.contains(INK_CLASS)).toBe(true);
    expect(okini, 'promatrac se ne smije ni stvoriti').toBeNull();
  });

  it('list: tinta ide kroz background-position (ne size/width), 1.4s, i pod reduced-motion je odmah puna', () => {
    // Gard je u `tests/helpers/site-footer-guards.ts`; mutacije `z15b/tinta-*` u gate-mutations.
    expect(inkSignatureCssProblems(read('src/shared/site-chrome.css'))).toEqual([]);
  });

  it('ponasanje: prag .5, .motion-offscreen, pod data-motion="reduce" odmah puno (isti gard kao mutacija)', () => {
    expect(inkObserverProblems(wireInkSignature, document, INK_CLASS)).toEqual([]);
  });
});

/**
 * KVACICA PUTUJE KROZ `transform` (Z15 drugi krug, Z31) I PO SIDRU NA ISTOJ STRANICI.
 */
describe('Z15 drugi krug: kvacica kroz transform i sidro', () => {
  afterEach(() => disposeSiteChrome(document));

  it('list i kod: transform .45s ease-spring, bez left i bez view-transition-name', () => {
    expect(markerMotionProblems(read('src/shared/site-chrome.css'), read('src/shared/site-chrome.ts'))).toEqual([]);
  });

  it('pomak se upisuje kao translateX, prvi put bez prijelaza, a `left` ostaje netaknut', () => {
    const doc = dom(zaglavlje(read('alati.html')), kanonskaOd('alati.html'));
    const chrome = doc.querySelector<HTMLElement>('[data-site-chrome]')!;
    const marker = doc.querySelector<HTMLElement>('[data-site-chrome-marker]')!;
    markActiveDestination(chrome, 'tools');
    expect(marker.style.transform).toMatch(/^translateX\(-?\d+px\)$/);
    expect(marker.style.left).toBe('');
    // Prvo postavljanje je ukinulo `transition: none` nakon skoka, pa sljedeci pomak putuje.
    expect(marker.style.transition).toBe('');
    expect(marker.dataset.siteChromeMarkerX).toBeDefined();
    markActiveDestination(chrome, null);
    expect(marker.dataset.siteChromeMarkerX, 'skrivena kvacica pri sljedecem prikazu opet skace').toBeUndefined();
  });

  it('dva prolaza: prvo postavljanje skace, drugi i treci pomak PUTUJU (bez transition: none i bez rasporeda)', () => {
    // Izravan signal (dnevnik upisa u stil lazne kvacice); mutacija `z15b/kvacica-ne-putuje`.
    expect(markerTravelProblems(placeSiteChromeMarker)).toEqual([]);
  });

  it('DOM: promjena sidra na /saznaj-vise/ ne gasi prijelaz; samo montiranje ga gasi', () => {
    const html = read('saznaj-vise/index.html');
    const doc = dom(zaglavlje(html), kanonskaOd('saznaj-vise/index.html'));
    const view = doc.defaultView!;
    view.location.hash = '#cjenik';
    const marker = doc.querySelector<HTMLElement>('[data-site-chrome-marker]')!;
    const mo = new view.MutationObserver(() => {});
    mo.observe(marker, { attributes: true, attributeFilter: ['style'], attributeOldValue: true });
    const stilovi = (): string[] => mo.takeRecords().map((r) => r.oldValue ?? '').concat(marker.getAttribute('style') ?? '');
    mountSiteChrome(doc);
    const montiranje = stilovi();
    expect(montiranje.some((st) => /transition:\s*none/.test(st)), `montiranje: ${JSON.stringify(montiranje)}`).toBe(true);
    view.location.hash = '#how';
    view.dispatchEvent(new Event('hashchange'));
    const pomak = stilovi();
    expect(marker.dataset.siteChromeMarkerFor).toBe('how');
    expect(pomak.some((st) => /transition/.test(st)), `pomak po sidru: ${JSON.stringify(pomak)}`).toBe(false);
    expect(marker.style.transform).toMatch(/^translateX\(-?\d+px\)$/);
    mo.disconnect();
    view.location.hash = '';
  });

  it('`/saznaj-vise/#cjenik` aktivira Cjenik, a promjena sidra PUTUJE kvacicu na istoj stranici', () => {
    const html = read('saznaj-vise/index.html');
    const doc = dom(zaglavlje(html), kanonskaOd('saznaj-vise/index.html'));
    const view = doc.defaultView!;
    view.location.hash = '#cjenik';
    mountSiteChrome(doc);
    const marker = doc.querySelector<HTMLElement>('[data-site-chrome-marker]')!;
    expect(marker.dataset.siteChromeMarkerFor).toBe('pricing');
    expect(doc.querySelector('[data-site-chrome-dests] [data-site-chrome-dest="pricing"]')!.getAttribute('aria-current')).toBe('page');
    view.location.hash = '#how';
    view.dispatchEvent(new Event('hashchange'));
    expect(marker.dataset.siteChromeMarkerFor).toBe('how');
    expect([...doc.querySelectorAll('[data-site-chrome-dests] [aria-current]')].map((a) => a.getAttribute('data-site-chrome-dest'))).toEqual(['how']);
    // Nepoznato sidro vraca ZADANO odrediste stranice, ne ostavlja zadnje ni ne gasi kvacicu.
    view.location.hash = '#faq';
    view.dispatchEvent(new Event('hashchange'));
    expect(marker.dataset.siteChromeMarkerFor).toBe('how');
    view.location.hash = '';
  });

  it('MUTACIJA: sidro tudje stranice ne pomice kvacicu (#cjenik na /alati.html)', () => {
    const doc = dom(zaglavlje(read('alati.html')), kanonskaOd('alati.html'));
    doc.defaultView!.location.hash = '#cjenik';
    mountSiteChrome(doc);
    expect(doc.querySelector<HTMLElement>('[data-site-chrome-marker]')!.dataset.siteChromeMarkerFor).toBe('tools');
    doc.defaultView!.location.hash = '';
  });
});

/**
 * NEMA ZAMUCENJA POZADINE NA JAVNIM STRANICAMA (Z31), RATCHET. Traka nula; zatecena tri u
 * `page-app.css` (pozadina modala dvaput, traka nad analizatorom) su izvan opsega ovog kruga i
 * zapisana u F22; admin nije javna stranica.
 */
describe('Z15 drugi krug: nema backdrop-filter na javnim stranicama (ratchet)', () => {
  const DOPUSTENO: Readonly<Record<string, number>> = { 'src/shared/page-app.css': 3 };
  const JAVNI_LISTOVI = (): Array<{ ime: string; css: string }> => {
    const out: Array<{ ime: string; css: string }> = [];
    const hodaj = (dir: string): void => {
      for (const e of readdirSync(resolve(ROOT, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) { if (rel !== 'src/admin') hodaj(rel); continue; }
        if (e.name.endsWith('.css')) out.push({ ime: rel, css: read(rel) });
      }
    };
    hodaj('src');
    return out;
  };

  it('nijedan javni list ne dobiva novo zamucenje, a traka nema nijedno', () => {
    const listovi = JAVNI_LISTOVI();
    // SENTINEL: hodanje je stvarno nasli listove, ukljucivo traku.
    expect(listovi.length).toBeGreaterThan(10);
    expect(backdropFilterProblems(listovi, DOPUSTENO)).toEqual([]);
  });
});

/**
 * PILULA DOKUMENTA NA 1180px I KRATKI STEPPER (stavka 4). Brojke su izmjerene u Chromiumu i
 * zapisane uz pravilo u listu; strukturu cuva `shortStepperProblems`, a stvarnu sirinu
 * `tests/ux/workspace-viewports.spec.ts` (1180px, tanko stanje, barem 18 znakova imena).
 */
describe('Z15 drugi krug: pilula dokumenta i kratki stepper', () => {
  it('sredina je spremnik, stepper gubi natpise ispod izmjerene sirine, pilula ne izlazi iz sredine', () => {
    expect(shortStepperProblems(read('src/shared/site-chrome.css'))).toEqual([]);
  });
});

describe('Z15: stari markup i mrtva pravila su UKLONJENI, ne ostavljeni uz nove', () => {
  it('nijedna stranica ne nosi staru navigaciju', () => {
    for (const rel of STRANICE) {
      const html = read(rel);
      for (const stari of ['class="nav-links"', 'class="nav-tools"', 'class="mobile-nav"', 'class="intake-nav"', 'class="footer-inner"']) {
        expect(html, `${rel} i dalje nosi ${stari}`).not.toContain(stari);
      }
    }
  });

  it('dijeljeni listovi ne nose pravila stare navigacije', () => {
    for (const list of ['src/shared/page-chrome.css', 'src/shared/tool-page.css']) {
      const css = read(list).replace(/\/\*[\s\S]*?\*\//g, ' ');
      for (const selektor of ['.nav-links', '.nav-tools', '.mobile-nav', '.mobile-menu', '.footer-inner']) {
        expect(css, `${list} i dalje nosi ${selektor}`).not.toContain(selektor);
      }
    }
    const intake = read('src/routes/intake/intake.css').replace(/\/\*[\s\S]*?\*\//g, ' ');
    expect(intake).not.toContain('.intake-nav');
    expect(intake).not.toContain('.intake-footer');
  });

  it('`ui-boot.ts` vise ne ozicuje izbornik ni skrol trake, nego montira traku', () => {
    const boot = read('src/shared/ui-boot.ts');
    expect(boot).toContain('mountSiteChrome(document)');
    expect(boot).toContain("import './site-chrome.css'");
    for (const stari of ['setupMobileNav(', 'setupTopbarScroll(', 'setupNavTools(']) {
      expect(boot, `${stari} bi bio drugo zivo ozicenje istog gumba`).not.toContain(stari);
    }
  });

  /** Selektori koje traka vise ne koristi nigdje: stari .nav-rad blok radne povrsine (page-app.css),
   * stara marketinska navigacija (.nav-links/.mobile-nav/.mobile-menu) i staro podnozje
   * (.footer-bottom). Provjera je nad CSS-om bez komentara: komentar smije SPOMENUTI ime klase kao
   * povijesnu biljesku, pravilo ga smije definirati - ni jedno ni drugo ne smije PRAVILO ostaviti. */
  const MRTVI_SELEKTORI = ['.nav-links', '.mobile-nav', '.mobile-menu', '.footer-bottom', '.nav-rad', '.rad-doc'];

  it('dijeljeni listovi radne povrsine (page-app.css, premium.css) ne nose mrtve selektore', () => {
    for (const list of ['src/shared/page-app.css', 'src/shared/premium.css']) {
      const css = bezKomentara(read(list));
      for (const selektor of MRTVI_SELEKTORI) {
        expect(css, `${list} i dalje nosi ${selektor}`).not.toContain(selektor);
      }
    }
  });

  /**
   * INLINE `<style>` SVIH DEVET SADRZAJNIH STRANICA (dovrseno 2026-09-23).
   *
   * Do sad je gard pokrivao SAMO `alati.html`, jer je u krugu popravka Z15 F1 samo ona bila u
   * dopustenom popisu putanja; ostalih osam stranica je i dalje nosilo `.nav-links`,
   * `.mobile-nav` i `.mobile-menu` u inline listovima, a biljeska ovdje je to zvala F14
   * pitanjem vlasniku. Pravila su sad uklonjena i gard pokriva sve stranice, pa "uklonjeno, ne
   * ostavljeno uz novo" prestaje biti tvrdnja o jednoj datoteci.
   *
   * MJERI SE TIJELO `<style>`, NE CIJELA STRANICA, i komentari se prvo skidaju: mrtvo je
   * PRAVILO, a ime klase u komentaru smije ostati kao povijesna biljeska (isto pravilo koje
   * vrijedi za dijeljene listove gore).
   */
  const S_INLINE_STILOM = [
    'alati.html', 'citat.html', 'izjava.html', 'kartice.html', 'literatura.html',
    'naslovnica.html', 'citati-i-literatura.html', 'landing_usporedba.html',
    'landing_benchmark.html',
  ] as const;

  it.each(S_INLINE_STILOM)('%s: inline <style> ne nosi mrtve selektore', (rel) => {
    const blokovi = inlineStilovi(read(rel));
    // SENTINEL: stranica bez ijednog inline <style> bloka bi prolazila vakuumski.
    expect(blokovi.length, `${rel} nema inline <style>; gard bi bio prazan`).toBeGreaterThan(0);
    for (const selektor of MRTVI_SELEKTORI) {
      expect(blokovi.join('\n'), `${rel} i dalje nosi ${selektor}`).not.toContain(selektor);
    }
  });

  it('MUTACIJA: vraceno mrtvo pravilo pada, a isto ime u KOMENTARU ne', () => {
    const cista = read('citat.html');
    // BASELINE: neizmijenjena stranica je cista, inace obje tvrdnje ispod nista ne dokazuju.
    expect(inlineStilovi(cista).join('\n')).not.toContain('.mobile-nav');

    const vraceno = cista.replace('</style>', '.mobile-nav.open{background:#fff}\n</style>');
    expect(vraceno, 'podmetanje se nije primilo; provjeri zatvaranje <style>').not.toBe(cista);
    expect(inlineStilovi(vraceno).join('\n')).toContain('.mobile-nav');

    // Komentar koji ime SPOMINJE smije ostati: gard mjeri pravila, ne povijesne biljeske.
    const uKomentaru = cista.replace('</style>', '/* nekad je ovdje bio .mobile-nav blok */\n</style>');
    expect(uKomentaru).not.toBe(cista);
    expect(inlineStilovi(uKomentaru).join('\n')).not.toContain('.mobile-nav');
  });
});
