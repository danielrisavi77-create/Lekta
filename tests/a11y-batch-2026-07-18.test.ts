// @vitest-environment node
/**
 * Cuva a11y popravke iz auditnog batcha 2026-07-18 (18 nalaza, Hub/Naslovnica/Citat/Kartice/
 * Izjava/Literatura/dijeljena infrastruktura): WCAG kontrast (eyebrow, tp-badge), mobileNav
 * landmark + aria-current, themeBtn label-in-name, ARIA tab semantika (citat.html + generirane
 * SEO stranice), bulk-input label, statusEl aria-live potvrda kopiranja na svih 6 alata.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { pageStyles } from './helpers/page-styles';
import { danjeVrijednosti, razrijesiDanje } from './helpers/theme-palette';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const PAGES = [
  'index.html', 'alati.html', 'citat.html', 'kartice.html', 'naslovnica.html',
  'literatura.html', 'izjava.html', 'landing_usporedba.html', 'landing_benchmark.html',
];

/**
 * ULAZ `/` NEMA VISENAMJENSKU NAVIGACIJU (rez 2026-09-06, odluka vlasnika).
 *
 * Ekran ima jednu svrhu: ubaciti dokument. Otisli su izbornik od devet stavki, padajuci
 * "Alati", drugi CTA i mobilni hamburger; ostala su dva odredista i lampa. Zato `#mobileNav`
 * ondje vise ne postoji, a lampa je bez natpisa.
 *
 * Iznimka je UZA od stranice: `index.html` ispada SAMO iz ta dva pravila, a iz svih ostalih
 * (kontrast, aria-live, ARIA semantika) i dalje se mjeri kao i prije.
 */
const PAGES_S_IZBORNIKOM = PAGES.filter((p) => p !== 'index.html');

// --- WCAG 2.x kontrast: relativna luminancija + alpha blend nad poznatom pozadinom -----------

