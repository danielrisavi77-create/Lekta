/**
 * BROJEVI NA REZULTATU: isti skup nalaza i ista razina svugdje.
 *
 *  - zanemaren nalaz izlazi iz SVIH brojeva otvorenih nalaza, ali se nikad ne cita kao rijesen;
 *  - djelomicno provjeren profil: sazetak, red cekanja i kartice istom nalazu daju istu razinu;
 *  - profil bez ijednog sluzbenog bodovanog pravila (razina dokaza E) ne dobiva ocjenu, a profili
 *    A do D ostaju isti. Uvjet se cita iz razine dokaza, pa se provjerava nad CIJELIM popisom.
 */
import { afterEach, describe, expect, it } from 'vitest';
import claims from '../data/profiles/profile-claims.json';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';
import { renderResultsCockpit } from '../src/ui/results/results-cockpit';
import { deskItems } from '../src/ui/results/desk-model';
import { topFindings, type FindingSessionState } from '../src/ui/finding-view-model';
import type { RepairOutlookModel } from '../src/ui/results/repair-outlook';
import { natpisStatusa, ocjenaZaPrikaz, profilIzOdabira } from '../src/ui/official-score';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';

type Ozb = 'error' | 'warning' | 'info';
const N = (naslov: string, severity: Ozb) => ({ severity, category: 'formatting', title: naslov, detail: 'Opis.', where: 'Cijeli dokument' });

function rezultat(issues: ReturnType<typeof N>[], o: Record<string, unknown> = {}, details: Record<string, unknown> = {}) {
  return {
    score: 100, scoredChecks: 7, profile: 'Izmisljeni profil', profileStatus: 'verified', file: { name: 'rad.docx' },
    capabilities: { preview: true, repair: true }, issues,
    checks: [{ id: 'x', category: 'formatting', title: 'Provjera', status: 'pass', earned: 1, max: 1, detail: '', scored: true, issue: null }],
    categories: { formatting: { earned: 5, max: 5 } },
    details: {
      ruleAuthority: 'official-source',
      triage: {
        counts: { auto: issues.length, assisted: 0, manual: 0, total: issues.length },
        findings: issues.map((i) => ({ id: i.title, category: i.category, title: i.title, severity: i.severity, fixability: 'auto', fixId: 'f', locations: [] })),
      },
      ...details,
    },
    ...o,
  } as never;
}
const OUTLOOK = { kind: 'available', currentScore: 100, ceilingScore: 100, headroom: 0, counts: { auto: 1, assisted: 0, manual: 0 }, manualItems: [], preselected: 1, atCeiling: true } as RepairOutlookModel;

function crtaj(r: never, zanemari: string[] = []) {
  const states = new Map<string, FindingSessionState>();
  for (const f of buildVisualResultModel(r).findings.document) if (zanemari.includes(f.title)) states.set(f.id, { status: 'ignored', ignoredReason: 'razlog' });
  const model = buildVisualResultModel(r, { states });
  const items = deskItems(topFindings(model.findings.document, 99) as typeof model.findings.document, []);
  const mount = document.createElement('section');
  document.body.append(mount);
  renderResultsCockpit(mount, model, { repairAvailable: true, repairOutlook: OUTLOOK, ...(items.length ? { desk: { items, planItems: [], mountDocument: async () => null } } : {}) });
  return { mount, model, items, tekst: (sel: string) => mount.querySelector(sel)?.textContent ?? '' };
}
afterEach(() => { document.body.innerHTML = ''; });

describe('zanemareni nalazi i brojevi', () => {
  it('sazetak, automatski doseg i popis nalaza broje isti otvoreni skup', () => {
    const e = crtaj(rezultat([N('A', 'error'), N('B', 'error'), N('C', 'warning')]), ['B']);
    expect(e.model.readiness).toMatchObject({ kind: 'blocked', blockers: 1, improvements: 1, ignored: 1, ignoredBlockers: 1 });
    expect(e.model.signals.automaticFixes).toBe(2);
    expect(e.items).toHaveLength(2);
    expect(e.tekst('.fsum-naslov')).toBe('2 stvari traže tvoju pažnju');
    expect(e.mount.querySelectorAll('.dq-item')).toHaveLength(2);
    expect(e.tekst('[data-summary-ignored]')).toBe('1 zanemaren nalaz, od toga 1 blokira predaju. Nije riješeno i ne ulazi u brojeve iznad.');
  });

  it('jedini blokator zanemaren: presuda nije cista, nema pecata i kaze da nije rijeseno', () => {
    const e = crtaj(rezultat([N('A', 'error')]), ['A']);
    expect(e.model.readiness.kind).toBe('manual-review');
    expect(e.tekst('[data-cockpit-verdict-title]')).toBe('Zanemareni nalazi nisu riješeni');
    expect(e.mount.querySelector('[data-cockpit-stamp]')).toBeNull();
    expect(e.tekst('.fsum-naslov')).toBe('Nema drugih otvorenih nalaza');
    expect(e.tekst('[data-cockpit-ignored]')).toContain('Blokira predaju');
  });

  it('zanemarena napomena ne mijenja cistu presudu, a otvoreni zbroj ostaje bez dodatka kad nema zanemarenih', () => {
    expect(crtaj(rezultat([N('A', 'info')]), ['A']).model.readiness.kind).toBe('clear');
    const e = crtaj(rezultat([N('A', 'warning')]));
    expect(e.model.readiness).not.toHaveProperty('ignored');
    expect(e.mount.querySelector('[data-summary-ignored]')).toBeNull();
  });

  it('neprovjeren profil ni zanemareni nalaz ne zove blokatorom', () => {
    const e = crtaj(rezultat([N('A', 'error')], { profileStatus: 'partial' }), ['A']);
    expect(e.mount.textContent).not.toMatch(/blokira/i);
    expect(e.tekst('[data-summary-ignored]')).toContain('1 traži provjeru prije predaje');
  });
});

