/**
 * scripts/generate-faculty-pages.mjs zavrsava s ESM entry-guardom (main() se izvrsava SAMO kad
 * je skripta pokrenuta kao CLI, ne pri importu), sto ovom testu dopusta da uveze imenovane ciste
 * funkcije bez sporednog efekta pisanja u dist/. normalizeSearch/matchesQuery pokrivaju pretragu
 * na /fakulteti master indeksu (Korak 3); klijentska FAKULTETI_SEARCH_JS skripta je namjeran
 * string-duplikat iste logike (nema bundlera za tu staticku stranicu) - ovaj test je jedini
 * dokaz da je logika ispravna prije nego se rucno duplicira u JS stringu.
 *
 * GOTCHA: ovaj .mjs fajl MORA imati LF (ne CRLF) line-endinge da bi ga vitest uopce mogao
 * uvesti - CRLF u .mjs/.js modulima (za razliku od .ts, koje esbuild uvijek normalizira na LF
 * kroz TS-strip transform) tjera Viteov import-analysis na "Invalid or unexpected token" na
 * IMPORTIRAJUCOJ strani, ne na samom fajlu (zbunjujuca poruka). Ako ovaj test pocne opet
 * padati nakon uredjivanja generatora, prvo provjeri git diff za CRLF prije bilo cega drugog.
 */
import { describe, it, expect } from 'vitest';
import departments from '../data/profiles/legal-departments.json';
import worldDepartments from '../data/profiles/svijet-departments.json';
import styleCoverage from '../docs/generated/citation-claim-coverage.json';
import advisory from '../data/profiles/advisory-map.json';
import index from '../data/profiles/verified-profiles-index.json';
import heavy from '../data/profiles/verified-profiles-heavy.json';
import {
  computeFactRows,
  unitSearchIndex,
  facultyEntryHref,
  normalizeSearch,
  matchesQuery,
  formattingCoverage,
  citationCoverage,
  titlePageCoverage,
  sourceLinkHtml,
  pageShell,
} from '../scripts/generate-faculty-pages.mjs';
import { extractSiteChromeShell } from '../scripts/lib/site-chrome-shell.mjs';

describe('sourceLinkHtml', () => {
  it('keeps a valid document URL and escapes its query string', () => {
    expect(sourceLinkHtml({ title: 'Upute', url: 'https://example.edu/file?a=1&b=2' }))
      .toContain('href="https://example.edu/file?a=1&amp;b=2"');
  });
  it.each(['https://example.edu/upute.pdf (opis dokumenta)', 'javascript:alert(1)', '/local.pdf', 'https://user:password@example.edu/file'])
    ('does not turn an unavailable source address into a link: %s', (url) => {
      const html = sourceLinkHtml({ title: '<Upute>', url });
      expect(html).not.toContain('href=');
      expect(html).toContain('&lt;Upute&gt;');
      expect(html).toContain('Poveznica nije dostupna');
    });
});

