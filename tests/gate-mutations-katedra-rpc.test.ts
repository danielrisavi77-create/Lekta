// @vitest-environment node
/**
 * Mutacije 0218 do 0228 (naplata, privatnost, uloga): iz IZVORA migracije makne se jedna zastita, a smoke
 * mora pasti tocno na tvrdnji o njoj.
 */
import { describe, expect, it } from 'vitest';
import { katalogNakonNiza, pokreniKatedraRpcSmoke } from './helpers/katedra-rpc-sql';
import { ROK_SQL } from './helpers/monetizacija-mutations';

const U = '0218_katedra_uloga_poziva.sql';
const B = '0219_katedra_pass_budget.sql';
const A = '0220_katedra_authorize_project_ai.sql';
const R = '0221_katedra_pass_refunds.sql';
const W = '0222_katedra_withdrawal.sql';
const D = '0223_katedra_brisanje_racuna_dopuna.sql';
const M = '0224_katedra_material_custody.sql';
const C = '0225_katedra_payload_retention.sql';
const N = '0226_katedra_naplata_poravnanje.sql';
const P = '0227_katedra_pass_povrat_i_kupnja.sql';
const G = '0228_katedra_agentni_radnik.sql';

/** ime, migracija, iz, u, ocekivana tvrdnja */
const mutanti: Array<[string, string, string, string, string]> = [
  ['stara postavka ima prednost', U,
    "when nullif(current_setting('request.jwt.claims', true), '') is not null",
    "when nullif(current_setting('request.jwt.claim.role', true), '') is null", 'uloga: claims presuduje'],
  ['authorize bez provjere uloge', A, "if public.katedra_request_role() <> 'service_role' then", 'if false then', 'uloga: authorize odbija'],
  ['authorize otvoren klijentu', A, 'uuid) to service_role;', 'uuid) to service_role, authenticated;', 'authenticated smije izvrsiti katedra_authorize_project_ai'],
  ['authorize bez vlasnistva', A, 'where p.id = p_project_id and p.user_id = p_user and p.deleted_at is null', 'where p.id = p_project_id', 'starter: tudi projekt'],
  ['starter anonimnom racunu', A, 'and u.is_anonymous is false', '', 'starter: anonimni racun'],
  ['starter ne odbija potrosnju projekta', A, 'least(c_starter - v_spent, coalesce(v_wallet, 0))', 'least(c_starter, coalesce(v_wallet, 0))', 'starter: novac drugog projekta'],
  ['starter bez zastite od istodobnosti', B, "and r.status = 'reserved' and r.created_at >= now() - interval '5 minutes'", 'and false', 'starter: drugi istodobni zahtjev'],
  ['iscrpljen proracun prolazi', B, 'if spent + p_estimated_charge > pass_budget then', 'if false then', 'Pass: iscrpljen proracun'],
  ['Pass bez iznosa je neogranicen', B, "raise exception 'Pass budget is not configured for project %', p_project_id using errcode = 'P0001';", 'pass_budget := 9000000000;', 'Pass bez iznosa proracuna'],
  ['reserve bez vlasnistva', B, 'where p.id = p_project_id and p.user_id = p_user and p.deleted_at is null', 'where p.id = p_project_id', 'Pass: tudi projekt'],
  ['dva radnika dobivaju isti povrat', R, 'if item.lease_until>now() then return null; end if;', '', 'povrat: drugi radnik'],
  ['povrat bez vlasnika projekta', R, 'where id=p_project_id and user_id<>p_user_id', 'where false', 'povrat: tudi projekt'],
  ['ishod povrata bez najma', R, "where session_id=p_session_id and lease_token=p_lease_token and lease_until>now() and status<>'succeeded'\n      and (refund_id", "where session_id=p_session_id and status<>'succeeded'\n      and (refund_id", 'povrat: krivi najam'],
  ['otvoren povrat se smije zamijeniti', R, "status in('failed','canceled') and p_refund_id", 'p_refund_id', 'povrat: otvoreni povrat se ne zamjenjuje'],
  ['propao povrat se ne moze zamijeniti', R, "status in('failed','canceled') and p_refund_id", 'false and p_refund_id', 'Refund lease or identity changed'],
  ['zamjena povrata bez traga', R, 'when refund_id<>p_refund_id then previous_refund_ids||refund_id', 'when false then previous_refund_ids', 'povrat: zamjena propalog uz trag'],
  ['zamijenjeni povrat se vraca', R, ' and p_refund_id<>all(previous_refund_ids)', '', 'povrat: zamijenjeni se ne vraca'],
  ['razlika od naplate umjesto od skinutog', N, 'v_paid := coalesce(existing.wallet_charged, existing.charged);', 'v_paid := existing.charged;', 'mali novcanik: vraca se samo stvarno skinuto'],
  ['zatvaranje pamti punu naplatu kao skinutu', B, 'wallet_charged = v_taken', 'wallet_charged = v_charge', 'mali novcanik: pamti se stvarno skinuto'],
  ['naplata iznad novcanika bez granice', N, 'least(p_charged - v_paid, greatest(v_balance, 0))', 'p_charged - v_paid', 'mali novcanik: veca stvarna potrosnja'],
  ['klijent upisuje raskid izravno', W, 'grant select on table public.withdrawal_requests to authenticated;', "grant select, insert on table public.withdrawal_requests to authenticated;\ndrop policy if exists smoke_ins on public.withdrawal_requests;\ncreate policy smoke_ins on public.withdrawal_requests for insert to authenticated with check (true);", 'authenticated ne upisuje raskid izravno'],
  ['commit tudeg zahtjeva', W, "where w.id = p_request_id and w.user_id = p_user and w.app = 'katedra'", "where w.id = p_request_id and w.app = 'katedra'", 'raskid: tudi zahtjev'],
  ['bez limita raskida', W, ') >= 3 then', ') >= 300 then', 'raskid: najvise 3'],
  ['istekli najam blokira', W, "and v_row.lease_until > now())", ')', 'raskid: istekli najam'],
  ['otvoren povrat ne zaustavlja brisanje racuna', D, "and f.status <> 'succeeded'", 'and false', 'brisanje racuna: otvoren povrat'],
  ['brisanje racuna ne zna nove tablice', D, ",\n    'katedra_pass_refunds', 'katedra_withdrawal_reservations', 'withdrawal_requests'", '', 'nisu u potpunosti obrisani'],
  ['popis materijala bez Passa', M, "  ) then\n    raise exception 'An active exact Katedra Pass is required to list payloads'", "  ) and false then\n    raise exception 'An active exact Katedra Pass is required to list payloads'", 'materijal: popis za rad trazi'],
  ['materijal dulje od 72 sata', M, "now()+interval '71 hours',p_consent_version", "now()+interval '96 hours',p_consent_version", 'Payload retention exceeds 72 hours'],
  ['objava bez dokaza uploada', M, 'if new.material_upload_complete and not old.material_upload_complete then', 'if false then', 'materijal: objava mimo RPC-a'],
  ['neobjavljen materijal citljiv', M, "      and (m.material_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'\n        or (m.material_consent_version='material-storage-v1' and m.material_consent_at is not null and m.material_upload_complete))\n", '', 'materijal: neobjavljen se ne cita'],
  ['klijent salje u bucket', M, "for insert to authenticated\n  with check (bucket_id <> 'katedra-temporary-materials');", 'for insert to authenticated\n  with check (true);', 'materijal: klijent ne salje'],
  ['potvrda brisanja bez brisanja', M, "\n    and public.katedra_payload_objects(m.storage_bucket, m.storage_path, m.manifest_path) = 0;\n  get diagnostics", ";\n  get diagnostics", 'materijal: potvrda bez stvarnog brisanja'],
  ['srusen upload blokira brisanje zauvijek', M, "      and u.started_at > now() - interval '15 minutes'", '', 'materijal: srusen upload spreman nakon 15 minuta'],
  ['upload u tijeku spreman za brisanje', M, "      and u.started_at > now() - interval '15 minutes'", 'and false', 'materijal: upload u tijeku'],
  ['red brisanja zaboravlja povucene', C, 'and (m.deleted_at is not null or m.deletion_requested_at is not null or m.expires_at <= p_now)', 'and m.deleted_at is null and m.expires_at <= p_now', 'red brisanja: istekla i povucena'],
  ['red brisanja uzima zive', C, 'or m.expires_at <= p_now)', 'or true)', 'red brisanja: istekla i povucena'],
  ['okidac opsega cita new.mode nad manifestom', M, "if tg_table_name = 'agent_runs' then\n    if new.mode = 'autonomous'", "if true then\n    if new.mode = 'autonomous'", 'has no field "mode"'],
  ['naplata nestaje s projektom', B, '  drop constraint if exists katedra_billing_attempts_project_id_fkey;', '  alter column project_id set not null;', 'besplatni AI: naplata prezivi'],
  ['starter bez granice po racunu', A, '>= (select s.starter_projects from public.katedra_billing_settings s)', '>= 100000', 'besplatni AI: 30 krugova'],
  ['nedokazana potrosnja je besplatna', B, "else ceil(coalesce(a.estimated_charge, a.charged) * v_percent / 100.0)::bigint end;", 'else 0 end;', 'poravnanje: sljedeca rezervacija zatvara'],
  ['svjeza procjena se zatvara odmah', B, '      and b.created_at < now() - make_interval(hours => v_hours)\n', '', 'poravnanje: svjeza procjena'],
  ['obrisan projekt ponistava naplatu', N, 'and (r.project_id = p_project_id or r.project_id is null)', 'and false', 'Project is missing or is not owned by the billing user'],
  ['tudi projekt kroz rezervaciju', N, "where r.request_id = p_request_id and r.user_id = p_user\n        and (r.project_id = p_project_id or r.project_id is null)\n", 'where true\n', 'usred odgovora: bez rezervacije'],
  ['stvarna potrosnja ne ispravlja procjenu', N, "if existing.status not in ('settled', 'pending_reconciliation') then", 'if true then', 'poravnanje: stvarna potrosnja stigla'],
  ['ispravak tereti dvaput', N, "if existing.status = 'settled' then v_paid := coalesce(existing.wallet_charged, existing.charged); end if;", '', 'poravnanje: tereti se samo razlika'],
  ['druga uplata preuzima aktivan Pass', P, "or public.katedra_pass_purchase_state(p_user_id, p_project_id) ->> 'status' = 'active' then", 'or false then', 'Pass: druga uplata za isti projekt ne zakljucava'],
  ['druga uplata preuzima bravu usred dodjele', P, "or l.updated_at < now() - interval '4 days'", 'or true', 'dok dodjela traje'],
  ['uplata bez Passa drzi bravu zauvijek', P, "or l.updated_at < now() - interval '4 days'", '', 'Paid project lock snapshot does not match'],
  ['povrat u tijeku otpusta bravu', P, "f.session_id = l.payment_id and f.status = 'succeeded'", 'f.session_id = l.payment_id', 'povrat u tijeku jos drzi'],
  ['stari dogadaj vraca bravu', P, "or exists (select 1 from public.entitlements e where e.provider = 'stripe' and e.order_id = p_payment_id)", '', 'ponovljen stari dogadaj'],
  ['povrat po PaymentIntentu ne nalazi Pass', P, 'where p.session_id = p_session_id or p.payment_intent_id = p_payment_intent_id', 'where false', 'gasenje: po PaymentIntentu'],
  ['povrat prije dodjele se zaboravi', P, "new.status := 'refunded';", 'null;', 'gasenje: kasna dodjela'],
  ['brisanje racuna gubi 0213', D, "'katedra_manuscript_sync', 'katedra_manuscript_sync_optout',\n", '', '0213 (sinkronizirani rukopis)'],
  ['stara rezervacija blokira brisanje racuna', D, "\n        and r.created_at >= now() - interval '24 hours')", ')', 'brisanje racuna: pocetak'],
  ['obrisan projekt sprjecava povrat', R, 'if exists(select 1 from public.academic_projects where id=p_project_id and user_id<>p_user_id) then', 'if not exists(select 1 from public.academic_projects where id=p_project_id and user_id=p_user_id) then', 'Refund project owner mismatch'],
  ['istek potvrduje dok upload traje', M, '\n    and not public.katedra_payload_upload_in_progress(m.manifest_id);', ';', 'materijal: upload u tijeku nije spreman'],
  ['ciscenje dira zivu datoteku', C, 'and m.content_deleted_at is null\n    )', 'and false\n    )', 'sirocad:'],
  // 0223 do 0226 i 0228: zastite iz #57 i njihove nove grane.
  ['potpisana adresa nadzivi opoziv', M, "or storage.allow_any_operation(array[", "or true or storage.allow_any_operation(array[", 'materijal: potpisana adresa'],
  ['brisanje racuna ne potvrduje kopije', D, 'where m.user_id = p_user_id and m.content_deleted_at is null;', 'where false;', 'Physical payload cleanup must finish'],
  ['brisanje racuna zaboravlja izvrsenja', D, ",\n    'agent_provider_executions'", '', 'nisu u potpunosti obrisani'],
  ['dokaz o datoteci se smije obrisati', M, "    raise exception 'Physical payload cleanup must finish before removing its evidence' using errcode='40901';", '    null;', 'brisanje projekta: ziva kopija'],
  ['kopija uz run bez pristanka', M, "  if not found or r.snapshot_consent_version is distinct from 'agentic-snapshot-v1'\n    or r.snapshot_consent_at is null or r.status not in ('initializing','pending','running','paused','blocked') then\n    raise exception 'Run payload consent is absent or revoked'", "  if false then\n    raise exception 'Run payload consent is absent or revoked'", 'radnik: kopija uz run trazi pristanak'],
  ['rok iznad 72 sata', M, "new.expires_at>now()+interval '72 hours'", 'false', 'cuvar: rok iznad 72 sata'],
  ['povlacenje ne dira run', M, '    perform public.revoke_agent_run_consent(p_user_id,p_project_id,affected_run);', '    null;', 'opoziv:'],
  ['tudi opoziv', M, "    raise exception 'Consent withdrawal requires the authenticated owner' using errcode='42501';", '    null;', 'materijal: tude povlacenje'],
  ['sirov odgovor citljiv vlasniku', M, "      and m.material_id not like 'agent-execution:%'\n", '', 'radnik: sirovi odgovor'],
  ['oporavak bez verzije objekta', M, ' and o.version=p_storage_version', '', 'oporavak: druga verzija'],
  ['procjena se naplacuje kao dokaz', N, 'if (item.input_tokens = 0 and item.output_tokens = 0) or item.charged <= 0 then', 'if false then', 'zapis potrosnje: procjena se ne naplacuje'],
  ['zapis mijenja dokazanu potrosnju', N, "if item.input_tokens <> p_in or item.output_tokens <> p_out or item.charged <> p_charged then", 'if false then', 'zapis potrosnje: dokaz se ne mijenja'],
  ['kasni dokaz se ne naplati', N, '      perform public.katedra_consume(p_user, p_project_id, p_request_id, p_charged, p_model, p_in, p_out);\n', '', 'zapis potrosnje: kasni dokaz'],
  ['zapis bez vlasnistva', N, "    raise exception 'Billing project unavailable' using errcode = '42501';", '    null;', 'zapis potrosnje: bez rezervacije'],
  ['kontekst bez objekata', G, "    raise exception 'Both context objects must exist before commit' using errcode='40901';", '    null;', 'radnik: kontekst bez objekata'],
  ['plan stare revizije', G, "and context_state='active' and context_revision=p_context_revision", "and context_state='active'", 'radnik: plan druge revizije'],
  ['drugi poziv provideru', G, "  if e.state<>'claimed' then return jsonb_build_object('status','unresolved','executionId',e.execution_id); end if;\n", '', 'agent_payload_manifests_storage_path_key'],
  ['drugi radnik preuzima izvrsenje', G, 'if e.lease_owner<>p_owner and e.lease_expires_at>now() then', 'if false then', 'izvrsenje: drugi radnik ceka'],
  ['odgovor bez izvornog tokena', G, ' or p_start_token is null or e.start_token is distinct from p_start_token', '', 'izvrsenje: tudi token'],
  ['ciscenje dira svjezu datoteku', C, 'and o.created_at < now() - make_interval(mins => greatest(coalesce(p_grace_minutes, 60), 15))', '', 'sirocad:'],
];

