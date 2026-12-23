import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 401 iz /rad/ izvrsen kroz stvarni handler (Otkljucaj puni izvjestaj), ne pretrazivanjem izvora.
 * Mjeri se vidljivo ponasanje: traka isteka je prikazana, a goli toast stare poruke se ne pojavljuje.
 * Negativna kontrola: kad handler vrati ishod koji nije 401, traka ostaje skrivena.
 */
const ROOT = resolve(__dirname, '..');
const RAD = readFileSync(resolve(ROOT, 'rad', 'index.html'), 'utf8');
const DOCX = readFileSync(resolve(ROOT, 'tests', 'fixtures', 'docx', 'fer-diplomski-uskladjen.docx'));

let outcome: { kind: string } = { kind: 'unauthorized' };
vi.mock('../src/report/report-client', async (orig) => {
  const real = await orig<typeof import('../src/report/report-client')>();
  return { ...real, unlockFullReport: vi.fn(async () => outcome) };
});

vi.mock('../src/auth/session', async (orig) => {
  const real = await orig<typeof import('../src/auth/session')>();
  return { ...real, getValidAccessToken: vi.fn(async () => 'test-token') };
});

async function mountWithResult(): Promise<typeof import('../src/ui/app')> {
  localStorage.setItem('lekta.production.v2.1', JSON.stringify({
    reportEndpoint: 'https://example.test/report',
    // U ovom pokusu samo ishod otključavanja dolazi iz simuliranog odgovora.
    // Pravila FER-a učitaj iz lokalnih podataka bez poziva stvarnom poslužitelju.
    profileRulesEndpoint: '', analyticsEndpoint: '', errorEndpoint: '',
  }));
  document.body.innerHTML = RAD.slice(RAD.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '');
  const api = await import('../src/ui/app');
  api.initAnalyzerApp(document);
  const file = new File([new Uint8Array(DOCX)], 'rad.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const out = await api.loadAnalyzerDocument(file);
  expect(out.kind).toBe('accepted');
  await vi.waitFor(() => expect(document.querySelector<HTMLButtonElement>('#analyzeBtn')!.disabled).toBe(false), { timeout: 60000 });
  const analyze = document.querySelector<HTMLButtonElement>('#analyzeBtn')!;
  analyze.click();
  // Dokument nema naslovnicu, pa se fakulteti nude tek nakon odabira sveučilišta.
  const institution = document.querySelector<HTMLSelectElement>('#institutionSelect')!;
  institution.value = 'unizg';
  institution.dispatchEvent(new Event('change', { bubbles: true }));
  const unit = document.querySelector<HTMLSelectElement>('#unitSelect')!;
  unit.value = 'fer';
  unit.dispatchEvent(new Event('change', { bubbles: true }));
  const program = document.querySelector<HTMLSelectElement>('#programSelect')!;
  const racunarstvo = [...program.options].find((o) => o.value.includes('Računarstvo'));
  expect(racunarstvo).toBeDefined();
  program.value = racunarstvo!.value;
  program.dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector<HTMLButtonElement>('#profileSheetDone')!.click();
  analyze.click();
  await vi.waitFor(() => expect(document.querySelector('#resultView')!.classList.contains('hidden')).toBe(false), { timeout: 120000 });
  return api;
}

afterEach(async () => {
  (await import('../src/ui/app')).disposeAnalyzerApp(document);
  localStorage.removeItem('lekta.production.v2.1');
  document.body.innerHTML = '';
});

describe('/rad/: 401 kroz stvarni handler', () => {
  it('otkljucavanje izvjestaja s 401 prikazuje traku isteka', async () => {
    outcome = { kind: 'unauthorized' };
    await mountWithResult();
    const unlock = document.querySelector<HTMLButtonElement>('#unlockReport')!;
    expect(unlock).not.toBeNull();
    unlock.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#sessionExpired')!.classList.contains('hidden')).toBe(false);
    });
    expect(document.body.textContent).not.toContain('Prijava je potrebna za puni izvještaj.');
  }, 180000);

  it('negativna kontrola: ishod bez 401 ne otvara traku', async () => {
    outcome = { kind: 'rate_limited' };
    await mountWithResult();
    document.querySelector<HTMLButtonElement>('#unlockReport')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#toastWrap')!.textContent).toContain('Previše zahtjeva');
    });
    expect(document.querySelector('#sessionExpired')!.classList.contains('hidden')).toBe(true);
  }, 180000);
});
