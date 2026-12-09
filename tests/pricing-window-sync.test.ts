// @vitest-environment node
/**
 * Audit naplate L1: zalihe u WORK_TYPE_TIERS (cijena i prozor ponovnih provjera) moraju biti
 * jednake katalogu koji 0207 upisuje u `products` (slot_<vrsta>). Sucelje cita zivi katalog
 * (liveRetailSlot), a WORK_TYPE_TIERS prikazuje samo kad katalog nije dostupan; do audita je
 * zaliha za doktorski govorila 14 dana dok je baza davala 30.
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { readTextLf } from './helpers/naplata-env';
import { WORK_TYPE_TIERS, WORK_TYPE_ORDER } from '../src/report/pricing';
import { liveRetailSlot, liveSlotWindowDays, mapProductRow } from '../src/catalog/products-catalog';

const SQL_0207 = resolve(process.cwd(), 'supabase', 'migrations', '0207_monetizacija_v1.sql');

/** Retci (id, price_eur, slot_window_days, ...) iz `values` bloka 0207; prazno ako oblik nestane. */
function catalogRows(sql: string): Map<string, { priceEur: number; windowDays: number }> {
  const out = new Map<string, { priceEur: number; windowDays: number }>();
  for (const m of sql.matchAll(/\('(slot_[a-z]+)',\s*([\d.]+),\s*(\d+),\s*\d+,\s*'[a-z0-9_]+'\)/g)) {
    out.set(m[1], { priceEur: Number(m[2]), windowDays: Number(m[3]) });
  }
  return out;
}

function windowSyncProblems(sql: string): string[] {
  const rows = catalogRows(sql);
  const problems: string[] = [];
  for (const wt of WORK_TYPE_ORDER) {
    const row = rows.get(`slot_${wt}`);
    const tier = WORK_TYPE_TIERS[wt];
    if (!row) { problems.push(`${wt}: slot_${wt} nije u 0207 katalogu`); continue; }
    if (row.windowDays !== tier.windowDays) problems.push(`${wt}: prozor ${tier.windowDays} d, baza ${row.windowDays} d`);
    if (row.priceEur !== tier.priceEur) problems.push(`${wt}: cijena ${tier.priceEur}, baza ${row.priceEur}`);
  }
  return problems;
}

describe('WORK_TYPE_TIERS zaliha = 0207 katalog (L1)', () => {
  it('svaka vrsta rada ima isti prozor i cijenu kao baza', () => {
    const sql = readTextLf(SQL_0207);
    expect(catalogRows(sql).size, 'parser mora naci slot retke').toBeGreaterThanOrEqual(WORK_TYPE_ORDER.length);
    expect(windowSyncProblems(sql)).toEqual([]);
  });

  it('negativna kontrola: stari klijentski prozor (doktorski 30 -> 14 u bazi) obara gard', () => {
    const sql = readTextLf(SQL_0207);
    const mutiran = sql.replace("('slot_doktorski', 24.99, 30, 120, 'repair_v1')", "('slot_doktorski', 24.99, 14, 120, 'repair_v1')");
    expect(mutiran).not.toBe(sql);
    expect(windowSyncProblems(mutiran)).toEqual(['doktorski: prozor 30 d, baza 14 d']);
  });
});

describe('prozor iz zivog kataloga (liveSlotWindowDays)', () => {
  const row = (id: string, windowDays: number, extra: Record<string, unknown> = {}) => mapProductRow({
    id, kind: 'slot', audience: 'retail', work_type: 'diplomski', slots_total: 1,
    slot_window_days: windowDays, purchase_window_days: 90, price_eur: 9.99, active: true, ...extra,
  });

  it('cita slot_window_days osnovnog slota, ne do_obrane iste vrste', () => {
    const katalog = [row('slot_diplomski_do_obrane', 120, { price_eur: 16.99 }), row('slot_diplomski', 21)];
    expect(liveSlotWindowDays(katalog, 'diplomski')).toBe(21);
    expect(liveRetailSlot(katalog, 'diplomski')?.priceEur, 'cijena i prozor iz istog retka').toBe(9.99);
  });

  it('bez kataloga, bez retka ili s neispravnim prozorom vraca null (sucelje pada na zalihu)', () => {
    expect(liveSlotWindowDays(null, 'diplomski')).toBeNull();
    expect(liveSlotWindowDays([row('slot_diplomski', 21)], 'doktorski')).toBeNull();
    expect(liveSlotWindowDays([row('slot_diplomski', 0)], 'diplomski')).toBeNull();
    expect(liveSlotWindowDays([row('slot_diplomski', 21, { active: false })], 'diplomski')).toBeNull();
  });
});