describe('Sadržaj po studiju i vrsti rada', () => {
  it('ne predstavlja početnu postavku kao propis bez odgovarajućeg dokaza', () => {
    const confirmed = styleCoverage.rows.filter(r => r.claim === 'verified' && r.quoteNamesStyle);
    const expected = new Set(confirmed.map(r => r.profileId));
    const shown = (p: unknown) => computeFactRows([p]).some((r: { label: string }) => r.label === 'Citatni stil');
    expect(confirmed.length).toBeGreaterThan(0);
    for (const p of Object.values(heavy)) expect(shown(p), p.id).toBe(expected.has(p.id));
    const sample = confirmed[0];
    expect(shown({ id: sample.profileId, rules: { recommendedCitation: 'drugi-stil' } })).toBe(false);
    expect(shown({ id: 'nepoznat', rules: { recommendedCitation: sample.token } })).toBe(false);
  });

  it('ne računa nepoznat format papira kao dokaz o oblikovanju', () => {
    for (const rules of [{}, { requireA4: false }]) {
      expect(formattingCoverage(computeFactRows([{ rules }]), 'partial')).toBe('none');
    }
    expect(computeFactRows([{ rules: { requireA4: true } }])).toEqual([
      { label: 'Format papira', value: 'A4', uniform: true },
    ]);
  });
  it('niti jednu dimenziju iz mape preporuka ne vraća u tablicu zahtjeva', () => {
    const labels: Record<string, string> = { font: 'Font', 'font-size': 'Veličina', 'line-spacing': 'Prored',
      margins: 'Margine', justify: 'Poravnanje', 'paper-size': 'Format papira' };
    for (const [id, dims] of Object.entries(advisory)) {
      const profile = heavy[id as keyof typeof heavy] ?? [...departments, ...worldDepartments].find(d => d.id === id);
      expect(profile, id).toBeDefined();
      const rows = computeFactRows([profile]).map((r: { label: string }) => r.label);
      for (const key of dims) if (labels[key]) expect(rows, id).not.toContain(labels[key]);
    }
  });
  it('kod različitih pravila za programe ne prikazuje zajedničku potvrdu', () => {
    const rows = computeFactRows([
      { id: 'a', programs: ['A'], rules: { requireA4: true } },
      { id: 'b', programs: ['B'], rules: {} },
    ]);
    expect(rows[0].uniform).toBe(false);
    expect(formattingCoverage(rows, 'verified')).toBe('partial');
  });
  it('naziv iz kataloga ne proširuje pravo na tuđu vrstu rada', () => {
    const i = unitSearchIndex({ name: 'Sveučilište' },
      { id: 'fpzg', name: 'Fakultet političkih znanosti', programs: ['Samo u katalogu'] }, index);
    expect(i.programs).toContain('samo u katalogu');
    expect(i.byType.final.join(' ')).toContain('audiovizualni');
    expect(i.byType.doctoral.join(' ')).toContain('politologija');
    expect(i.byType.doctoral.join(' ')).not.toContain('novinarstvo');
    expect(i.byType.doctoral.join(' ')).not.toContain('samo u katalogu');
  });
});

describe('normalizeSearch', () => {
  it('lowercases i strippa dijakritiku', () => {
    expect(normalizeSearch('Fakultet Političkih Znanosti')).toBe('fakultet politickih znanosti');
  });

  it('mapira đ na d (NFD normalizacija ga ne hvata sama)', () => {
    expect(normalizeSearch('Đurđevac')).toBe('durdevac');
  });

  it('prazan/nullish ulaz vraca prazan string', () => {
    expect(normalizeSearch('')).toBe('');
    expect(normalizeSearch(undefined)).toBe('');
    expect(normalizeSearch(null)).toBe('');
  });
});

describe('matchesQuery', () => {
  const haystack = normalizeSearch('Sveučilište u Zagrebu Fakultet političkih znanosti');

  it('podudara se neosjetljivo na dijakritiku i velika/mala slova', () => {
    expect(matchesQuery('politickih', haystack)).toBe(true);
    expect(matchesQuery('POLITIČKIH', haystack)).toBe(true);
  });

  it('visetokenski upit trazi SVE tokene (AND), ne bilo koji (OR)', () => {
    expect(matchesQuery('fpzg zagreb', haystack)).toBe(false);
    expect(matchesQuery('zagreb politickih', haystack)).toBe(true);
  });

  it('prazan upit se podudara sa svime', () => {
    expect(matchesQuery('', haystack)).toBe(true);
    expect(matchesQuery('   ', haystack)).toBe(true);
  });

  it('ne podudara se kad token nije prisutan', () => {
    expect(matchesQuery('pravni', haystack)).toBe(false);
  });
});

