/**
 * OPCA PROVJERA JER PRAVILA NISU UCITANA: stvarna analiza na `/rad/`, od datoteke do povijesti i popravka.
 *
 * Kvar (2026-12-22): zapis povijesti nije govorio da su pravila izostala, pa je profil sa sluzbenim
 * pravilima (izveden iz odabira) dobio broj opce provjere kao sluzbenu ocjenu. Faza popravka je u istom
 * slucaju bila prazna. KONTROLA: ista provjera s ucitanim pravilima ocjenu zadrzava.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/shared/browser-storage';
import { buildStandaloneReport } from '../src/ui/standalone-report';
import { NEMA_SLUZBENIH_PRAVILA, OPCA_PROVJERA, ocjenaRezultata, ocjenaZaIzvoz, ocjenaZapisa, sluzbenaOcjena } from '../src/ui/official-score';
import { imaPonuduPopravka, razlogBezPopravka, renderRepairEmpty } from '../src/ui/repair-empty';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import { ubaciStranicu } from './helpers/dom-fixture';

vi.mock('../src/shared/ui-boot', () => ({}));

const PROGRAM = 'Prijediplomski studij Novinarstvo';
const DOCX = readFileSync(resolve(__dirname, 'fixtures/docx/lo-fpzg-zavrsni-neuskladjen.docx'));

async function analiziraj(pravila: 'ucitana' | 'nedostupna'): Promise<any> {
  vi.resetModules();
  localStorage.setItem(STORAGE_KEYS.production, JSON.stringify({
    // Bez endpointa lokalni provider ucita pravila; nedostizan endpoint je posten kvar.
    profileRulesEndpoint: pravila === 'ucitana' ? '' : 'https://pravila.invalid/', supabaseUrl: '', analyticsEndpoint: '', errorEndpoint: '',
  }));
  ubaciStranicu();
  const { initAnalyzerApp } = await import('../src/ui/app');
  initAnalyzerApp(document);
  const input = document.querySelector<HTMLInputElement>('#fileInput')!;
  const file = new File([DOCX], 'rad.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const btn = document.querySelector<HTMLButtonElement>('#analyzeBtn')!;
  await vi.waitFor(() => expect(document.querySelector('#wizardView')!.getAttribute('data-step')).not.toBe('1'), 15_000);
  for (const [sel, v] of [['#institutionSelect', 'unizg'], ['#unitSelect', 'fpzg'], ['#programSelect', PROGRAM], ['#workType', 'final']] as const) {
    const el = document.querySelector<HTMLSelectElement>(sel)!;
    el.value = v; expect(el.value, sel).toBe(v);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  await vi.waitFor(() => {
    if (!document.querySelector('#resultView')!.classList.contains('hidden')) return;
    if (!btn.disabled) btn.click();
    throw new Error('rezultat jos nije prikazan');
  }, { timeout: 40_000, interval: 500 });
  return vi.waitFor(() => {
    const h = JSON.parse(localStorage.getItem(STORAGE_KEYS.history) ?? '[]');
    expect(h).toHaveLength(1);
    return h[0];
  }, 10_000);
}

beforeEach(() => { localStorage.clear(); vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('bez mreze'); })); });
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); document.body.innerHTML = ''; });

const kartica = () => { document.querySelector<HTMLButtonElement>('#historyBtn')!.click(); return document.querySelector('.history-card')!; };

describe('analiza na /rad/', () => {
  it('pravila nedostupna: zapis nosi oznaku, povijest bez broja, popravak ima sljedeci korak', async () => {
    const zapis = await analiziraj('nedostupna');
    expect(zapis.opcaProvjera).toBe(true);
    expect(kartica().textContent).toContain(OPCA_PROVJERA);
    expect(kartica().querySelector('.history-score')).toBeNull();
    const mount = document.querySelector('#repairPanelMount')!;
    await vi.waitFor(() => expect(mount.textContent).toContain('Pravila tvog fakulteta nisu se učitala'), 10_000);
    expect(imaPonuduPopravka(mount)).toBe(false);
    mount.querySelector('button')!.click();
    expect(document.querySelector('#wizardView')!.classList.contains('hidden')).toBe(false);
    expect(document.querySelector('#profileSheet')!.classList.contains('hidden')).toBe(false);
  }, 90_000);

  it('KONTROLA, pravila ucitana: bez oznake, s ocjenom i ponudom popravka', async () => {
    const zapis = await analiziraj('ucitana');
    expect(zapis).not.toHaveProperty('opcaProvjera');
    expect(kartica().querySelector('.history-score')!.textContent).toBe(String(zapis.score));
    await vi.waitFor(() => expect(imaPonuduPopravka(document.querySelector('#repairPanelMount'))).toBe(true), 10_000);
  }, 90_000);
});

describe('izvoz, dijeljenje i stari zapisi', () => {
  const r = (o: object): any => ({
    file: { name: 'rad.docx', size: 1 }, profile: 'P', profileStatus: 'verified', score: 77, stats: {}, issues: [],
    checks: [{ id: 'x', title: 'Margine', status: 'pass', earned: 8, max: 8, detail: '' }], details: { profileDefinitionId: null }, ...o,
  });
  const opca = r({ settings: { rulesUnavailable: true } });

  it('izvjestaj, JSON i dijeljenje ne nose broj, a stranica rezultata ga i dalje ima', () => {
    const html = buildStandaloneReport(opca);
    expect(html).toContain(OPCA_PROVJERA);
    expect(html).not.toMatch(/77\/100|8\/8/);
    expect(ocjenaZaIzvoz(structuredClone(opca), opca)).toMatchObject({ score: null, scoreLabel: OPCA_PROVJERA });
    expect(sluzbenaOcjena(opca)).toBeNull();
    expect(ocjenaRezultata(opca)).toBe(77);
  });

  it('KONTROLA: bez oznake sve ostaje kako jest, i u starim zapisima', () => {
    const obican = r({ settings: {} });
    expect(buildStandaloneReport(obican)).toContain('77/100');
    expect(sluzbenaOcjena(obican)).toBe(77);
    const selectionIds = { unit: 'fpzg', program: PROGRAM, workType: 'final', variant: 'text' };
    const reg = VERIFIED_PROFILE_REGISTRY;
    const bezOznake = [selectionIds, { ...selectionIds, variant: 'default' }].map((s) => ocjenaZapisa(reg, { score: 77, selectionIds: s }));
    expect(bezOznake).toContain(77);
    expect(ocjenaZapisa(reg, { score: 77, opcaProvjera: true, selectionIds })).toBeNull();
  });
});

describe('prazna faza popravka', () => {
  it.each([
    [{ details: { profileDefinitionId: null } }, 'Odaberi fakultet'],
    [{ details: {}, settings: { rulesUnavailable: true } }, 'Vrati se na profil'],
    [{ details: { profileDefinitionId: 'fpzg-zavrsni' } }, null],
  ] as const)('%j', (rez, gumb) => {
    const mount = document.createElement('div');
    const naProfil = vi.fn();
    renderRepairEmpty(mount, razlogBezPopravka(rez), naProfil);
    expect(mount.querySelector('button')?.textContent ?? null).toBe(gumb);
    mount.querySelector('button')?.click();
    expect(naProfil).toHaveBeenCalledTimes(gumb ? 1 : 0);
    expect(imaPonuduPopravka(mount)).toBe(false);
    mount.append(document.createElement('div'));
    expect(imaPonuduPopravka(mount)).toBe(true);
    expect(mount.textContent).not.toContain(NEMA_SLUZBENIH_PRAVILA);
  });
});
