// @vitest-environment node
/**
 * Migracija 0215 (agregat potraznje po profilu) mjerena nad TEKSTOM; ne izvrsava se na bazi.
 * Dio A (waitlist specijalisticki) je vec pokriven migracijom 0207 i tests/monetizacija-v1-migracija.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const RAW = readFileSync(resolve(process.cwd(), 'supabase', 'migrations', '0215_admin_profile_demand_stats.sql'), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (s: string): string => s.replace(/--[^\n]*/g, '');

function profileDemandChecks(raw: string): Record<string, boolean> {
  const sql = stripComments(raw);
  const body = /returns jsonb[\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(sql)?.[1] ?? '';
  return {
    securityDefiner: /security definer/.test(sql),
    emptySearchPath: /set search_path = ''/.test(sql),
    revokesAll: /revoke all on function admin_profile_demand_stats\(timestamptz, timestamptz, int\) from public, anon, authenticated;/.test(sql),
    grantServiceRoleOnly: /grant execute on function admin_profile_demand_stats\([^)]*\) to service_role;/.test(sql)
      && !/grant[^;]*\b(anon|authenticated|public)\b/.test(sql),
    onlyThreeEvents: /event in \('paywall_viewed', 'checkout_started', 'repair_completed'\)/.test(body),
    noPersonalColumns: !/\b(user_id|ip_hash|email|path|app_version)\b/.test(body),
    idempotent: /create or replace function admin_profile_demand_stats/.test(sql),
    limitCapped: /least\(coalesce\(p_limit, 100\), 500\)/.test(body),
  };
}

describe('0215 admin_profile_demand_stats', () => {
  it('ima ogranicen pristup i ne izlaze osobne stupce', () => {
    const c = profileDemandChecks(RAW);
    for (const [k, v] of Object.entries(c)) expect(v, k).toBe(true);
  });

  it('mutacije: izlaganje user_id, grant authenticated ili izostavljen revoke obaraju provjeru', () => {
    const mut = (from: RegExp | string, to: string): string => {
      expect(RAW.replace(from, to)).not.toBe(RAW);
      return RAW.replace(from, to);
    };
    expect(profileDemandChecks(mut(/e\.event\n    from/, 'e.event, e.path\n    from')).noPersonalColumns).toBe(false);
    expect(profileDemandChecks(mut(/to service_role;/, 'to service_role, authenticated;')).grantServiceRoleOnly).toBe(false);
    expect(profileDemandChecks(mut(/revoke all on function[^\n]*\n/, '')).revokesAll).toBe(false);
    expect(profileDemandChecks(mut(/security definer/g, '')).securityDefiner).toBe(false);
  });
});