describe('formattingCoverage (Coverage Card: Oblikovanje)', () => {
  it('nema format-redaka -> none', () => {
    expect(formattingCoverage([{ label: 'Citatni stil' }], 'verified')).toBe('none');
    expect(formattingCoverage([], 'verified')).toBe('none');
  });

  it('ima format-redak i status verified -> full', () => {
    expect(formattingCoverage([{ label: 'Font' }], 'verified')).toBe('full');
  });

  it('ima format-redak ali status nije verified -> partial (npr. seminarski checkFont:true uz status partial)', () => {
    expect(formattingCoverage([{ label: 'Font' }, { label: 'Prored' }], 'partial')).toBe('partial');
  });

  it('ne broji "Citatni stil" kao oblikovanje (izbjegava dvostruko brojanje s Citiranje dimenzijom)', () => {
    expect(formattingCoverage([{ label: 'Citatni stil' }, { label: 'Opseg (riječi)' }], 'verified')).toBe('none');
  });
});

describe('citationCoverage (Coverage Card: Citiranje)', () => {
  const citationIndex = [{ facultyId: 'fpzg', styleToken: 'fpzg' }];

  it('unitId ima verificiran spec -> full', () => {
    expect(citationCoverage('fpzg', [], citationIndex)).toBe('full');
  });

  it('nema spec ali factRows ima "Citatni stil" (obiteljski stil bez vlastitog speca) -> partial', () => {
    expect(citationCoverage('nepoznat', [{ label: 'Citatni stil' }], citationIndex)).toBe('partial');
  });

  it('nema ni spec ni "Citatni stil" redak -> none', () => {
    expect(citationCoverage('nepoznat', [{ label: 'Font' }], citationIndex)).toBe('none');
  });
});

describe('titlePageCoverage (Coverage Card: Naslovnica)', () => {
  it('nema nijedan predlozak za unitId -> none', () => {
    expect(titlePageCoverage('nepoznat', 'graduate', [{ unitId: 'fpzg', level: 'graduate' }])).toBe('none');
  });

  it('predlozak za TOCNU vrstu rada -> full', () => {
    expect(titlePageCoverage('fpzg', 'graduate', [{ unitId: 'fpzg', level: 'graduate' }])).toBe('full');
  });

  it('predlozak s level=null (genericki fakultetski, ne vezan uz vrstu rada) -> full, ne partial', () => {
    expect(titlePageCoverage('fpzg', 'seminar', [{ unitId: 'fpzg', level: null }])).toBe('full');
  });

  it('predlozak postoji ali SAMO za drugu vrstu rada -> partial (levelReused slucaj)', () => {
    expect(titlePageCoverage('fpzg', 'seminar', [{ unitId: 'fpzg', level: 'graduate' }])).toBe('partial');
  });
});