describe('mutacije: Katedra RPC (0218 do 0228)', () => {
  it.each(mutanti)('%s', async (_ime, datoteka, iz, u, ocekivano) => {
    const ishod = await pokreniKatedraRpcSmoke({ datoteka, iz, u });
    expect(ishod.greska).toContain(ocekivano);
  }, ROK_SQL);
});

describe('mutacije: isti katalog nad oba pocetna stanja', () => {
  it.each([
    ['okidac ostaje na produkciji', M, 'drop trigger if exists material_run_lineage_record on public.agent_payload_manifests;\ncreate trigger material_run_lineage_record after insert or update of run_id on public.agent_payload_manifests\n  for each row execute function public.record_material_run_lineage();\n', ''],
    ['funkcija radnika nije zapisana', G, "    'record_agent_run_snapshot_consent(uuid, uuid, uuid, text, timestamptz)',\n", ''],
    ['stupac nije zapisan', M, '  add column if not exists context_plan_approval jsonb,\n', ''],
  ])('%s', async (_ime, datoteka, iz, u) => {
    const [master] = await katalogNakonNiza('master', 1, { datoteka, iz, u });
    const [produkcija] = await katalogNakonNiza('produkcija', 1, { datoteka, iz, u });
    expect(produkcija).not.toEqual(master);
  }, ROK_SQL);
});
