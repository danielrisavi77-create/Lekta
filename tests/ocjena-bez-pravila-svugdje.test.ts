/**
 * PROFIL BEZ SLUZBENIH PRAVILA (razina dokaza E) NIGDJE NE POKAZUJE BROJ: povijest, izvoz, dijeljenje.
 * Kvar (2026-12-22): vrh rezultata je vec sutio, a povijest i preuzeti izvjestaj su za isti rad pisali
 * 100/100. Zapis povijesti nema id profila, pa se profil izvodi iz spremljenog odabira.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildStandaloneReport } from '../src/ui/standalone-report';
import { NEMA_SLUZBENIH_PRAVILA, PREMA_MENTORU, imaSluzbenaPravila, ocjenaRezultata, ocjenaZaIzvoz, ocjenaZapisa } from '../src/ui/official-score';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import { buildFindingViewModels } from '../src/ui/finding-view-model';
import { STORAGE_KEYS } from '../src/shared/browser-storage';
import { ubaciStranicu } from './helpers/dom-fixture';

vi.mock('../src/shared/ui-boot', () => ({}));

const profil = (id: string) => (VERIFIED_PROFILE_REGISTRY as any[]).find((p) => p.id === id)!;
/** Odabir koji se u povijesti sprema za dani profil. */
function odabir(id: string) {
  const p = profil(id);
  return { unit: p.unitId, program: p.programs[0], workType: p.workTypes[0], variant: p.variant ?? 'default' };
}
const E = 'fer-diplomski';
const A = (VERIFIED_PROFILE_REGISTRY as any[]).find((p) => p.programs?.length && imaSluzbenaPravila(p.id) && ocjenaZapisa(VERIFIED_PROFILE_REGISTRY, { score: 1, selectionIds: odabir(p.id) }) === 1)!.id as string;
const rezultat = (id: string | null): any => ({
  file: { name: 'rad.docx', size: 10 }, profile: 'Profil', profileStatus: 'partial', score: 100, issueTotal: 1,
  stats: { words: 5000, references: 1, citations: 1 }, categories: {}, submission: null,
  checks: [{ id: 'x', category: 'formatting', title: 'Margine', status: 'pass', earned: 8, max: 8, detail: '' }],
  issues: [{ severity: 'error', category: 'formatting', title: 'Font odstupa', detail: 'd', where: '' }],
  details: { profileDefinitionId: id },
});

describe('ocjena bez sluzbenih pravila', () => {
  it('SENTINEL: probni profili stvarno postoje i odabir ih pogadja', () => {
    expect(ocjenaZapisa(VERIFIED_PROFILE_REGISTRY, { score: 80, selectionIds: odabir(A) })).toBe(80);
    expect(profil(E)).toBeTruthy();
  });

  it('zapis povijesti: razina E, opci odabir i stari zapis bez odabira nemaju ocjenu', () => {
    expect(ocjenaZapisa(VERIFIED_PROFILE_REGISTRY, { score: 100, selectionIds: odabir(E) })).toBeNull();
    expect(ocjenaZapisa(VERIFIED_PROFILE_REGISTRY, { score: 100 })).toBeNull();
    expect(ocjenaZapisa(VERIFIED_PROFILE_REGISTRY, { score: null, selectionIds: odabir(A) })).toBeNull();
  });

  it('preuzeti izvjestaj', () => {
    const html = buildStandaloneReport(rezultat(E));
    expect(html).toContain(NEMA_SLUZBENIH_PRAVILA);
    expect(html).not.toContain('100/100');
    expect(html).not.toContain('8/8');
    expect(html).not.toContain('Službene tehničke provjere');
    expect(buildStandaloneReport(rezultat(A))).toContain('100/100');
  });

  it('preuzeti JSON nosi razlog umjesto broja, a rezultat u aplikaciji ostaje isti', () => {
    const r = rezultat(E);
    const kopija = ocjenaZaIzvoz(structuredClone(r), r);
    expect(kopija).toMatchObject({ score: null, scoreLabel: NEMA_SLUZBENIH_PRAVILA });
    expect(r.score).toBe(100);
    expect(ocjenaRezultata(r)).toBeNull();
    const a = rezultat(A);
    expect(ocjenaZaIzvoz(structuredClone(a), a).score).toBe(100);
  });

  it('audiovizualni zavrsni: umjesto ocjene stoji da format odreduje mentor', () => {
    const r = rezultat('fpzg-novinarstvo-zavrsni-av');
    expect(ocjenaRezultata(r)).toBeNull();
    const html = buildStandaloneReport(r);
    expect(html).toContain(PREMA_MENTORU);
    expect(html).not.toContain('100/100');
    expect(ocjenaRezultata(rezultat('fpzg-novinarstvo-zavrsni-tekst'))).toBe(100);
  });

  it('izvoz: zanemaren nalaz ima svoj naslov i ne broji se u probleme', () => {
    const r = rezultat(A);
    const id = buildFindingViewModels(r)[0].id;
    const html = buildStandaloneReport(r, undefined, buildFindingViewModels(r, new Map([[id, { status: 'ignored', ignoredReason: 'x' }]])));
    expect(html).toContain('Zanemareni nalazi');
    expect(html).toContain('Nema prijavljenih problema.');
    expect(buildStandaloneReport(r)).not.toContain('Zanemareni nalazi');
  });
});

