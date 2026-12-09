import { describe, it, expect } from 'vitest';
import { datumIzvora, isoDatumHr, scoredRuleSources, trustDateLine, trustSourcesHtml } from '../src/ui/trust-sources';
import { documentIssuesOf } from '../src/ui/readiness-scope';
import { GUMB_DRUGA_DATOTEKA, showAnalysisFailure } from '../src/ui/analysis-failure';
import { levelMismatchNote, razinaStudija, syncLevelHint } from '../src/ui/level-mismatch';
import { renderProfileCard } from '../src/ui/profile-card';
import { findingSummary, findingSummaryHtml } from '../src/ui/results/finding-summary';
import { makeCheck } from '../src/scoring/checks';

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const href = (v: string) => v;

const SLOBODAN_TEKST = 'Opće FPZG upute (studeni 2015.); Odluka o rokovima obrana (22. 10. 2026.)';

describe('datum izvora: samo ISO se parsira (Invalid Date)', () => {
  it('stara formula nad slobodnim tekstom daje Invalid Date (negativna kontrola)', () => {
    const staro = new Date(`${SLOBODAN_TEKST}T12:00:00`).toLocaleDateString('hr-HR');
    expect(staro).toBe('Invalid Date');
  });

  it('ISO datum se formatira, slobodan tekst i nevaljan dan ne', () => {
    expect(isoDatumHr('2026-06-28')).toBe('28. 6. 2026.');
    expect(isoDatumHr(SLOBODAN_TEKST)).toBe('');
    expect(isoDatumHr('2026-02-30')).toBe('');
    expect(isoDatumHr(undefined)).toBe('');
  });

  it('tekstualni documentDate pada na verifiedAt, a bez njega datum se ne pise', () => {
    expect(datumIzvora(SLOBODAN_TEKST, '2026-06-28')).toBe('28. 6. 2026.');
    expect(datumIzvora(SLOBODAN_TEKST, null)).toBe('');
    expect(datumIzvora('2026-10-22', '2026-06-28')).toBe('22. 10. 2026.');
  });

  it('"provjereno" se tvrdi samo za potvrdjen profil', () => {
    expect(trustDateLine(SLOBODAN_TEKST, '2026-06-28', true)).toBe('provjereno 28. 6. 2026.');
    expect(trustDateLine(SLOBODAN_TEKST, '2026-06-28', false)).toBe('pregledano 28. 6. 2026.');
  });
});

describe('izvor uz rezultat: iz bodovanih pravila, inace popis', () => {
  const upute = { title: 'Upute za pisanje akademskih radova', url: 'https://example.test/upute.pdf' };
  const odluka = { title: 'Odluka o rokovima obrana', url: 'https://example.test/odluka.pdf' };
  const profilIzvori = [odluka, upute];
  const font = makeCheck('formatting', 'Dominantni font', 'fail', 0, 8, 'Arial');
  const rokovi = makeCheck('structure', 'Broj riječi', 'pass', 0, 0, 'info');
  const entries = [
    { checkId: 'font', source: upute },
    { checkId: 'word-count', source: odluka },
  ];

  it('bodovana provjera vuce svoj izvor, nebodovana (max 0) ne', () => {
    expect(scoredRuleSources([font], entries)).toEqual([upute]);
    expect(scoredRuleSources([rokovi], entries)).toEqual([]);
  });

  it('draft bez statusa vrijedi kao dokaz, advisory repair unos ne', () => {
    expect(scoredRuleSources([font], [{ checkId: 'font', status: 'advisory', source: upute }])).toEqual([]);
    expect(scoredRuleSources([font], [{ checkId: 'font', status: 'verified', source: upute }])).toEqual([upute]);
  });

  it('HTML ne sadrzi Invalid Date i ne ističe prvi profilni izvor', () => {
    const html = trustSourcesHtml({
      checks: [font], entries, profileSources: profilIzvori,
      documentDate: SLOBODAN_TEKST, verifiedAt: '2026-06-28', verified: true,
    }, esc, href);
    expect(html).not.toContain('Invalid Date');
    expect(html).toContain(upute.title);
    expect(html).not.toContain(odluka.title);
    expect(html).toContain('Izvori uz bodovana pravila');
    expect(html).toContain('Provjereno 28. 6. 2026.');
  });

  it('bez razrijesenog izvora prikazuje cijeli popis uz napomenu da veza nije utvrdjena', () => {
    const html = trustSourcesHtml({
      checks: [font], entries: [], profileSources: profilIzvori,
      documentDate: SLOBODAN_TEKST, verifiedAt: null, verified: false,
    }, esc, href);
    expect(html).toContain(odluka.title);
    expect(html).toContain(upute.title);
    expect(html).toContain('nije utvrđeno koji izvor stoji uz koje pravilo');
    expect(html).not.toContain('Invalid Date');
    expect(html).not.toContain('Izvori uz bodovana pravila');
  });

  it('bez ijednog izvora ostaje stara napomena', () => {
    const html = trustSourcesHtml({ entries: [], profileSources: [], verified: false }, esc, href);
    expect(html).toContain('nije povezan pojedinačni službeni izvor');
  });
});

describe('spremnost broji samo nalaze dokumenta', () => {
  it('ogranicenja analize ne ulaze u brojku, a indeksi ostaju poravnati', () => {
    const issues = ['a', 'b', 'c', 'd'];
    const findings = [
      { kind: 'document', originalIndex: 0 }, { kind: 'limitation', originalIndex: 1 },
      { kind: 'document', originalIndex: 2 }, { kind: 'limitation', originalIndex: 3 },
    ];
    expect(documentIssuesOf(issues, findings)).toEqual(['a', 'c']);
  });
});

