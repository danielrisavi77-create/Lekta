/**
 * POSLUZITELJ DRZI PRAVILA DRUGE OBJAVE (`rules_version_mismatch`): korisnik mora znati da pomaze
 * osvjezavanje, a ne samo da pravila "nisu ucitana". Provjera pritom ostaje opca, bez pogadjanja.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/shared/browser-storage';
import { ubaciStranicu } from './helpers/dom-fixture';

vi.mock('../src/shared/ui-boot', () => ({}));
const ishod = vi.hoisted(() => ({ reason: '' }));
vi.mock('../src/report/profile-rules-client', async (izvorno) => ({
  ...await izvorno<object>(), fetchProfileRulesWithRetry: async () => ({ kind: 'unavailable', reason: ishod.reason }),
}));

const PORUKA = 'Pravila se upravo ažuriraju. Osvježi stranicu za nekoliko minuta.';

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  localStorage.setItem(STORAGE_KEYS.production, JSON.stringify({ profileRulesEndpoint: 'https://pravila.invalid/', analyticsEndpoint: '', errorEndpoint: '' }));
  ubaciStranicu();
});
afterEach(() => { localStorage.clear(); });

it.each([['rules_version_mismatch', true], ['odgovor 503', false]])('razlog %s: uputa za osvjezavanje %s', async (reason, ima) => {
  ishod.reason = reason;
  const { initAnalyzerApp } = await import('../src/ui/app');
  initAnalyzerApp(document);
  // Bez izricitog odabira kartica trazi fakultet, pa bi upozorenje o pravilima izostalo.
  for (const [sel, v] of [['#institutionSelect', 'unizg'], ['#unitSelect', 'fpzg'], ['#programSelect', '']] as const) {
    const el = document.querySelector<HTMLSelectElement>(sel)!;
    el.value = v || [...el.options].find((o) => o.value)!.value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const kartica = () => [...document.querySelectorAll('.ap-upozorenje')].map((x) => x.textContent).join(' ');
  await vi.waitFor(() => expect(kartica()).toContain('po općim pravilima'));
  expect(kartica().includes(PORUKA)).toBe(ima);
  expect(document.querySelector('#profileNote')!.textContent!.includes(PORUKA)).toBe(ima);
});