describe('povijest na /rad/', () => {
  beforeEach(() => { localStorage.clear(); });
  it('isti broj u zapisu, ocjena samo uz profil sa sluzbenim pravilima; zapis se ne mijenja', async () => {
    localStorage.setItem(STORAGE_KEYS.production, JSON.stringify({ profileRulesEndpoint: '', analyticsEndpoint: '', errorEndpoint: '' }));
    const zapis = (id: string, score: number) => ({ id, generatedAt: '2026-12-01T10:00:00.000Z', fileName: `${id}.docx`, profile: id, profileStatus: 'partial', score, issues: 0, selectionIds: odabir(id) });
    const povijest = JSON.stringify([zapis(E, 100), zapis(A, 83)]);
    localStorage.setItem(STORAGE_KEYS.history, povijest);
    ubaciStranicu();
    const { initAnalyzerApp } = await import('../src/ui/app');
    initAnalyzerApp(document);
    document.querySelector<HTMLButtonElement>('#historyBtn')!.click();
    const [prva, druga] = [...document.querySelectorAll('.history-card')];
    expect(prva.textContent).toContain(NEMA_SLUZBENIH_PRAVILA);
    expect(prva.querySelector('.history-score')).toBeNull();
    expect(druga.querySelector('.history-score')!.textContent).toBe('83');
    expect(localStorage.getItem(STORAGE_KEYS.history)).toBe(povijest);
  });
});

/**
 * Popis mjesta nije dovoljan: novo mjesto koje ispise `r.score` izravno vratilo bi kvar. U `app.ts`
 * se zato broji svaka interpolacija ocjene u tekst; dopustene su samo one ispod uvjeta `ocjenjuje`
 * (serverski popravak) i raspis bodova koji bez ocjene odustaje na prvom retku.
 */
const IZRAVNA = /\$\{\s*(?:r|res|x|currentResult)\??\.score\b[^}]*\}/g;
const DOPUSTENO = ['${r.score}', '${r.score}', '${res.score}', '${res.score}'];
const izravni = (src: string): string[] => (src.match(IZRAVNA) ?? []).sort();
describe('app.ts ne ispisuje sirovu ocjenu', () => {
  const src = readFileSync(resolve(__dirname, '../src/ui/app.ts'), 'utf8');
  it('BASELINE', () => {
    expect(izravni(src)).toEqual(DOPUSTENO);
    expect(src).toMatch(/if\(ocjenaRezultata\(r\)==null\|\|!Array\.isArray\(r\.checks\)\)return '';/);
    expect(src).toMatch(/const scoreLine=!ocjenjuje\?''/);
    expect(src).toMatch(/const ceilingHtml=\(ocjenjuje&&/);
  });
  it('KONTROLA: novi izravni ispis obara gard', () => {
    expect(izravni(`${src}\nconst x=\`\${r.score}/100\`;`)).not.toEqual(DOPUSTENO);
  });
});