describe('djelomicno provjeren profil: jedna razina', () => {
  const zbroj = (e: ReturnType<typeof crtaj>, ton: string) =>
    [...e.mount.querySelectorAll(`.fsum-razina[data-ton="${ton}"] b`)].reduce((s, b) => s + Number(b.textContent), 0);

  it.each([['verified', 'Kritično'], ['partial', 'Provjeri prije predaje']])('%s: sazetak i red cekanja broje isto po tonu', (status, oznaka) => {
    const e = crtaj(rezultat([N('A', 'error'), N('B', 'error'), N('C', 'warning'), N('D', 'info')], { profileStatus: status }));
    for (const ton of ['blok', 'dorada', 'provjera']) {
      expect(e.mount.querySelectorAll(`.dq-item[data-ton="${ton}"]`).length, ton).toBe(zbroj(e, ton));
    }
    expect(e.tekst('.cockpit-finding__meta')).toContain(oznaka);
  });
});

describe('profil bez sluzbenih bodovanih pravila', () => {
  const E = 'fer-diplomski';
  const poRazini = claims.byProfile as Record<string, string>;

  it('umjesto broja i "Nema otvorenih nalaza" pise da sluzbenih pravila nema', () => {
    const e = crtaj(rezultat([], { profileStatus: 'partial' }, { profileDefinitionId: E }));
    expect(e.tekst('[data-cockpit-verdict-title]')).toBe('Nema službenih pravila za ocjenu');
    expect(e.tekst('.cockpit-ring-wrap')).not.toMatch(/\d/);
    expect(e.mount.textContent).not.toMatch(/Nema otvorenih nalaza|\b100\b|bodova/);
    expect(e.mount.className).not.toContain('--clear');
  });

  it('nalazi opce provjere ostaju vidljivi, bez ocjene i bez stropa', () => {
    const e = crtaj(rezultat([N('A', 'error'), N('B', 'warning')], { profileStatus: 'partial' }, { profileDefinitionId: E }));
    expect(e.tekst('.cockpit-ring-wrap')).toContain('Nema službenih pravila za ocjenu');
    expect(e.tekst('.fsum-naslov')).toBe('2 stvari traže tvoju pažnju');
    expect(e.mount.querySelectorAll('.dq-item')).toHaveLength(2);
    expect(e.mount.textContent).not.toContain('100');
  });

  it('ISTI ulaz na profilu sa sluzbenim pravilima nosi ocjenu i stari tekst', () => {
    const e = crtaj(rezultat([], { profileStatus: 'partial' }, { profileDefinitionId: 'fpzg-diplomski-politologija' in poRazini ? 'fpzg-diplomski-politologija' : Object.keys(poRazini).find((k) => poRazini[k] === 'B')! }));
    expect(e.tekst('.cockpit-ring__core')).toBe('100');
    expect(e.tekst('.fsum-naslov')).toBe('Nema otvorenih nalaza');
  });

  it('CIJELI popis: ocjena izostaje tocno za razinu E i za format po mentoru, a natpis statusa mijenja se samo ondje', () => {
    const svi = Object.entries(poRazini);
    expect(svi.filter(([, c]) => c === 'E').length).toBeGreaterThan(0);
    expect(svi.filter(([, c]) => c !== 'E').length).toBeGreaterThan(0);
    const poMentoru = ['fpzg-novinarstvo-zavrsni-av'];
    for (const [id, razina] of svi) {
      const bez = razina === 'E' || poMentoru.includes(id);
      expect(ocjenaZaPrikaz(87, id), id).toBe(bez ? null : 87);
      expect(natpisStatusa('Službene tehničke provjere', 'partial', id), id)
        .toBe(bez ? 'Opća tehnička provjera' : 'Službene tehničke provjere');
      expect(natpisStatusa('Pravila potvrđena', 'verified', id)).toBe('Pravila potvrđena');
    }
  });

  it('zapis povijesti bez id-a profila daje isti profil iz spremljenog odabira', () => {
    const d = VERIFIED_PROFILE_REGISTRY.find((x) => x.id === E)!;
    const ids = { unit: d.unitId, program: d.programs[0], workType: d.workTypes[0], variant: d.variant ?? 'default' };
    expect(profilIzOdabira(VERIFIED_PROFILE_REGISTRY, ids)).toBe(E);
    expect(profilIzOdabira(VERIFIED_PROFILE_REGISTRY, {})).toBeNull();
  });
});