describe('zajednicko zaglavlje i podnozje na fakultetskim stranicama', () => {
  const alati = [
    '<!doctype html><html><head>',
    '<link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/f.woff2">',
    '<script type="module" crossorigin src="/assets/ui-boot-abc.js"></script>',
    '<link rel="stylesheet" crossorigin href="/assets/ui-boot-abc.css">',
    '</head><body>',
    '<header class="topbar site-chrome" data-site-chrome="marketing" data-site-chrome-active="tools">',
    '<a class="logo site-chrome__logo" href="/#top">Lekta</a>',
    '<a class="site-chrome__stamp" href="/">Provjeri rad</a></header>',
    '<main>sadrzaj alata</main>',
    '<footer class="site-footer site-footer--full" data-site-footer="full">podnozje</footer>',
    '</body></html>',
  ].join('\n');
  const shell = extractSiteChromeShell(alati, 'faculties');
  const html = pageShell({
    title: 'Fakultet: diplomski rad | Lekta',
    description: 'Opis',
    canonical: 'https://example.test/x/',
    bodyHtml: '<h1>Fakultet: diplomski rad</h1>',
    jsonLd: {},
    shell,
  });

  it('ulazi s fakultetske stranice prenose fakultet i vrstu rada neovisno o kampanji', () => {
    const href = facultyEntryHref('fpzg', 'seminar');
    const page = pageShell({ title: 'Seminar', description: '', canonical: 'https://lekta.hr/fpzg/seminarski-rad/',
      bodyHtml: '', jsonLd: {}, shell, ctaHref: href });
    const target = new URL(href, 'https://lekta.hr');
    expect(target.searchParams.get('unit')).toBe('fpzg');
    expect(target.searchParams.get('work')).toBe('seminarski');
    expect(page).toContain('href="/?unit=fpzg&amp;work=seminarski&amp;utm_source=');
    expect(page).not.toContain('href="/">Provjeri rad');
    expect(page).toContain('href="/#top"');
  });

  it('nosi traku s poveznicom na naslovnicu i CTA Provjeri rad, aktivno odrediste je fakulteti', () => {
    expect(html).toContain('<header class="topbar site-chrome"');
    expect(html).toContain('data-site-chrome-active="faculties"');
    expect(html).toContain('href="/#top"');
    expect(html).toContain('Provjeri rad');
    expect(html).toContain('data-site-footer="full"');
    expect(html).toContain('href="/assets/ui-boot-abc.css"');
    expect(html).toContain('src="/assets/ui-boot-abc.js"');
  });

  it('nema starog brend retka pa se Lekta ne ponavlja u zasebnoj gornjoj traci', () => {
    expect(html).not.toContain('lekta-brand');
    expect(html).not.toContain('Besplatna tehnička provjera</span>');
    expect(html).not.toContain('<div class="lekta-kicker">Lekta</div>');
  });

  it('izvlacenje trake baca kad izgradjena stranica nema zaglavlje', () => {
    expect(() => extractSiteChromeShell('<html><head><link rel="stylesheet" href="/a.css"><script type="module" src="/a.js"></script></head><body></body></html>', 'faculties')).toThrow(/header/);
  });
});

describe('kontrast crvenih kontrola', () => {
  // WCAG relativna svjetlina i omjer kontrasta.
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };

  it('svaka kontrola s pozadinom --red-deep ima svijetli --on-red u svom opsegu (AA)', () => {
    const html = pageShell({ title: 't', description: 'd', canonical: 'https://lekta.hr/x', bodyHtml: '', jsonLd: {}, shell: { headAssets: '', header: '', footer: '', bootScripts: '' } });
    const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
    const scope = /([^{}]+)\{\s*--on-red:\s*(#[0-9A-Fa-f]{6});\s*\}/.exec(css);
    expect(scope).not.toBeNull();
    const scoped = scope![1].split(',').map((s) => s.trim());
    expect(ratio(scope![2], '#C4372E')).toBeGreaterThanOrEqual(4.5);
    const users = [...css.matchAll(/([^{}]+)\{[^}]*background:\s*var\(--red-deep\)[^}]*color:\s*var\(--on-red\)/g)].map((m) => m[1].trim());
    expect(users.length).toBeGreaterThan(0);
    for (const sel of users) expect(scoped.some((s) => sel.startsWith(s + ' ')), sel).toBe(true);
  });
});

describe('slika demo prikaza', () => {
  it('zadrzava omjer kad je sirina ogranicena stupcem', () => {
    // Atribut height="608" bez `height: auto` u CSS-u razvuce sliku cim je stupac uzi od 1080 px.
    const html = pageShell({ title: 'T | Lekta', description: 'd', canonical: 'https://x.test/', bodyHtml: '', jsonLd: {}, shell: { headAssets: '', header: '', footer: '', bootScripts: '' } });
    const pravilo = html.match(/\.lekta-demo img \{([^}]*)\}/)?.[1] ?? '';
    expect(pravilo).toMatch(/width:\s*100%/);
    expect(pravilo).toMatch(/height:\s*auto/);
  });
});
