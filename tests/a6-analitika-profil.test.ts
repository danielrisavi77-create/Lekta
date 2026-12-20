// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeAnalyticsEventData } from '../src/analytics/event-sanitizer';
import { journeyContext, journeyContextFor } from '../src/analytics/journey-context';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import workTypeLabels from '../data/work-type-labels.json';
import { WORK_TYPE_ORDER } from '../src/report/pricing';
import { once, withMutants } from './helpers/source-mutant';

/**
 * A6 PR2: `paywall_viewed`, `checkout_started` i `repair_completed` nose `profileId` (javni id
 * profila fakulteta, ne osobni podatak) i `workType` (naplatna vrsta rada). Oba kljuca imaju
 * zatvoren oblik u zajednickom browser+Edge sanitizeru.
 */
const KORIJEN = join(__dirname, '..');
const DOGADAJI = ['paywall_viewed', 'checkout_started', 'repair_completed'] as const;

describe('A6 profileId i workType u dogadjajima toka', () => {
  it.each(DOGADAJI)('%s: sanitizer propusta profil i vrstu rada', () => {
    expect(sanitizeAnalyticsEventData({ profileId: 'fpzg-diplomski', workType: 'diplomski', count: 2 }))
      .toEqual({ profileId: 'fpzg-diplomski', workType: 'diplomski', count: 2 });
  });

  it('odbacuje nedopustenu vrstu rada i profileId nedopustenog oblika', () => {
    expect(sanitizeAnalyticsEventData({ workType: 'Ivan Horvat diplomski' })).toEqual({});
    expect(sanitizeAnalyticsEventData({ workType: 'magisterij' })).toEqual({});
    expect(sanitizeAnalyticsEventData({ profileId: 'Ivan Horvat, ivan@example.com' })).toEqual({});
    expect(sanitizeAnalyticsEventData({ profileId: '../../etc/passwd' })).toEqual({});
    expect(sanitizeAnalyticsEventData({ profileId: '' })).toEqual({});
    expect(sanitizeAnalyticsEventData({ profileId: 'a'.repeat(81) })).toEqual({});
  });

  it('ogranicenje oblika ne odbacuje nijedan stvarni id profila ni oznaku vrste rada', () => {
    const ids = (VERIFIED_PROFILE_REGISTRY as unknown as Array<{ id: string }>).map((p) => p.id);
    expect(ids.length).toBeGreaterThan(100);
    expect(ids.filter((id) => sanitizeAnalyticsEventData({ profileId: id }).profileId !== id)).toEqual([]);
    const oznake = [...Object.keys(workTypeLabels), ...WORK_TYPE_ORDER];
    expect(oznake.filter((wt) => sanitizeAnalyticsEventData({ workType: wt }).workType !== wt)).toEqual([]);
  });

  it('journeyContext: samo stvarne vrijednosti, nikad izmisljena zadana', () => {
    expect(journeyContext('fpzg-diplomski', 'graduate')).toEqual({ profileId: 'fpzg-diplomski', workType: 'diplomski' });
    expect(journeyContext('seminarski', 'seminarski')).toEqual({ profileId: 'seminarski', workType: 'seminarski' });
    expect(journeyContext('', 'nepoznato')).toEqual({});
    expect(journeyContext(null, undefined)).toEqual({});
    expect(journeyContextFor(null)).toEqual({});
    expect(journeyContextFor({ details: { profileDefinitionId: null }, settings: { workType: 'doctoral' } })).toEqual({ workType: 'doktorski' });
  });

  it('sva tri dogadjaja se u izvoru emitiraju s journeyContext', () => {
    const app = readFileSync(join(KORIJEN, 'src/ui/app.ts'), 'utf8');
    const panel = readFileSync(join(KORIJEN, 'src/ui/repair-panel.ts'), 'utf8');
    expect(app).toMatch(/trackEvent\('paywall_viewed',journeyContextFor\(currentResult\)\)/);
    expect(app).toMatch(/trackEvent\('checkout_started',\{product:productId,\.\.\.journeyContextFor\(currentResult\)\}\)/);
    expect(app).toMatch(/trackEvent\('repair_completed',\{[^}]*\.\.\.journeyContextFor\(r\)\}\)/);
    expect(panel).toMatch(/'repair_completed', \{[^}]*\.\.\.journeyContext\(/);
  });

  it('mutacija: bez kljuca workType u allowlisti test pada', async () => {
    const propusta = (mod: any) => mod.sanitizeAnalyticsEventData({ profileId: 'fpzg-diplomski', workType: 'diplomski' });
    const ocekivano = { profileId: 'fpzg-diplomski', workType: 'diplomski' };
    expect(await withMutants([{ relative: 'src/analytics/event-sanitizer.ts' }], propusta)).toEqual(ocekivano);
    const bezKljuca = await withMutants(
      [{ relative: 'src/analytics/event-sanitizer.ts', mutate: (s) => once(s, "'package', 'profileId', 'workType',", "'package', 'profileId',") }],
      propusta,
    );
    expect(bezKljuca).not.toEqual(ocekivano);
    const bezOblika = await withMutants(
      [{ relative: 'src/analytics/event-sanitizer.ts', mutate: (s) => once(s, "if (key === 'workType' && !isAnalyticsWorkType(value)) continue;", '') }],
      (mod: any) => mod.sanitizeAnalyticsEventData({ workType: 'proizvoljan tekst' }),
    );
    expect(bezOblika).not.toEqual({});
  });
});