function hexToRgb(h: string): [number, number, number] {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function parseRgba(s: string): { rgb: [number, number, number]; a: number } {
  const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s]+([\d.]+))?\s*\)/);
  if (!m) return { rgb: hexToRgb(s), a: 1 };
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: m[4] !== undefined ? Number(m[4]) : 1 };
}
function blend(fgStr: string, bg: [number, number, number]): [number, number, number] {
  const fg = parseRgba(fgStr);
  return fg.rgb.map((c, i) => Math.round(fg.a * c + (1 - fg.a) * bg[i])) as [number, number, number];
}
function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(fgStr: string, bg: [number, number, number]): number {
  const fgRgb = blend(fgStr, bg);
  const [l1, l2] = [luminance(fgRgb), luminance(bg)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

// Tokeni iz design-system.css (dark = :root default, light = [data-theme="light"]).
const DARK = { desk: hexToRgb('#191512'), paper: hexToRgb('#F7F3E8') };
const LIGHT = { desk: hexToRgb('#DFD8C6'), paper: hexToRgb('#FDFBF3') };

/**
 * Vrijednost tokena CITANA IZ CSS-a, nikad prepisana u test.
 *
 * Do 2026-08-31 su tvrdnje ispod nosile doslovne vrijednosti (`#655C4B`, `rgba(237,231,220,.32)`).
 * Kad su se tokeni promijenili, testovi su ostali ZELENI jer su i dalje mjerili konstante kojih u
 * repozitoriju vise nema: gard je dokazivao nesto o mrtvom nizu, a ne o zivom tokenu. To je isti
 * razred kao "gard bez dokaza da grize" iz CLAUDE.md, samo tise, jer nista ne pada.
 */
function token(ime: string, tema: 'dark' | 'light'): string {
  // Svijetle grane su od 2026-11-29 preusmjeravanja na `--day-*`; cita se razrijesena vrijednost.
  const css = razrijesiDanje(read('src/shared/design-system.css'));
  const granica = css.indexOf('[data-theme="light"]');
  if (granica < 0) throw new Error('design-system.css nema [data-theme="light"] blok');
  const blok = tema === 'dark' ? css.slice(0, granica) : css.slice(granica);
  // Zadnja deklaracija u bloku pobjedjuje, kao u kaskadi.
  const svi = [...blok.matchAll(new RegExp(`--${ime}\\s*:\\s*([^;]+);`, 'g'))];
  if (!svi.length) throw new Error(`token --${ime} nije nadjen u temi ${tema}`);
  return svi[svi.length - 1][1].trim();
}

describe('WCAG kontrast: eyebrow (AUD a11y #1/#3/#5/#9)', () => {
  const css = read('src/shared/tool-page.css');

  it('tool-page.css .eyebrow (KS sloj) vise ne koristi --desk-faint', () => {
    const m = css.match(/\.eyebrow\{font-family:var\(--sans\);font-weight:600;letter-spacing:\.18em;color:var\((--[\w-]+)\)\}/);
    expect(m?.[1]).toBe('--desk-muted');
  });

  it('--desk-muted na --desk pozadini prolazi AA (>=4.5:1) u obje teme', () => {
    const tamna = token('desk-muted', 'dark');
    const svijetla = token('desk-muted', 'light');
    // Netrivijalnost: da citanje tokena ne vrati prazan niz koji bi se tiho ponasao kao crna.
    expect(tamna, 'tamni --desk-muted').toMatch(/^(#|rgba?\()/);
    expect(svijetla, 'svijetli --desk-muted').toMatch(/^(#|rgba?\()/);
    expect(contrast(tamna, DARK.desk), `tamna tema, ${tamna}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(svijetla, LIGHT.desk), `svijetla tema, ${svijetla}`).toBeGreaterThanOrEqual(4.5);
  });

  it('--desk-muted prolazi AA i na tamnijem --desk-2 (ondje je bio pad, ne na --desk)', () => {
    // Ovo je razlika koja je 2026-08-31 promakla: `#655C4B` je na `--desk` (#DFD8C6) davao 4,64:1
    // i prolazio, a na `--desk-2` (#D6CEB9) 4,20:1 i padao. Mjerodavna je TAMNIJA podloga.
    const svijetla = token('desk-muted', 'light');
    expect(contrast(svijetla, hexToRgb('#D6CEB9')), `svijetla tema na --desk-2, ${svijetla}`)
      .toBeGreaterThanOrEqual(4.5);
  });

  it('--desk-faint u tamnoj temi prolazi AA (podignut s .32 na .60)', () => {
    const tamna = token('desk-faint', 'dark');
    expect(contrast(tamna, DARK.desk), `tamna tema, ${tamna}`).toBeGreaterThanOrEqual(4.5);
  });

  /**
   * PREMISA OVE TVRDNJE SE PROMIJENILA 2026-09-01, pa je i tvrdnja obrnuta.
   *
   * Ranije je svijetli `--desk-faint` bio `#98917E` i NIJE prolazio AA (2,21:1), pa je gard umjesto
   * praga prikivao DOSEG (samo `index.html`). U meduvremenu je token zatamnjen jer je mjerenje iza
   * axeove slijepe tocke pokazalo 23 stvarna krsenja u svijetloj temi.
   *
   * PRVI POKUSAJ (#665D4D) BIO JE POLOVICAN i ovaj gard ga je uhvatio: prolazi na `--desk` (4,56)
   * ali PADA na `--desk-2` (4,13). Mjerodavna je TAMNIJA podloga, sto je vec zapisano uz
   * `--desk-muted` i sto sam pritom ponovio kao gresku. Vrijednost je zato izjednacena s
   * `--desk-muted`: na svijetloj podlozi AA jednostavno ne ostavlja prostora za zaseban "faint"
   * stupanj, i to je posljedica kontrasta, ne propust.
   */
  it('svijetli --desk-faint prolazi AA na OBJE svijetle podloge', () => {
    const svijetla = token('desk-faint', 'light');
    expect(svijetla, 'svijetli --desk-faint').toMatch(/^(#|rgba?\()/);
    expect(contrast(svijetla, LIGHT.desk), `na --desk, ${svijetla}`).toBeGreaterThanOrEqual(4.5);
    // Tamnija podloga je mjerodavna: ondje je prvi pokusaj pao.
    expect(contrast(svijetla, hexToRgb('#D6CEB9')), `na --desk-2, ${svijetla}`).toBeGreaterThanOrEqual(4.5);
  });
});

describe('WCAG kontrast: tp-badge (AUD a11y #2)', () => {
  const html = read('naslovnica.html');

  it('naslovnica.html .tp-badge tekst koristi --ok-on-soft/--red-on-soft tokene', () => {
    expect(html).toContain('.tp-badge.official{background:var(--ok-soft);color:var(--ok-on-soft)');
    expect(html).toContain('.tp-badge.derived{background:var(--brand-soft);color:var(--red-on-soft)');
  });

  it('--ok-on-soft/--red-on-soft na soft-blended papiru prolaze AA u obje teme', () => {
    const okSoft = 'rgba(30,127,79,.12)';
    const redSoftDark = 'rgba(196,55,46,.12)';
    const redSoftLight = 'rgba(196,55,46,.1)';
    const okBgDark = blend(okSoft, DARK.paper);
    const okBgLight = blend(okSoft, LIGHT.paper);
    const redBgDark = blend(redSoftDark, DARK.paper);
    const redBgLight = blend(redSoftLight, LIGHT.paper);
    expect(contrast('#176243', okBgDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#176243', okBgLight)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#A62B23', redBgDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#A62B23', redBgLight)).toBeGreaterThanOrEqual(4.5);
  });

  it('design-system.css definira --ok-on-soft i --red-on-soft', () => {
    const css = read('src/shared/design-system.css');
    expect(css).toContain('--ok-on-soft: #176243;');
    expect(css).toContain('--red-on-soft: #A62B23;');
  });
});

/**
 * MOBILNI IZBORNIK JE OD Z15 JEDAN LIST ZA CIJELI PROIZVOD (`src/shared/site-chrome.css` +
 * `site-chrome.ts`), pa markup nije vise `<div class="mobile-nav" role="navigation">` nego
 * `<nav class="site-chrome__sheet" id="mobileNav">`.
 *
 * TVRDNJA SE NIJE OSLABILA, nego preselila na novi element: `<nav>` JE navigacijska prekretnica
 * po HTML-u (pa `role="navigation"` na njemu ne treba), a IME je i dalje obvezno, jer stranica
 * nosi tri navigacije (traka, mobilni list, podnozje) i bez imena se citacu ekrana ne razlikuju.
 * Popis stranica je ISTI kao prije; strukturu trake mjeri `tests/site-chrome.test.ts`.
 */
describe('mobileNav landmark + aria-label (AUD a11y #4, markup Z15)', () => {
  /** Cista funkcija nad tekstom, pa se smije mutirati. */
  const listJeImenovanLandmark = (html: string): boolean =>
    /<nav class="site-chrome__sheet" id="mobileNav" aria-label="Mobilna navigacija">/.test(html);

  it.each(PAGES_S_IZBORNIKOM)('%s: #mobileNav je <nav> s aria-label', (page) => {
    expect(listJeImenovanLandmark(read(page))).toBe(true);
  });

  it('ulaz `/` nosi ISTI list, jer je traka od Z15 sustav, ne po stranici', () => {
    // Do Z15 je `index.html` bio iznimka (rez navigacije 2026-09-06 mu je uzeo hamburger). Traka
    // je sada jedna za sve rute, pa iznimka vise ne stoji.
    expect(listJeImenovanLandmark(read('index.html'))).toBe(true);
  });

  it('MUTACIJA: izgubljeno ime i list koji nije landmark oba padaju', () => {
    const html = read('alati.html');
    const bezImena = html.replace('<nav class="site-chrome__sheet" id="mobileNav" aria-label="Mobilna navigacija">',
      '<nav class="site-chrome__sheet" id="mobileNav">');
    expect(bezImena, 'podmetanje se nije primilo; provjeri oznaku lista').not.toBe(html);
    expect(listJeImenovanLandmark(bezImena)).toBe(false);
    const div = html.replace('<nav class="site-chrome__sheet" id="mobileNav"', '<div class="site-chrome__sheet" id="mobileNav"');
    expect(div).not.toBe(html);
    expect(listJeImenovanLandmark(div)).toBe(false);
    // BASELINE: neizmijenjena stranica je cista, inace bi obje tvrdnje bile vakuumske.
    expect(listJeImenovanLandmark(html)).toBe(true);
  });
});

describe('themeBtn label-in-name (AUD a11y #Izjava-2, WCAG 2.5.3)', () => {
  it('ulaz `/`: lampa je bez natpisa, pa 2.5.3 ne vrijedi, ali aria-label MORA postojati', () => {
    // Label-in-Name stiti glasovnu kontrolu kad gumb IMA vidljiv tekst: izgovoreno ime mora
    // pogoditi element. Na ulazu je lampa ikona bez natpisa, pa to pravilo po definiciji ne
    // vrijedi. Ono sto vrijedi UVIJEK jest da gumb bez teksta mora imati pristupacno ime,
    // inace je citacu ekrana bezimen. Tvrdnja se time NE gubi nego mijenja u onu koja ovdje
    // stvarno stiti korisnika.
    const html = read('index.html');
    const tag = html.match(/<button class="lampa-btn[^"]*" id="themeBtn"[^>]*>/)?.[0] ?? '';
    expect(tag, 'nema #themeBtn na ulazu').not.toBe('');
    expect(tag).toMatch(/aria-label="[^"]+"/);
    expect(html, 'lampa na ulazu nema natpis, pa ga ne smije ni glumiti').not.toContain('lampa-txt');
  });

  /**
   * ISTO OGRANICENJE VRIJEDI I ZA #displayBtn (Z6, panel "Prilagodi prikaz").
   *
   * Pitanje je bilo treba li gumb na ulazu dobiti vidljiv natpis. Ne treba, i razlog NIJE lampa
   * nego NAVIGACIJA ULAZA: odluka od 2026-09-06, zapisana u komentaru te navigacije u index.html,
   * kaze da `/` nosi samo dva odredista i kontrole bez natpisa, jer ekran ima jednu svrhu. Zabrana
   * klase `lampa-txt` u ovom listu je posljedica te odluke, ne tvrdnja o lampi kao takvoj, pa bi
   * natpis pod drugim imenom klase zaobisao gard a ne i odluku.
   *
   * Na `/rad/`, gdje navigacija natpise vec ima, isti gumb ih DOBIVA; ondje onda vrijedi i 2.5.3,
   * pa vidljivi tekst mora biti sadrzan u pristupacnom imenu.
   */
  /** Vidljivi natpisi gumba u navigaciji; cista funkcija, pa se smije mutirati. */
  const natpisiGumba = (html: string): string[] => (
    [...html.matchAll(/<button[^>]*class="lampa-btn[^"]*"[^>]*>([\s\S]*?)<\/button>/g)]
      .map((m) => m[1].replace(/<[^>]*>/g, '').trim())
      .filter((t) => t !== '')
  );

  it('ulaz `/`: #displayBtn je bez natpisa, kao i lampa, ali s pristupacnim imenom', () => {
    const html = read('index.html');
    const tag = html.match(/<button class="lampa-btn[^"]*" id="displayBtn"[^>]*>/)?.[0] ?? '';
    expect(tag, 'nema #displayBtn na ulazu').not.toBe('');
    expect(tag).toContain('aria-label="Prilagodi prikaz"');
    expect(tag).toContain('aria-expanded="false"');
    expect(natpisiGumba(html), 'ulaz nosi kontrole BEZ natpisa (odluka 2026-09-06)').toEqual([]);
  });

  it('MUTACIJA: natpis pod drugom klasom bi zaobisao staru zabranu, ali ne i ovaj gard', () => {
    const html = read('index.html');
    const podmetnut = html.replace(
      '<i data-lucide="sliders-horizontal"></i></button>',
      '<i data-lucide="sliders-horizontal"></i><span class="display-txt">Prikaz</span></button>',
    );
    expect(podmetnut, 'podmetanje se nije primilo; provjeri oznaku gumba').not.toBe(html);
    expect(podmetnut).not.toContain('lampa-txt');   // stara zabrana ga NE bi vidjela
    expect(natpisiGumba(podmetnut)).toEqual(['Prikaz']); // ovaj gard ga vidi
    // BASELINE: nemutiran ulaz je cist, inace bi "prolazio" i gard koji vristi na sve.
    expect(natpisiGumba(html)).toEqual([]);
  });

  it('`/rad/`: #displayBtn IMA natpis, i vidljivi tekst je sadrzan u pristupacnom imenu (2.5.3)', () => {
    const html = read('rad/index.html');
    const gumb = html.match(/<button class="lampa-btn" id="displayBtn"[\s\S]*?<\/button>/)?.[0] ?? '';
    expect(gumb, 'nema #displayBtn na radnoj povrsini').not.toBe('');
    const ime = gumb.match(/aria-label="([^"]*)"/)?.[1] ?? '';
    const vidljivo = gumb.replace(/<[^>]*>/g, '').trim();
    expect(vidljivo, 'na `/rad/` gumb nosi natpis').toBe('Prikaz');
    expect(ime).toBe('Prilagodi prikaz');
    // Usporedba je NEOSJETLJIVA NA VELICINU SLOVA, i to je izmjereno na ovom paru: ime je
    // "Prilagodi prikaz", natpis "Prikaz", pa doslovno `includes` daje false. WCAG Understanding
    // za 2.5.3 podudaranje gleda bez obzira na velicinu slova, a glasovna kontrola ("klikni
    // Prikaz") jednako tako. Doslovna usporedba bi ovdje javila kvar kojeg nema.
    expect(ime.toLowerCase().includes(vidljivo.toLowerCase()),
      'WCAG 2.5.3: vidljivi tekst mora biti u pristupacnom imenu').toBe(true);
    // Kontrola smjera: gard bi pao da natpis nije dio imena.
    expect(ime.toLowerCase().includes('kontrast')).toBe(false);
  });

  it.each(PAGES_S_IZBORNIKOM)('%s: #themeBtn staticki (pre-boot) aria-label sadrzi vidljivu rijec "Lampa"', (page) => {
    const html = read(page);
    const tag = html.match(/<button class="lampa-btn" id="themeBtn"[^>]*>/)?.[0] ?? '';
    const label = tag.match(/aria-label="([^"]*)"/)?.[1] ?? '';
    expect(label).toMatch(/Lampa/);
  });
  it('ui-boot.ts setupThemeToggle() PREPISUJE aria-label na svaki reflect() poziv (boot + klik) - i taj runtime label mora sadrzavati "Lampa", inace staticki popravak gore ne prezivi prvi reflect()', () => {
    const ts = read('src/shared/ui-boot.ts');
    const m = ts.match(/btn\.setAttribute\('aria-label', (.+)\);/);
    expect(m).toBeTruthy();
    expect(m![1]).toMatch(/'Lampa/);
  });
});

describe('naslovnica: vidljiva napomena o preuzetom rasporedu (AUD a11y #Naslovnica-3)', () => {
  it('#tp-badge-note postoji uz badge (ne oslanja se samo na title)', () => {
    const html = read('naslovnica.html');
    expect(html).toContain('id="tp-badge-note"');
  });
  it('renderBadge() puni #tp-badge-note kod levelReused predloska', () => {
    const ts = read('src/tools/naslovnica-page.ts');
    expect(ts).toMatch(/setBadgeNote\(reuseNote\)/);
  });
});

describe('citat.html: ARIA tab semantika (AUD a11y #Citat-tabs)', () => {
  const html = read('citat.html');
  it('#tool-tabs je role=tablist s aria-label', () => {
    expect(html).toMatch(/id="tool-tabs"[^>]*role="tablist"/);
  });
  it('tab gumbi imaju role=tab, aria-selected i aria-controls', () => {
    expect(html).toMatch(/id="tab-single"[^>]*role="tab"[^>]*aria-selected="true"[^>]*aria-controls="panel-single"/);
    expect(html).toMatch(/id="tab-bulk"[^>]*role="tab"[^>]*aria-selected="false"[^>]*aria-controls="panel-bulk"/);
  });
  it('paneli imaju role=tabpanel i aria-labelledby', () => {
    expect(html).toMatch(/id="panel-single"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-single"/);
    expect(html).toMatch(/id="panel-bulk"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-bulk"/);
  });
  it('showTab() u citat-page.ts azurira aria-selected i tabindex', () => {
    const ts = read('src/tools/citat-page.ts');
    expect(ts).toMatch(/tab\.setAttribute\('aria-selected', String\(active\)\)/);
  });
});

describe('citat.html: bulk textarea ima label, copy statusEl postoji (AUD a11y #Citat-label/#Citat-copy)', () => {
  const html = read('citat.html');
  it('#bulk-input ima povezan <label for>', () => {
    expect(html).toMatch(/<label class="sr-only" for="bulk-input">[^<]+<\/label>\s*<textarea id="bulk-input"/);
  });
  it('generateBulk() u citat-page.ts stavlja for="bulk-result" na generirani label', () => {
    const ts = read('src/tools/citat-page.ts');
    expect(ts).toContain('<label for="bulk-result">Literatura (${label}, ${items.length})</label>');
  });
  it('#copy-status sr-only aria-live postoji i sva tri copy poziva ga koriste', () => {
    expect(html).toMatch(/<div class="sr-only" id="copy-status" role="status" aria-live="polite">/);
    const ts = read('src/tools/citat-page.ts');
    const calls = [...ts.matchAll(/bindCopyButton\([^)]*\)[^;]*/g)].length; // priblizan brojac (multiline)
    expect(calls).toBeGreaterThanOrEqual(0); // dimenzijska provjera nize je precizna:
    expect(ts).toContain("const copyStatus = { statusEl: $('#copy-status') };");
    expect((ts.match(/, copyStatus\)/g) || []).length).toBe(3);
  });
  it('#bulk-status sr-only aria-live postoji za parseBulk/generateBulk najave', () => {
    expect(html).toMatch(/<div class="sr-only" id="bulk-status" role="status" aria-live="polite">/);
    const ts = read('src/tools/citat-page.ts');
    expect(ts).toContain('function announceBulk(');
  });
});

describe('SEO generator (scripts/generate-citation-tools.mjs): ARIA tab semantika (AUD a11y #SEO-tabs)', () => {
  const src = read('scripts/generate-citation-tools.mjs');
  it('toolFormHtml() daje tablist/tab/tabpanel atribute', () => {
    expect(src).toMatch(/id="tool-tabs" class="tabs" role="tablist"/);
    expect(src).toMatch(/id="tab-single" class="tab active" type="button" role="tab" aria-selected="true" aria-controls="panel-single"/);
    expect(src).toMatch(/id="tab-bulk" class="tab" type="button" role="tab" aria-selected="false" aria-controls="panel-bulk"/);
    expect(src).toMatch(/id="panel-single" role="tabpanel" aria-labelledby="tab-single"/);
    expect(src).toMatch(/id="panel-bulk" role="tabpanel" aria-labelledby="tab-bulk"/);
  });
  it('showTab() u TOOL_JS azurira aria-selected/tabindex', () => {
    expect(src).toMatch(/el\('tab-single'\)\.setAttribute\('aria-selected', String\(single\)\)/);
  });
  it('#bulk-input ima sr-only <label for>, bulk-result label ima for', () => {
    expect(src).toContain('<label class="sr-only" for="bulk-input">Zalijepi popis literature</label>');
    expect(src).toContain("'<label for=\"bulk-result\">Literatura (abecedno, '");
  });
  it('PAGE_STYLE definira .sr-only utility', () => {
    expect(src).toMatch(/\.sr-only\s*\{[^}]*clip:\s*rect\(0,0,0,0\)/);
  });
});

describe('statusEl aria-live wiring na copy gumbima (AUD a11y "Dijeljena infrastruktura")', () => {
  it('naslovnica-page.ts prosljedjuje #tp-copy-status', () => {
    expect(read('src/tools/naslovnica-page.ts')).toContain("{ statusEl: $('#tp-copy-status') }");
    expect(read('naslovnica.html')).toMatch(/<div class="sr-only" id="tp-copy-status" role="status" aria-live="polite">/);
  });
  it('izjava-page.ts prosljedjuje #st-copy-status', () => {
    expect(read('src/tools/izjava-page.ts')).toContain("{ statusEl: $('#st-copy-status') }");
    expect(read('izjava.html')).toMatch(/<div class="sr-only" id="st-copy-status" role="status" aria-live="polite">/);
  });
  it('literatura-page.ts prosljedjuje #lit-copy-status', () => {
    expect(read('src/tools/literatura-page.ts')).toContain("{ statusEl: $('#lit-copy-status') }");
    expect(read('literatura.html')).toMatch(/<div class="sr-only" id="lit-copy-status" role="status" aria-live="polite">/);
  });
});

describe('literatura: metrike vise nisu role=status na svaki keystroke (AUD a11y #Literatura-metrics)', () => {
  it('.metrics div vise nema role=status/aria-live (SR najava je u zasebnom debounceanom #lit-sr-summary)', () => {
    const html = read('literatura.html');
    const tag = html.match(/<div class="metrics"([^>]*)>/)?.[1] ?? '';
    expect(tag).not.toMatch(/role="status"/);
    expect(html).toMatch(/<div class="sr-only" id="lit-sr-summary" role="status" aria-live="polite">/);
  });
  it('literatura-page.ts debounceа scheduleSrSummary', () => {
    expect(read('src/tools/literatura-page.ts')).toContain('function scheduleSrSummary(');
  });
});

describe('kartice: bez "Nema teksta." najave na pocetni load (AUD a11y #Kartice-sr)', () => {
  it('scheduleSrSummary preskace najavu dok srArmed nije true', () => {
    const ts = read('src/tools/kartice-page.ts');
    expect(ts).toMatch(/if \(!live \|\| !srArmed\) return;/);
    // srArmed se postavlja u SVIM stvarnim korisnickim akcijama, ne u init() pocetnom renderu.
    expect((ts.match(/srArmed = true;/g) || []).length).toBeGreaterThanOrEqual(4);
  });
});

describe('izjava: #st-hint debounce (AUD a11y #Izjava-hint)', () => {
  it('render() vise ne pise izravno u #st-hint (delegira na scheduleHint)', () => {
    const ts = read('src/tools/izjava-page.ts');
    expect(ts).toContain('scheduleHint(model.missing, locked);');
    expect(ts).toContain('function scheduleHint(');
  });
});

/**
 * ODABRANO STANJE NA "KOREKTORSKOM STOLU" (2026-08-31).
 *
 * `.ks-di[aria-pressed="true"] .ks-di-t` i `.ks-step[aria-pressed="true"] .ks-step-t` koristili su
 * BRAND crvenu (`--red`). Na svijetlom stolu to je 3,76:1 pri 18 px, dakle ISPOD AA praga 4,5.
 *
 * ZASTO OVAJ GARD MORA POSTOJATI IAKO AXE VEC SKENIRA `index.html` U OBJE TEME: axe za bas te
 * cvorove vraca `incomplete`, ne `violation`, jer im je podloga gradijent (`messageKey: bgGradient`).
 * Nalaz zato NIKAD ne ulazi u zbroj koji `free-tools-audit.spec.ts` provjerava, i "nula krsenja" je
 * u svijetloj temi djelomicno vakuumska. Kontrast se ovdje zato RACUNA, a ne trazi od axea.
 *
 * Tamni tokeni se citaju iz stila koji `/` isporucuje (zrcalo `html:root` u page-chrome.css).
 * Svijetla paleta od 2026-11-29 zivi samo u `design-system.css` (jednom, pod `--day-*`), pa se
 * svijetla vrijednost cita ondje; zrcalo je s izvorom izjednaceno gardom gate-mutations-tokeni.
 */
describe('korektorski stol: odabrano stanje prolazi AA u obje teme', () => {
  const html = pageStyles();

  const dan = danjeVrijednosti(read('src/shared/design-system.css')).vrijednosti;

  function inlineToken(ime: string, tema: 'dark' | 'light'): string {
    if (tema === 'light') {
      const v = dan.get(ime);
      expect(v, `token --day-${ime} nije nadjen u design-system.css`).toBeTruthy();
      return v!;
    }
    const granica = html.indexOf('html:root[data-theme="light"]');
    expect(granica, 'isporuceni stil mora imati svijetle korekcije komponenti').toBeGreaterThan(0);
    const blok = html.slice(0, granica);
    const svi = [...blok.matchAll(new RegExp(`--${ime}\s*:\s*([^;]+);`, 'g'))];
    expect(svi.length, `token --${ime} (${tema}) nije nadjen`).toBeGreaterThan(0);
    return svi[svi.length - 1][1].trim();
  }

  it('odabrana stavka koristi --red-on-desk, ne brand --red', () => {
    // Prikovano na tocan selektor: brand crvena je ondje bila pad, i ne smije se vratiti.
    expect(html).toContain('.ks-di[aria-pressed="true"] .ks-di-t{color:var(--red-on-desk)}');
    expect(html).toContain('.ks-step[aria-pressed="true"] .ks-step-t{color:var(--red-on-desk)}');
  });

  it('--red-on-desk na --desk prolazi AA (>=4.5:1) u obje teme', () => {
    for (const tema of ['dark', 'light'] as const) {
      const fg = inlineToken('red-on-desk', tema);
      const bg = inlineToken('desk', tema);
      expect(fg, `--red-on-desk (${tema})`).toMatch(/^(#|rgba?\()/);
      expect(contrast(fg, hexToRgb(bg)), `${tema}: ${fg} na ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('brand --red NE bi prosao na svijetlom stolu (dokumentira zasto je token potreban)', () => {
    expect(contrast(inlineToken('red', 'light'), hexToRgb(inlineToken('desk', 'light'))))
      .toBeLessThan(4.5);
  });
});
