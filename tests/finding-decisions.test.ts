/** Odluke o nalazima prezive osvjezavanje i ponovnu analizu, ali ne prelaze na promijenjen nalaz. */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decideFinding, documentKey, pruneFindingDecisions, restoreFindingDecisions, type DecisionResult } from '../src/ui/finding-decisions';
import { buildFindingViewModels, type FindingSessionState } from '../src/ui/finding-view-model';
import { buildLektaResult } from '../src/integrations/lekta-result';
import { STORAGE_KEYS, safeStorageGet, safeStorageSet } from '../src/shared/browser-storage';

const RAZLOG = 'Mentorica je margine odobrila usmeno';

function rezultat(over: { title?: string | null; margina?: string; profil?: string; tekst?: string } = {}): DecisionResult {
  const issues = [
    { severity: 'warning', category: 'formatting', title: 'Margine odstupaju', detail: `Pronađeno ${over.margina ?? '2,0'} cm.`, where: 'Postavke stranice' },
    { severity: 'error', category: 'citations', title: 'Citatnice bez izvora', detail: 'Pet citatnica.', where: 'Literatura' },
  ];
  return {
    issues,
    checks: [
      { id: 'formatting.margins', category: 'formatting', title: 'Margine', status: 'warn', earned: 1, max: 6, detail: `${over.margina ?? '2,0'} cm`, issue: issues[0] },
      { id: 'citations.cited-listed', category: 'citations', title: 'Citirano', status: 'fail', earned: 0, max: 6, detail: '5', issue: issues[1] },
    ],
    details: { profileDefinitionId: over.profil ?? 'fpzg-politologija-diplomski' },
    documentStructure: over.title === null ? undefined : {
      title: over.title ?? 'Izmišljeni naslov rada', author: 'Autor Uzorak',
      headings: [{ level: 1, text: 'Uvod' }, { level: 1, text: 'Zaključak' }],
    },
    preview: { paragraphs: [{ text: over.tekst ?? 'Izmišljen odlomak.' }] },
  } as unknown as DecisionResult;
}

const ids = (r: DecisionResult) => buildFindingViewModels(r).map((f) => f.id);
/** Osvjezavanje stranice: nova prazna mapa, isti preglednik. */
function nakonOsvjezavanja(r: DecisionResult): Map<string, FindingSessionState> {
  const m = new Map<string, FindingSessionState>();
  restoreFindingDecisions(m, r);
  return m;
}
const zapis = (): Record<string, unknown> => safeStorageGet(STORAGE_KEYS.findingDecisions, {}) as Record<string, unknown>;

describe('odluke o nalazima', () => {
  beforeEach(() => { safeStorageSet(STORAGE_KEYS.findingDecisions, {}); });

  it('prezive osvjezavanje i ponovnu analizu istog rada; povlacenje brise zapis', () => {
    const r = rezultat();
    const [margine, citati] = ids(r) as [string, string];
    const states = new Map<string, FindingSessionState>();
    decideFinding(states, r, margine, { status: 'ignored', ignoredReason: RAZLOG });
    decideFinding(states, r, citati, { status: 'confirmed' });
    expect(nakonOsvjezavanja(rezultat())).toEqual(new Map([
      [margine, { status: 'ignored', ignoredReason: RAZLOG }], [citati, { status: 'confirmed' }],
    ]));
    decideFinding(states, r, margine, null);
    decideFinding(states, r, citati, null);
    expect(nakonOsvjezavanja(rezultat()).size).toBe(0);
    expect(zapis()).toEqual({});
  });

  it('ne prelaze na nalaz koji se promijenio, na drugi profil ni na drugi rad', () => {
    const r = rezultat();
    const [margine, citati] = ids(r) as [string, string];
    const states = new Map<string, FindingSessionState>();
    decideFinding(states, r, margine, { status: 'ignored', ignoredReason: RAZLOG });
    decideFinding(states, r, citati, { status: 'confirmed' });
    // Promijenila se samo margina: njezina odluka otpada, druga ostaje.
    expect([...nakonOsvjezavanja(rezultat({ margina: '3,5' })).keys()]).toEqual([citati]);
    expect(nakonOsvjezavanja(rezultat({ profil: 'drugi-profil' })).size).toBe(0);
    expect(nakonOsvjezavanja(rezultat({ title: 'Sasvim drugi rad' })).size).toBe(0);
  });

  it('rad bez prepoznatog naslova veze se uz tekst, a demo i prazan rezultat se ne spremaju', () => {
    const a = rezultat({ title: null, tekst: 'Prvi rad.' });
    const [margine] = ids(a) as [string];
    decideFinding(new Map(), a, margine, { status: 'confirmed' });
    expect(nakonOsvjezavanja(rezultat({ title: null, tekst: 'Prvi rad.' })).size).toBe(1);
    expect(nakonOsvjezavanja(rezultat({ title: null, tekst: 'Drugi rad.' })).size).toBe(0);
    expect(documentKey({ ...a, demo: true })).toBeNull();
    expect(documentKey({ issues: [] })).toBeNull();
  });

  it('ponovna analiza odbacuje staro stanje iz memorije i kad pohrana nema nista', () => {
    const states = new Map<string, FindingSessionState>([['finding:x', { status: 'confirmed' }]]);
    restoreFindingDecisions(states, rezultat());
    expect(states.size).toBe(0);
  });

  it('brisu se zajedno s poviješću, a ostaju dok je ijedan zapis istog rada u njoj', () => {
    const r = rezultat();
    decideFinding(new Map(), r, ids(r)[0]!, { status: 'confirmed' });
    pruneFindingDecisions([{ documentKey: documentKey(r) }, {}]);
    expect(Object.keys(zapis())).toHaveLength(1);
    pruneFindingDecisions([{ documentKey: 's:drugi' }]);
    expect(zapis()).toEqual({});
  });

  it('povijest je jedini put pisanja u app.ts, pa nijedno brisanje ne zaobilazi odluke', () => {
    const app = readFileSync('src/ui/app.ts', 'utf8');
    expect(app.match(/safeStorageSet\(STORAGE_KEYS\.history/g)).toHaveLength(1);
    expect(app).toMatch(/function setAnalysisHistory\(history: any\[\]\)\{safeStorageSet\(STORAGE_KEYS\.history,history\);pruneFindingDecisions\(history\)/);
  });

  it('razlog je osobni tekst: nije u izvozu za Katedru, a u pohrani nema naslova rada', () => {
    const r = rezultat();
    const states = new Map<string, FindingSessionState>();
    decideFinding(states, r, ids(r)[0]!, { status: 'ignored', ignoredReason: RAZLOG });
    expect(JSON.stringify(buildLektaResult(r, { projectId: null, profileId: 'x' }, states))).not.toContain(RAZLOG);
    expect(JSON.stringify(zapis())).toContain(RAZLOG);
    expect(JSON.stringify(zapis())).not.toContain('Izmišljeni naslov');
  });

  it('ostecen zapis ne rusi rezultat', () => {
    safeStorageSet(STORAGE_KEYS.findingDecisions, { [documentKey(rezultat())!]: { a: 3, b: { status: 'ignored' }, c: null }, x: 'y' });
    expect(nakonOsvjezavanja(rezultat()).size).toBe(0);
  });
});
