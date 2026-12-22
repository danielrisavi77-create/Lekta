// @vitest-environment node
/**
 * Mutacije 0218 do 0225 (naplata, privatnost, uloga): iz IZVORA migracije makne se jedna zastita, a smoke
 * mora pasti tocno na tvrdnji o njoj.
 */
import { describe, expect, it } from 'vitest';
import { pokreniKatedraRpcSmoke } from './helpers/katedra-rpc-sql';
import { ROK_SQL } from './helpers/monetizacija-mutations';

const U = '0218_katedra_uloga_poziva.sql';
const B = '0219_katedra_pass_budget.sql';
const A = '0220_katedra_authorize_project_ai.sql';
const R = '0221_katedra_pass_refunds.sql';
const W = '0222_katedra_withdrawal.sql';
const D = '0223_katedra_brisanje_racuna_dopuna.sql';
const M = '0224_katedra_material_custody.sql';
const C = '0225_katedra_payload_retention.sql';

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
  ['povrat bez vlasnika projekta', R, 'where id=p_project_id and user_id=p_user_id', 'where id=p_project_id', 'povrat: tudi projekt'],
  ['ishod povrata bez najma', R, "where session_id=p_session_id and lease_token=p_lease_token and lease_until>now() and status<>'succeeded'\n      and (refund_id", "where session_id=p_session_id and status<>'succeeded'\n      and (refund_id", 'povrat: krivi najam'],
  ['klijent upisuje raskid izravno', W, 'grant select on table public.withdrawal_requests to authenticated;', "grant select, insert on table public.withdrawal_requests to authenticated;\ndrop policy if exists smoke_ins on public.withdrawal_requests;\ncreate policy smoke_ins on public.withdrawal_requests for insert to authenticated with check (true);", 'authenticated ne upisuje raskid izravno'],
  ['commit tudeg zahtjeva', W, "where w.id = p_request_id and w.user_id = p_user and w.app = 'katedra'", "where w.id = p_request_id and w.app = 'katedra'", 'raskid: tudi zahtjev'],
  ['bez limita raskida', W, ') >= 3 then', ') >= 300 then', 'raskid: najvise 3'],
  ['istekli najam blokira', W, "and v_row.lease_until > now())", ')', 'raskid: istekli najam'],
  ['otvoren povrat ne zaustavlja brisanje racuna', D, "and f.status <> 'succeeded'", 'and false', 'brisanje racuna: otvoren povrat'],
  ['brisanje racuna ne zna nove tablice', D, ",\n    'katedra_pass_refunds', 'katedra_withdrawal_reservations', 'withdrawal_requests'", '', 'nisu u potpunosti obrisani'],
  ['popis materijala bez Passa', M, "  if not public.katedra_has_exact_pass(p_user_id, p_project_id) then\n    raise exception 'An active exact Katedra Pass is required to list payloads'", "  if false then\n    raise exception 'An active exact Katedra Pass is required to list payloads'", 'materijal: popis za rad trazi'],
  ['materijal dulje od 72 sata', M, "now() + interval '71 hours', p_consent_version", "now() + interval '96 hours', p_consent_version", 'requires service-recorded consent'],
  ['objava bez dokaza uploada', M, 'if new.material_upload_complete and not old.material_upload_complete and (', 'if false and (', 'materijal: objava bez uploada'],
  ['neobjavljen materijal citljiv', M, 'and (not public.katedra_is_material_id(m.material_id) or m.material_upload_complete)', '', 'materijal: neobjavljen se ne cita'],
  ['klijent salje u bucket', M, "for insert to authenticated\n  with check (bucket_id <> 'katedra-temporary-materials')", 'for insert to authenticated\n  with check (true)', 'materijal: klijent ne salje'],
  ['potvrda brisanja bez brisanja', M, "\n    and public.katedra_payload_objects(m.storage_bucket, m.storage_path, m.manifest_path) = 0;\n  get diagnostics", ";\n  get diagnostics", 'materijal: potvrda bez stvarnog brisanja'],
  ['upload u tijeku spreman za brisanje', M, "and u.started_at > now() - interval '15 minutes'", 'and false', 'materijal: upload u tijeku'],
  ['red brisanja zaboravlja povucene', C, 'and (m.deleted_at is not null or m.expires_at <= p_now)', 'and m.deleted_at is null and m.expires_at <= p_now', 'red brisanja: istekla i povucena'],
  ['red brisanja uzima zive', C, 'or m.expires_at <= p_now)', 'or true)', 'red brisanja: istekla i povucena'],
  ['okidac opsega cita new.mode nad manifestom', M, "if tg_table_name = 'agent_runs' then\n    if new.mode = 'autonomous'", "if true then\n    if new.mode = 'autonomous'", 'has no field "mode"'],
];

describe('mutacije: Katedra RPC (0218 do 0225)', () => {
  it.each(mutanti)('%s', async (_ime, datoteka, iz, u, ocekivano) => {
    const ishod = await pokreniKatedraRpcSmoke({ datoteka, iz, u });
    expect(ishod.greska).toContain(ocekivano);
  }, ROK_SQL);
});
