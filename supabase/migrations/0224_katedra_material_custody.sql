-- Katedra: privremeni materijali (skripte, upute, izvori) na posluzitelju.
--
-- Ugovor: Katedrini pozivi u lib/materials/payload-storage.ts, lib/agents/tracked-upload.ts i
-- app/api/materials/**, prema 0112 i 0113 iz PR-a #57 (nespojen). Tok:
--   reserve_material_payload    pristanak i mjesto PRIJE slanja; rok 71 sat, jer studentu obecavamo da
--                               kopija nestaje NAJKASNIJE za 72 sata, a brisac (0225) ide po rasporedu
--   begin/finish_agent_payload_upload   jedan dopusteni upload po objektu, s otiskom sadrzaja
--   complete_material_payload   objava tek kad su oba objekta stvarno u Storageu
--   list_material_payload_privacy       popis za vlasnika, i bez Passa
--   withdraw_material_payload_consent   povlacenje pristanka (tombstone), i bez Passa
--   agent_payload_deletion_ready, finalize_agent_payload_deletions   potvrda fizickog brisanja
--
-- Namjerno NIJE ovdje (odgodeni agentni radnik): pristanak na snimku runa, kontekst i rezultati runa,
-- lineage runova, oporavak uploada. Zato je materijal vezan uz run u ovom ugovoru odbijen.
--
-- Fizicko brisanje dokazuje storage.objects, ne tvrdnja pozivatelja. Upload bez potvrde (srusen
-- proces) priprema se za brisanje tek 15 minuta nakon pocetka, kad zahtjev vise ne moze biti u tijeku.

-- Baza koja vec ima siri agentni ugovor (0104 do 0113 iz #57, rucno primijenjen na stagingu) ne smije
-- dobiti ovu uzu inacicu istih funkcija: stani glasno, prije ijedne promjene.
do $$
begin
  if exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.agent_runs'::regclass and a.attname = 'snapshot_consent_version'
      and not a.attisdropped
  ) then
    raise exception 'KATEDRA_MATERIJALI: baza vec ima agentni ugovor iz PR-a #57 (agent_runs.snapshot_consent_version); 0224 bi ga suzila. Vidi opis PR-a.';
  end if;
end $$;

alter table public.agent_payload_manifests
  add column if not exists material_consent_version text,
  add column if not exists material_consent_at timestamptz,
  add column if not exists material_upload_complete boolean not null default false,
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists content_deleted_at timestamptz;

create index if not exists agent_payload_manifests_content_cleanup_idx
  on public.agent_payload_manifests (deleted_at)
  where deleted_at is not null and content_deleted_at is null;

create table if not exists public.agent_payload_upload_intents (
  manifest_id     uuid not null references public.agent_payload_manifests(manifest_id) on delete cascade,
  object_kind     text not null check (object_kind in ('body', 'manifest')),
  upload_token    uuid not null,
  body_sha256     text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  body_bytes      bigint not null check (body_bytes between 0 and 33554432),
  state           text not null check (state in ('uploading', 'uploaded', 'uncertain')),
  started_at      timestamptz not null default now(),
  completed_at    timestamptz,
  last_checked_at timestamptz,
  primary key (manifest_id, object_kind)
);
alter table public.agent_payload_upload_intents enable row level security;
revoke all on table public.agent_payload_upload_intents from public, anon, authenticated, service_role;
grant select on table public.agent_payload_upload_intents to service_role;

-- Je li materijal: id koji Katedra daje (uuid v4). 'run-context' i 'agent-result:*' nisu materijali.
create or replace function public.katedra_is_material_id(p_material_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_material_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', false)
$$;

create or replace function public.katedra_payload_objects(p_bucket text, p_storage_path text, p_manifest_path text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from storage.objects o
  where o.bucket_id = p_bucket and o.name in (p_storage_path, p_manifest_path)
$$;

-- Aktivan Pass tocno zakljucanog proizvoda projekta, isto pravilo kao 0080 uz provider 'stripe'.
create or replace function public.katedra_has_exact_pass(p_user_id uuid, p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.academic_projects p
    join public.katedra_project_locks l
      on l.project_id = p.id and l.user_id = p.user_id and l.status = 'locked'
    join public.entitlements e
      on e.user_id = l.user_id and e.academic_project_id = p.id
     and e.product_id = 'katedra_pass_' || l.product_key
     and e.provider = 'stripe' and e.status = 'active' and e.purchase_expires_at > now()
    where p.id = p_project_id and p.user_id = p_user_id and p.deleted_at is null
  )
$$;

-- Stari tombstonei: fizicki nestali objekti dobivaju potvrdu, ostali ostaju na cekanju.
update public.agent_payload_manifests m
set content_deleted_at = now()
where m.deleted_at is not null and m.content_deleted_at is null
  and public.katedra_payload_objects(m.storage_bucket, m.storage_path, m.manifest_path) = 0;

-- ---------------------------------------------------------------------------
-- Cuvar retka materijala: pristanak, rok, nepovratnost i objava vrijede i mimo RPC-a.
-- ---------------------------------------------------------------------------
create or replace function public.guard_material_payload_custody()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if public.katedra_is_material_id(new.material_id) and (
      public.katedra_request_role() <> 'service_role'
      or new.material_consent_version is distinct from 'material-storage-v1'
      or new.material_consent_at is distinct from now()
      or new.material_upload_complete
      or new.expires_at is null or new.expires_at > now() + interval '72 hours'
    ) then
      raise exception 'Material allocation requires service-recorded consent' using errcode = '42501';
    end if;
    return new;
  end if;

  if row(new.material_consent_version, new.material_consent_at)
     is distinct from row(old.material_consent_version, old.material_consent_at) then
    raise exception 'Material consent identity is immutable' using errcode = '40901';
  end if;
  if old.material_consent_version is null then
    return new;
  end if;
  if row(new.user_id, new.project_id, new.material_id, new.storage_bucket, new.storage_path, new.manifest_path, new.created_at)
     is distinct from row(old.user_id, old.project_id, old.material_id, old.storage_bucket, old.storage_path, old.manifest_path, old.created_at) then
    raise exception 'Material identity is immutable' using errcode = '40901';
  end if;
  if new.expires_at > old.expires_at then
    raise exception 'Material retention cannot be extended' using errcode = '40901';
  end if;
  if (old.deleted_at is not null and new.deleted_at is null)
     or (old.content_deleted_at is not null and new.content_deleted_at is null)
     or (old.material_upload_complete and not new.material_upload_complete) then
    raise exception 'Withdrawn material cannot be reopened' using errcode = '40901';
  end if;
  if new.run_id is not null and new.run_id is distinct from old.run_id and not new.material_upload_complete then
    raise exception 'Incomplete material cannot be attached' using errcode = '40901';
  end if;
  if new.material_upload_complete and not old.material_upload_complete and (
    (select count(*) from public.agent_payload_upload_intents u
      where u.manifest_id = new.manifest_id and u.state = 'uploaded') <> 2
    or public.katedra_payload_objects(new.storage_bucket, new.storage_path, new.manifest_path) <> 2
  ) then
    raise exception 'Material publication requires completed uploads' using errcode = '40901';
  end if;
  return new;
end $$;

drop trigger if exists material_payload_custody_guard on public.agent_payload_manifests;
create trigger material_payload_custody_guard
before insert or update on public.agent_payload_manifests
for each row execute function public.guard_material_payload_custody();

-- Redak je jedini trag do objekta u Storageu: dok objekt postoji, brisanje retka (i kaskada s
-- projekta) staje, inace bi datoteka ostala bez roka. Brisanje racuna (0212) prvo prazni Storage.
create or replace function public.guard_material_payload_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.material_consent_version is not null and old.content_deleted_at is null
     and public.katedra_payload_objects(old.storage_bucket, old.storage_path, old.manifest_path) > 0 then
    raise exception 'Physical payload cleanup must finish before removing its evidence' using errcode = '40901';
  end if;
  return old;
end $$;

drop trigger if exists material_payload_delete_guard on public.agent_payload_manifests;
create trigger material_payload_delete_guard
before delete on public.agent_payload_manifests
for each row execute function public.guard_material_payload_delete();

-- Zatecen kvar (0072, 0216): isti okidac stoji na agent_runs i agent_payload_manifests, a cita new.mode,
-- stupac koji manifesti nemaju. Zato je SVAKI upis manifesta padao, i kroz register_agent_payload.
-- Pravilo je nepromijenjeno; popravljen je samo oblik uvjeta.
create or replace function public.enforce_katedra_agent_scope()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  locked_product text;
begin
  select l.product_key
  into locked_product
  from public.katedra_project_locks l
  where l.project_id = new.project_id
    and l.user_id = new.user_id
    and l.status = 'locked';

  if locked_product is null then
    raise exception 'An active locked Katedra project is required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.entitlements e
    where e.user_id = new.user_id
      and e.academic_project_id = new.project_id
      and e.product_id = ('katedra_pass_' || locked_product)
      and e.status = 'active'
      and e.purchase_expires_at > now()
  ) then
    raise exception 'An exact active Katedra Pass is required for this project' using errcode = '42501';
  end if;

  -- Ugnijezdeno, ne "and": plpgsql racuna cijeli izraz, pa new.mode nad agent_payload_manifests pada s 42703.
  if tg_table_name = 'agent_runs' then
    if new.mode = 'autonomous'
       and locked_product not in ('zavrsni', 'diplomski', 'specijalisticki', 'doktorski') then
      raise exception 'Autonomous runs are not available for this project tier' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Slanje
-- ---------------------------------------------------------------------------
create or replace function public.reserve_material_payload(
  p_user_id uuid, p_project_id uuid, p_run_id uuid, p_material_id uuid, p_consent_version text
) returns table (
  manifest_id uuid, storage_path text, manifest_path text,
  created_at timestamptz, expires_at timestamptz, consent_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.agent_payload_manifests%rowtype;
  v_prefix text;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the service may allocate materials' using errcode = '42501';
  end if;
  if p_user_id is null or p_project_id is null
     or not public.katedra_is_material_id(p_material_id::text)
     or p_consent_version is distinct from 'material-storage-v1' then
    raise exception 'Invalid material allocation' using errcode = '22023';
  end if;
  if p_run_id is not null then
    raise exception 'Run-bound materials require the agent consent contract' using errcode = '0A000';
  end if;
  if not public.katedra_has_exact_pass(p_user_id, p_project_id) then
    raise exception 'An active exact project Pass is required' using errcode = '42501';
  end if;

  v_prefix := p_user_id::text || '/' || p_project_id::text || '/' || p_material_id::text;
  perform pg_advisory_xact_lock(hashtextextended('material:' || v_prefix, 0));
  select * into m from public.agent_payload_manifests a
  where a.storage_path = v_prefix || '-body'
  for update;
  if m.manifest_id is not null then
    -- Ponovljen poziv vraca isto mjesto i ISTI rok; povucen ili istekao materijal se ne otvara.
    if m.user_id is distinct from p_user_id or m.project_id is distinct from p_project_id
       or m.material_consent_version is distinct from p_consent_version
       or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at <= now() then
      raise exception 'Material allocation is unavailable' using errcode = '40901';
    end if;
  else
    insert into public.agent_payload_manifests (
      user_id, project_id, material_id, storage_bucket, storage_path, manifest_path,
      expires_at, material_consent_version, material_consent_at
    ) values (
      p_user_id, p_project_id, p_material_id::text, 'katedra-temporary-materials',
      v_prefix || '-body', v_prefix || '.manifest.json',
      now() + interval '71 hours', p_consent_version, now()
    ) returning * into m;
  end if;
  return query select m.manifest_id, m.storage_path, m.manifest_path, m.created_at, m.expires_at, m.material_consent_at;
end $$;

create or replace function public.begin_agent_payload_upload(
  p_manifest_id uuid, p_object_kind text, p_upload_token uuid, p_sha256 text, p_bytes bigint
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.agent_payload_manifests%rowtype;
  u public.agent_payload_upload_intents%rowtype;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the service may authorize payload uploads' using errcode = '42501';
  end if;
  if p_object_kind is null or p_object_kind not in ('body', 'manifest') or p_upload_token is null
     or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_bytes is null or p_bytes not between 0 and 33554432 then
    raise exception 'Invalid upload identity' using errcode = '22023';
  end if;
  select * into m from public.agent_payload_manifests a where a.manifest_id = p_manifest_id for update;
  if m.manifest_id is null or m.material_consent_version is distinct from 'material-storage-v1' then
    raise exception 'Material consent is absent' using errcode = '40901';
  end if;
  if m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at <= now() then
    raise exception 'Upload allocation is expired or revoked' using errcode = '40901';
  end if;
  if not public.katedra_has_exact_pass(m.user_id, m.project_id) then
    raise exception 'An active exact project Pass is required' using errcode = '42501';
  end if;

  select * into u from public.agent_payload_upload_intents i
  where i.manifest_id = p_manifest_id and i.object_kind = p_object_kind
  for update;
  if u.manifest_id is not null then
    if u.body_sha256 <> p_sha256 or u.body_bytes <> p_bytes then
      raise exception 'Upload identity differs' using errcode = '40901';
    end if;
    -- Ni isti token ne odobrava drugi upload nakon nejasnog odgovora; spremljeno se smije procitati.
    return case when u.state = 'uploaded' then 'stored' else 'uncertain' end;
  end if;
  insert into public.agent_payload_upload_intents (manifest_id, object_kind, upload_token, body_sha256, body_bytes, state)
  values (p_manifest_id, p_object_kind, p_upload_token, p_sha256, p_bytes, 'uploading');
  return 'upload';
end $$;

create or replace function public.finish_agent_payload_upload(
  p_manifest_id uuid, p_object_kind text, p_upload_token uuid, p_succeeded boolean
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.agent_payload_manifests%rowtype;
  u public.agent_payload_upload_intents%rowtype;
  v_path text;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the service may acknowledge uploads' using errcode = '42501';
  end if;
  select * into m from public.agent_payload_manifests a where a.manifest_id = p_manifest_id for update;
  select * into u from public.agent_payload_upload_intents i
  where i.manifest_id = p_manifest_id and i.object_kind = p_object_kind
  for update;
  if u.manifest_id is null or u.upload_token is distinct from p_upload_token then
    raise exception 'Upload token mismatch' using errcode = '40901';
  end if;
  if u.state = 'uploaded' then
    return 'uploaded';
  end if;
  v_path := case when p_object_kind = 'body' then m.storage_path else m.manifest_path end;
  if p_succeeded is true and not exists (
    select 1 from storage.objects o where o.bucket_id = m.storage_bucket and o.name = v_path
  ) then
    raise exception 'Successful upload metadata is absent' using errcode = '40901';
  end if;
  -- Kasni uspjeh biljezi se i nakon povlacenja: objekt mora ostati vidljiv za brisanje.
  update public.agent_payload_upload_intents i
  set state = case when p_succeeded is true then 'uploaded' else 'uncertain' end,
      completed_at = case when p_succeeded is true then now() end
  where i.manifest_id = p_manifest_id and i.object_kind = p_object_kind;
  return case when p_succeeded is true then 'uploaded' else 'uncertain' end;
end $$;

create or replace function public.complete_material_payload(
  p_user_id uuid, p_project_id uuid, p_manifest_id uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.agent_payload_manifests%rowtype;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the service may publish materials' using errcode = '42501';
  end if;
  select * into m from public.agent_payload_manifests a
  where a.manifest_id = p_manifest_id and a.user_id = p_user_id and a.project_id = p_project_id
  for update;
  if m.manifest_id is null or m.material_consent_version is distinct from 'material-storage-v1'
     or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at <= now() then
    raise exception 'Material allocation is unavailable' using errcode = '40901';
  end if;
  if not public.katedra_has_exact_pass(p_user_id, p_project_id) then
    raise exception 'An active exact project Pass is required' using errcode = '42501';
  end if;
  -- Dokaz oba uploada provjerava cuvar retka (guard_material_payload_custody).
  update public.agent_payload_manifests a
  set material_upload_complete = true, updated_at = now()
  where a.manifest_id = p_manifest_id;
  return p_manifest_id;
end $$;

-- ---------------------------------------------------------------------------
-- Citanje i povlacenje pristanka (vlasnik, i bez Passa)
-- ---------------------------------------------------------------------------

-- 0080 uz jedan dodani uvjet: materijal je vidljiv tek kad je objavljen uz zapisan pristanak.
create or replace function public.list_active_agent_payloads(
  p_user_id uuid,
  p_project_id uuid
) returns table (
  material_id text,
  manifest_id uuid,
  storage_bucket text,
  storage_path text,
  manifest_path text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is distinct from p_user_id
     and public.katedra_request_role() <> 'service_role' then
    raise exception 'User may list payloads only for the authenticated account' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user_id and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the user' using errcode = '42501';
  end if;
  if not public.katedra_has_exact_pass(p_user_id, p_project_id) then
    raise exception 'An active exact Katedra Pass is required to list payloads' using errcode = '42501';
  end if;
  return query
  select m.material_id, m.manifest_id, m.storage_bucket, m.storage_path, m.manifest_path, m.expires_at
  from public.agent_payload_manifests m
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.material_consent_version = 'material-storage-v1'
    and m.material_upload_complete
    and m.deleted_at is null
    and m.expires_at > now()
  order by m.created_at desc;
end $$;

create or replace function public.list_material_payload_privacy(
  p_user_id uuid, p_project_id uuid, p_after uuid default null
) returns table (
  material_id text, manifest_id uuid, created_at timestamptz, expires_at timestamptz, cleanup text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is distinct from p_user_id
     and public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the owner may inspect material privacy' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user_id and p.deleted_at is null
  ) then
    raise exception 'Project is not owned by this account' using errcode = '42501';
  end if;
  return query
  select m.material_id, m.manifest_id, m.created_at, m.expires_at,
    case when m.deleted_at is not null or m.expires_at <= now() then 'pending' else 'retained' end
  from public.agent_payload_manifests m
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.content_deleted_at is null
    and public.katedra_is_material_id(m.material_id)
    and (p_after is null or m.manifest_id > p_after)
  order by m.manifest_id
  limit 101;
end $$;

-- Materijal vezan uz aktivan run odbija se s 40901 (kao 0077): opoziv runa je dio odgodenog agentnog
-- ugovora. Zavrsen run vraca se u revoked_run_ids, pa Katedra brisanje javlja kao 'pending', a ne kao
-- dovrseno, dok se ne uvede revoke_agent_run_consent. Uz ugasene agente oba slucaja ne nastaju.
create or replace function public.withdraw_material_payload_consent(
  p_user_id uuid, p_project_id uuid, p_material_id text
) returns table (
  manifest_id uuid, material_id text, storage_bucket text, storage_path text, manifest_path text,
  deleted_at timestamptz, run_id uuid, revoked_run_ids uuid[]
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.agent_payload_manifests%rowtype;
begin
  if (select auth.uid()) is distinct from p_user_id
     and public.katedra_request_role() <> 'service_role' then
    raise exception 'Consent withdrawal requires the authenticated owner' using errcode = '42501';
  end if;
  if not public.katedra_is_material_id(p_material_id) then
    raise exception 'Invalid material identity' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user_id and p.deleted_at is null
  ) then
    raise exception 'Project is not owned by this account' using errcode = '42501';
  end if;
  select * into m from public.agent_payload_manifests a
  where a.user_id = p_user_id and a.project_id = p_project_id and a.material_id = p_material_id
  order by a.created_at desc
  limit 1
  for update;
  if m.manifest_id is null then
    raise exception 'Material was not found' using errcode = 'P0002';
  end if;
  if m.run_id is not null and exists (
    select 1 from public.agent_runs r
    where r.run_id = m.run_id and r.status not in ('completed', 'failed', 'cancelled')
  ) then
    raise exception 'Material is attached to an active agent run' using errcode = '40901';
  end if;

  update public.agent_payload_manifests a
  set deleted_at = coalesce(a.deleted_at, now()),
      deletion_requested_at = coalesce(a.deletion_requested_at, now()),
      updated_at = now()
  where a.manifest_id = m.manifest_id
  returning * into m;
  return query select m.manifest_id, m.material_id, m.storage_bucket, m.storage_path, m.manifest_path,
    m.deleted_at, m.run_id,
    case when m.run_id is null then '{}'::uuid[] else array[m.run_id] end;
end $$;

-- ---------------------------------------------------------------------------
-- Fizicko brisanje
-- ---------------------------------------------------------------------------
create or replace function public.agent_payload_deletion_ready(p_manifest_ids uuid[])
returns table (manifest_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the service may inspect physical deletion readiness' using errcode = '42501';
  end if;
  return query
  select m.manifest_id from public.agent_payload_manifests m
  where m.manifest_id = any (coalesce(p_manifest_ids, '{}'::uuid[]))
    and m.deleted_at is not null
    and m.content_deleted_at is null
    and not exists (
      select 1 from public.agent_payload_upload_intents u
      where u.manifest_id = m.manifest_id
        and u.state <> 'uploaded'
        and u.started_at > now() - interval '15 minutes'
    );
end $$;

create or replace function public.finalize_agent_payload_deletions(
  p_manifest_ids uuid[],
  p_now timestamptz default now()
) returns table (deleted integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the service may finalize physical deletion' using errcode = '42501';
  end if;
  update public.agent_payload_manifests m
  set content_deleted_at = coalesce(p_now, now()), updated_at = coalesce(p_now, now())
  where m.manifest_id in (select d.manifest_id from public.agent_payload_deletion_ready(p_manifest_ids) d)
    and public.katedra_payload_objects(m.storage_bucket, m.storage_path, m.manifest_path) = 0;
  get diagnostics v_n = row_count;
  return query select v_n;
end $$;

-- 0067 uz dodanu potvrdu: Katedra prvo brise objekte pa zove ovu funkciju. Potvrdu dobiva samo redak
-- ciji su objekti stvarno nestali.
create or replace function public.cleanup_expired_agent_payloads(
  p_now timestamptz default now()
) returns table (
  manifest_id uuid,
  storage_bucket text,
  storage_path text,
  manifest_path text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may clean temporary payload manifests' using errcode = '42501';
  end if;
  return query
  update public.agent_payload_manifests m
  set deleted_at = p_now,
      updated_at = p_now,
      content_deleted_at = case
        when public.katedra_payload_objects(m.storage_bucket, m.storage_path, m.manifest_path) = 0 then p_now
        else m.content_deleted_at end
  where m.deleted_at is null and m.expires_at <= p_now
  returning m.manifest_id, m.storage_bucket, m.storage_path, m.manifest_path;
end $$;

-- ---------------------------------------------------------------------------
-- Storage: korisnik cita samo ziv materijal; u bucket pise samo posluzitelj.
-- ---------------------------------------------------------------------------
create or replace function public.can_read_agent_payload(p_bucket text, p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.agent_payload_manifests m
    join public.academic_projects p on p.id = m.project_id and p.user_id = m.user_id and p.deleted_at is null
    where m.user_id = (select auth.uid())
      and m.storage_bucket = p_bucket
      and p_path in (m.storage_path, m.manifest_path)
      and m.deleted_at is null and m.content_deleted_at is null and m.expires_at > now()
      and (not public.katedra_is_material_id(m.material_id) or m.material_upload_complete)
  )
$$;

drop policy if exists agent_payload_live_read on storage.objects;
create policy agent_payload_live_read on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'katedra-temporary-materials' or public.can_read_agent_payload(bucket_id, name));
drop policy if exists material_server_upload_only on storage.objects;
create policy material_server_upload_only on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'katedra-temporary-materials');
drop policy if exists material_no_client_overwrite on storage.objects;
create policy material_no_client_overwrite on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'katedra-temporary-materials')
  with check (bucket_id <> 'katedra-temporary-materials');

-- ---------------------------------------------------------------------------
-- Vlasnik i prava
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  -- Pomocne funkcije i okidaci: nitko ih ne zove izravno.
  foreach f in array array[
    'katedra_payload_objects(text, text, text)',
    'katedra_has_exact_pass(uuid, uuid)',
    'katedra_is_material_id(text)',
    'guard_material_payload_custody()',
    'guard_material_payload_delete()'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  -- Samo posluzitelj.
  foreach f in array array[
    'reserve_material_payload(uuid, uuid, uuid, uuid, text)',
    'begin_agent_payload_upload(uuid, text, uuid, text, bigint)',
    'finish_agent_payload_upload(uuid, text, uuid, boolean)',
    'complete_material_payload(uuid, uuid, uuid)',
    'agent_payload_deletion_ready(uuid[])',
    'finalize_agent_payload_deletions(uuid[], timestamptz)',
    'cleanup_expired_agent_payloads(timestamptz)'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- Katedra ih zove sa sesijom korisnika; vlasnistvo provjerava tijelo funkcije.
  foreach f in array array[
    'list_active_agent_payloads(uuid, uuid)',
    'list_material_payload_privacy(uuid, uuid, uuid)',
    'withdraw_material_payload_consent(uuid, uuid, text)'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
alter function public.can_read_agent_payload(text, text) owner to postgres;
revoke all on function public.can_read_agent_payload(text, text) from public, anon;
grant execute on function public.can_read_agent_payload(text, text) to authenticated;

notify pgrst, 'reload schema';
