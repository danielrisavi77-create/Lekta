/**
 * Gard migracije 0214 (zapis potvrde mentorova dopustenja, gen->'aiAck'). Vraca popis problema;
 * prazan je cisto. Komentari se prije provjere uklanjaju, pa zakomentiran redak ne prolazi kao
 * postojeci. Ponasanje (okidac, RPC, upsert) dokazuje scripts/katedra-ai-ack-smoke.sql u db-smoke.
 */
import { stripSqlComments } from './katedra-manuscript-sync';

function fnBody(text: string, name: string): string {
  const start = text.indexOf(`create or replace function public.${name}(`);
  return start >= 0 ? text.slice(start, text.indexOf('end $$;', start)) : '';
}

export function aiAckGuardProblems(source: string): string[] {
  const text = stripSqlComments(source);
  const problems: string[] = [];
  const rpc = fnBody(text, 'katedra_set_ai_ack');
  const guard = fnBody(text, 'katedra_projects_ai_ack_guard');

  if (!/returns jsonb\s+language plpgsql\s+security definer\s+set search_path = public, pg_temp/.test(rpc)) problems.push('definer');
  if (!/if uid is null or not public\.academic_suite_is_permanent_user\(\) then/.test(rpc)) problems.push('trajni racun');
  if (!/if p_statement_version is distinct from 'mentor-ai-v1' then\s+raise exception/.test(rpc)) problems.push('verzija izjave');
  if (!/p_capabilities <@ array\['generate_large_sections', 'generate_submission_text',\s+'paraphrase_for_submission'\]::text\[\]/.test(rpc)) problems.push('mogucnosti');
  if (!/where k\.user_id = uid and \(k\.project_id = p_project_id or k\.guest_project_id = p_project_id\)/.test(rpc)) problems.push('vlasnik');
  if (!/'at', to_char\(now\(\) at time zone 'utc'/.test(rpc)) problems.push('posluziteljsko vrijeme');
  if (!/perform set_config\('katedra\.ai_ack_writer', 'rpc', true\);\s+[^]*?update public\.katedra_projects[^]*?perform set_config\('katedra\.ai_ack_writer', '', true\);/.test(rpc)) problems.push('guc');

  for (const stmt of text.split(';')) {
    if (/^\s*grant execute on function public\.katedra_set_ai_ack\b/.test(stmt) && /\bto\b[^]*\b(anon|public)\b/.test(stmt)) {
      problems.push('anon execute');
    }
  }
  if (!/revoke all on function public\.katedra_set_ai_ack\(text, text, text\[\], text\) from public, anon;/.test(text)) problems.push('revoke rpc');

  if (/security definer/.test(guard)) problems.push('okidac definer');
  if (!/if current_setting\('katedra\.ai_ack_writer', true\) is not distinct from 'rpc'\s+or current_user = 'service_role' then\s+return new;/.test(guard)) problems.push('iznimka okidaca');
  if (!/where k\.user_id = new\.user_id and k\.guest_project_id = new\.guest_project_id;/.test(guard)) problems.push('upsert usporedba');
  if (!/raise exception 'katedra_ai_ack_rpc_only[^']*'\s+using errcode = '42501';/.test(guard)) problems.push('greska okidaca');
  if (!/create trigger katedra_projects_ai_ack_guard\s+before insert or update on public\.katedra_projects\s+for each row execute function public\.katedra_projects_ai_ack_guard\(\);/.test(text)) problems.push('registracija okidaca');
  return problems;
}
