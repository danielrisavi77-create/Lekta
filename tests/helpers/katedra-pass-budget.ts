/**
 * Gard migracije 0215 (AI potrosnja po Katedra Passu). Vraca popis problema; prazan je cisto.
 * Komentari se prije provjere uklanjaju, pa zakomentiran redak ne prolazi kao postojeci.
 * Ponasanje (proracun, dnevni strop, ogranicenje brzine, prava) dokazuje
 * scripts/katedra-pass-budget-smoke.sql u db-smoke.
 */
import { stripSqlComments } from './katedra-manuscript-sync';

function fnBody(text: string, signature: string): string {
  const start = text.indexOf(`create or replace function public.${signature}`);
  return start >= 0 ? text.slice(start, text.indexOf('$$;', text.indexOf('as $$', start) + 5)) : '';
}

export function passBudgetProblems(source: string): string[] {
  const text = stripSqlComments(source.replace(/\r\n?/g, '\n'));
  const problems: string[] = [];
  const v3 = fnBody(text, 'katedra_reserve_request(\n  p_user uuid,\n  p_request_id text,\n  p_estimated_charge bigint,\n  p_project_id uuid');
  const legacy = fnBody(text, 'katedra_reserve_request(\n  p_user uuid,\n  p_request_id text,\n  p_estimated_charge bigint default 0');
  const daily = fnBody(text, 'katedra_daily_charge(');
  const spent = fnBody(text, 'katedra_pass_pool_spent(');

  if (!/insert into public\.katedra_pass_budgets[^;]*on conflict \(work_type\) do nothing/.test(text)) problems.push('seed');
  if (!/alter table public\.katedra_pass_budgets enable row level security/.test(text)) problems.push('rls');
  if (!/security definer\s+set search_path = public, pg_temp/.test(v3)) problems.push('definer');
  if (!/if coalesce\(current_setting\('request\.jwt\.claim\.role', true\), ''\) <> 'service_role' then/.test(v3)) problems.push('service_role');
  if (!/p\.id = p_project_id and p\.user_id = p_user and p\.deleted_at is null/.test(v3)) problems.push('vlasnik');
  if (!/if spent \+ p_estimated_charge > pass_budget then\s+return jsonb_build_object\(\s+'status', 'budget'/.test(v3)) problems.push('budget');
  if (!/if window_count >= 8 then\s+return jsonb_build_object\('status', 'rate'\);/.test(v3)) problems.push('rate');
  if (!/if pass_budget is null then\s+raise exception/.test(v3)) problems.push('bez proracuna');
  if (/'status', 'rate'[^;]*pass_budget/.test(v3)) problems.push('budget kao rate');
  if (!/if daily_charge \+ p_estimated_charge > 100000 then\s+return jsonb_build_object\('status', 'rate'\);/.test(legacy)) problems.push('stari strop');
  if (!/r\.pass_entitlement_id is null/.test(daily)) problems.push('dnevni bez Passa');
  if (/p_project_id uuid\s+default\b/.test(text)) problems.push('preopterecenje');
  if (!/select array_agg\(e\.id order by e\.created_at, e\.id\) into pass_ids/.test(v3)) problems.push('skup Passova');
  if (!/else sum\(b\.budget_units\) end::bigint/.test(v3)) problems.push('zbroj proracuna');
  if (!/count\(\*\) filter \(where b\.budget_units is null\) > 0 then null/.test(v3)) problems.push('skup bez proracuna');
  if (!/add column if not exists project_id uuid references public\.academic_projects\(id\) on delete set null;/.test(text)) problems.push('kaskada projekta');
  if (!/r\.request_id = b\.request_id and r\.pass_entitlement_id is not null/.test(spent)) problems.push('tudi Pass');
  if (!/r\.status = 'reserved' and r\.created_at >= now\(\) - interval '24 hours'/.test(spent)) problems.push('zastarjela procjena');

  for (const stmt of text.split(';')) {
    if (/^\s*grant\b/.test(stmt) && /katedra_(reserve_request|daily_charge|pass_spent|pass_pool_spent|pass_budgets)/.test(stmt) && /\bto\b[^]*\b(anon|authenticated|public)\b/.test(stmt)) {
      problems.push('klijentski grant');
    }
  }
  return problems;
}
