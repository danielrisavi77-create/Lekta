/**
 * Gard migracije 0213 (sinkronizacija Katedrinog rukopisa). Vraca popis problema; prazan je cisto.
 * Komentari se prije provjere uklanjaju, pa zakomentiran redak ne prolazi kao postojeci.
 */
export function stripSqlComments(source: string): string {
  return source.replace(/\r/g, '').replace(/--[^\n]*/g, '').toLowerCase();
}

export function manuscriptSyncProblems(source: string): string[] {
  const text = stripSqlComments(source);
  const problems: string[] = [];
  if (!/alter table public\.katedra_manuscript_sync enable row level security;/.test(text)) problems.push('rls');
  if (!/revoke all on table public\.katedra_manuscript_sync from public, anon, authenticated;/.test(text)) problems.push('revoke tablice');
  for (const stmt of text.split(';')) {
    if (/^\s*grant\b/.test(stmt) && /on table public\.katedra_manuscript_sync\b/.test(stmt)
      && /\bto\b[^]*\b(authenticated|anon)\b/.test(stmt) && /\b(insert|update|all)\b/.test(stmt.split(' on ')[0])) {
      problems.push('izravni upis');
    }
    if (/^\s*grant execute on function public\.katedra_put_manuscript\b/.test(stmt) && /\bto\b[^]*\b(anon|public)\b/.test(stmt)) {
      problems.push('anon execute');
    }
  }
  const start = text.indexOf('create or replace function public.katedra_put_manuscript');
  const fn = start >= 0 ? text.slice(start, text.indexOf('end $$;', start)) : '';
  if (!/security definer\s+set search_path = public, pg_temp/.test(fn)) problems.push('definer');
  if (!fn.includes('academic_suite_is_permanent_user()')) problems.push('trajni racun');
  if (!/if current_row\.revision <> p_base_revision then\s+return jsonb_build_object\('status', 'conflict'/.test(fn)) problems.push('konflikt');
  if (!/revoke all on function public\.katedra_put_manuscript\([^)]*\) from public, anon;/.test(text)) problems.push('revoke rpc');
  if (!/user_id uuid not null references auth\.users\(id\) on delete cascade/.test(text)) problems.push('kaskada brisanja');
  const finalizeStart = text.indexOf('create or replace function public.academic_account_deletion_finalize')
  const finalize = finalizeStart >= 0 ? text.slice(finalizeStart, text.indexOf('end $$;', finalizeStart)) : ''
  if (!/foreach v_tbl in array array\[[^\]]*'katedra_manuscript_sync'[^\]]*\] loop/.test(finalize)) problems.push('brisanje racuna')
  if (!/foreach v_tbl in array array\[[^\]]*'katedra_manuscript_sync_optout'[^\]]*\] loop/.test(finalize)) problems.push('brisanje odjave')
  if (!/opted_out_at >= p_consent_at\) then\s+return jsonb_build_object\('status', 'opted_out'\)/.test(fn)) problems.push('odjava')
  if (!/>= 50 then\s+return jsonb_build_object\('status', 'limit'\)/.test(fn)) problems.push('granica redaka')
  if (!/values \(uid, p_project_key, \(extract\(epoch from clock_timestamp\(\)\) \* 1000\)::bigint,/.test(fn)) problems.push('revizija pri ponovnom stvaranju')
  return problems;
}