describe('neuspjela analiza ostaje na ekranu', () => {
  const kostur = () => {
    document.body.innerHTML = '<div id="dropzone"></div><div id="dropError" class="hidden"></div>'
      + '<button id="removeFile"></button><input id="fileInput" type="file">';
  };

  it('poruka je trajna, vidljiva i nudi drugu datoteku', () => {
    kostur();
    showAnalysisFailure('Datoteka je oštećena.');
    const okvir = document.getElementById('dropError')!;
    expect(okvir.classList.contains('hidden')).toBe(false);
    expect(okvir.textContent).toContain('Datoteka je oštećena.');
    expect(okvir.querySelector('button')?.textContent).toBe(GUMB_DRUGA_DATOTEKA);
    expect(document.getElementById('dropzone')!.classList.contains('has-error')).toBe(true);
  });

  it('gumb cisti odabir kroz #removeFile i otvara birac datoteke', () => {
    kostur();
    const pozivi: string[] = [];
    document.getElementById('removeFile')!.addEventListener('click', () => pozivi.push('ukloni'));
    document.getElementById('fileInput')!.addEventListener('click', (e) => { e.preventDefault(); pozivi.push('birac'); });
    showAnalysisFailure('x');
    (document.querySelector('#dropError button') as HTMLButtonElement).click();
    expect(pozivi).toEqual(['ukloni', 'birac']);
  });

  it('poruka je tekst, ne HTML', () => {
    kostur();
    showAnalysisFailure('<img src=x onerror=alert(1)>');
    expect(document.querySelector('#dropError img')).toBeNull();
  });
});

describe('kartica profila: pravila provjerena samo za potvrdjen profil', () => {
  const podaci = { naslov: 'FPZG', vrsta: 'Završni rad', akademskaGodina: '2025./2026.', statusLabel: 'x', nesiguran: false };

  it('potvrdjen profil prikazuje redak', () => {
    expect(renderProfileCard({ ...podaci, statusKey: 'verified' }, esc)).toContain('Pravila provjerena');
  });

  it.each(['partial', 'research', 'generic'])('status %s ne tvrdi provjeru', (statusKey) => {
    expect(renderProfileCard({ ...podaci, statusKey }, esc)).not.toContain('Pravila provjerena');
  });

  it('kvar dohvata pravila ima poruku na kartici, inace je nema', () => {
    expect(renderProfileCard({ ...podaci, statusKey: 'verified', pravilaNedostupna: true }, esc)).toContain('nisu učitana');
    expect(renderProfileCard({ ...podaci, statusKey: 'verified' }, esc)).not.toContain('nisu učitana');
  });
});

describe('studij i vrsta rada koji se proturjece', () => {
  it('razina se cita iz naziva, nejasno je null', () => {
    expect(razinaStudija('Diplomski studij Politologija')).toBe('diplomski');
    expect(razinaStudija('Sveučilišni prijediplomski studij Povijest')).toBe('prijediplomski');
    expect(razinaStudija('Doktorski studij')).toBe('poslijediplomski');
    expect(razinaStudija('Integrirani prijediplomski i diplomski studij Medicina')).toBeNull();
    expect(razinaStudija('Prijediplomski i diplomski studij')).toBeNull();
    expect(razinaStudija('Opći profil')).toBeNull();
  });

  it('upozorava na diplomski studij uz zavrsni rad, ne i na uskladjen par', () => {
    expect(levelMismatchNote('Diplomski studij Politologija', 'final')).toContain('Analizu svejedno možeš pokrenuti');
    expect(levelMismatchNote('Diplomski studij Politologija', 'graduate')).toBeNull();
    expect(levelMismatchNote('Prijediplomski studij Politologija', 'final')).toBeNull();
    expect(levelMismatchNote('Prijediplomski studij Politologija', 'doctoral')).not.toBeNull();
    expect(levelMismatchNote('Diplomski studij Politologija', 'seminar')).toBeNull();
  });

  it('napomena se crta ispod polja i uklanja kad se odabir uskladi', () => {
    document.body.innerHTML = '<div class="field"><select id="workType"><option value="final">z</option><option value="graduate">d</option></select></div>'
      + '<select id="programSelect"><option>Diplomski studij Politologija</option></select>';
    const vrsta = document.getElementById('workType') as HTMLSelectElement;
    vrsta.value = 'final';
    syncLevelHint();
    expect(document.getElementById('levelMismatchHint')?.textContent).toContain('diplomski studij');
    syncLevelHint();
    expect(document.querySelectorAll('#levelMismatchHint')).toHaveLength(1);
    vrsta.value = 'graduate';
    syncLevelHint();
    expect(document.getElementById('levelMismatchHint')).toBeNull();
  });
});

describe('sazetak nalaza objasnjava jedinicu popravka', () => {
  const signali = { blockers: 1, warnings: 2, manualReviews: 1, automaticFixes: 2, totalChecks: 35 } as never;
  const ocjena = { kind: 'scored', value: 70, max: 100 } as never;

  it('uz automatske popravke stoji napomena o zahvatima', () => {
    const html = findingSummaryHtml(findingSummary(signali, ocjena, true, true), esc);
    expect(html).toContain('fsum-jedinica');
  });

  it('bez ponude popravka napomene nema', () => {
    const html = findingSummaryHtml(findingSummary(signali, ocjena, true, false), esc);
    expect(html).not.toContain('fsum-jedinica');
  });
});
