// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractRepairFreeLimitDefaults, formatReport } from '../scripts/review-repair-free-limits.mjs';

const REPAIR_SOURCE = readFileSync(
  resolve(process.cwd(), 'supabase/functions/repair-docx/index.ts'),
  'utf8',
);
const BILLING_SOURCE = readFileSync(resolve(process.cwd(), 'src/report/billing-mode.ts'), 'utf8');

describe('free repair limits review', () => {
  it('reads defaults and scopes from the repair function source', () => {
    const limits = extractRepairFreeLimitDefaults(REPAIR_SOURCE, BILLING_SOURCE);

    expect(limits).toEqual([
      {
        name: 'REPAIR_FREE_MODE',
        value: 'isključen osim ako je vrijednost točno true',
        scope: 'Uključuje besplatni put popravka',
      },
      {
        name: 'REPAIR_FREE_DAILY_CAP',
        value: 10,
        scope: 'statusi free i repair_failed po korisniku u pomičnom prozoru od 24 sata',
      },
      {
        name: 'REPAIR_FREE_IP_DAILY_CAP',
        value: 40,
        scope: 'statusi free i repair_failed po IP adresi u pomičnom prozoru od 24 sata',
      },
      {
        name: 'REPAIR_FREE_TOTAL_DAILY_CAP',
        value: 200,
        scope: 'svi besplatni pokušaji svih korisnika zajedno u pomičnom prozoru od 24 sata; 0 znači nijedan',
      },
      {
        name: 'REPAIR_UNCOUNTED_DAILY_CAP',
        value: 30,
        scope: 'ishodi bez potrošnje kvote po korisniku u pomičnom prozoru od 24 sata',
      },
    ]);
  });

  it('fails closed if a limit moves or its environment expression changes', () => {
    const sourceWithoutIpCap = REPAIR_SOURCE.replace(
      "const FREE_IP_DAILY_CAP = resolveCap(Deno.env.get('REPAIR_FREE_IP_DAILY_CAP'), 40);",
      '',
    );

    expect(() => extractRepairFreeLimitDefaults(sourceWithoutIpCap, BILLING_SOURCE)).toThrow('REPAIR_FREE_IP_DAILY_CAP');
  });

  it.each([
    ['poziv s negacijom', "isRepairFree(Deno.env.get('REPAIR_FREE_MODE'))", "!isRepairFree(Deno.env.get('REPAIR_FREE_MODE'))", REPAIR_SOURCE, 'repair-docx/index.ts'],
    ['zadana vrijednost u pozivu', "Deno.env.get('REPAIR_FREE_MODE')", "Deno.env.get('REPAIR_FREE_MODE') ?? 'true'", REPAIR_SOURCE, 'repair-docx/index.ts'],
    ['uvoz iz druge datoteke', 'src/report/billing-mode.ts', 'src/report/drugo.ts', REPAIR_SOURCE, 'repair-docx/index.ts'],
    ['labavija usporedba', "return raw === 'true';", "return raw !== 'false';", BILLING_SOURCE, 'billing-mode.ts'],
    ['dodan drugi uvjet', "return raw === 'true';", "return raw === 'true' || raw === '1';", BILLING_SOURCE, 'billing-mode.ts'],
  ])('fails closed if the exact-true mode changes: %s', (_name, from, to, original, where) => {
    const changed = original.replace(from, () => to);
    expect(changed).not.toBe(original);
    const run = original === REPAIR_SOURCE
      ? () => extractRepairFreeLimitDefaults(changed, BILLING_SOURCE)
      : () => extractRepairFreeLimitDefaults(REPAIR_SOURCE, changed);
    expect(run).toThrow(`exact-true behavior in ${where}`);
  });

  it('labels the report as code defaults and does not claim live values', () => {
    const report = formatReport(extractRepairFreeLimitDefaults(REPAIR_SOURCE, BILLING_SOURCE));

    expect(report).toContain('a ne žive Supabase vrijednosti');
    expect(report).toContain('Skripta ne čita tajne');
    expect(report).toContain('REPAIR_FREE_DAILY_CAP: 10');
  });
});
