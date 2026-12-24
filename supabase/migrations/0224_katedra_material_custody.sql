-- Katedra: privremene kopije (skripte, upute, izvori, kontekst i rezultati runa) na posluzitelju.
--
-- Ugovor: Katedrini pozivi u lib/materials/payload-storage.ts, lib/agents/tracked-upload.ts i
-- app/api/materials/**. Tok:
--   reserve_material_payload    pristanak i mjesto PRIJE slanja, rok 71 sat
--   begin/finish_agent_payload_upload   jedan dopusteni upload po objektu, s otiskom sadrzaja
--   complete_material_payload   objava tek kad su oba objekta stvarno u Storageu
--   list_material_payload_privacy       popis za vlasnika, i bez Passa
--   withdraw_material_payload_consent   povlacenje pristanka, i bez Passa; opoziva i ovisne runove
--   agent_payload_deletion_ready, finalize_agent_payload_deletions   potvrda fizickog brisanja
--
-- DVA POCETNA STANJA. Produkcija ovaj ugovor vec ima iz 0104 do 0114 (PR #57, primijenjene, a nespojene),
-- cista baza iz mastera nema. Datoteka zato ne pretpostavlja nijedno: stupce i tablice dodaje samo ako ih
-- nema, istim redom kao #57, a svaku funkciju, okidac i politiku postavlja na isti konacni oblik. Tijela su
-- iz #57 s ulogom iz katedra_request_role (0218). Svjesno promijenjeno prema #57:
--   1. rok rezervacije materijala 71 sat umjesto 72;
--   2. upload bez potvrde blokira brisanje 15 minuta, ne zauvijek: srusen proces nikad ne posalje potvrdu,
--      pa bi njegova datoteka ostala trajno;
--   3. fizicko brisanje potvrduje storage.objects, ne tvrdnja pozivatelja;
--   4. enforce_katedra_agent_scope vise ne cita new.mode nad manifestima (i vrste iz 0216).
--
-- Tablica agent_payload_manifests i storage.objects traze kratko iskljucivo zakljucavanje: primijeni u
-- mirno doba. Ako ga nema unutar 5 sekundi, migracija pada bez promjene i smije se ponoviti.
set local lock_timeout = '5s';

alter table public.agent_runs
  add column if not exists snapshot_consent_version text,
  add column if not exists snapshot_consent_at timestamptz,
  add column if not exists payload_cleanup_status text not null default 'temporarily_uploaded',
  add column if not exists payload_expires_at timestamptz,
  add column if not exists payload_deleted_at timestamptz,
  add column if not exists payload_cleanup_error text;
alter table public.agent_runs drop constraint if exists agent_runs_payload_cleanup_status_check;
alter table public.agent_runs add constraint agent_runs_payload_cleanup_status_check check (payload_cleanup_status in (
  'temporarily_uploaded', 'deletion_scheduled', 'deleted', 'deletion_failed'));

alter table public.agent_payload_manifests
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists content_deleted_at timestamptz,
  add column if not exists deletion_error text,
  add column if not exists context_revision uuid,
  add column if not exists context_state text not null default 'active',
  add column if not exists context_base_manifest_id uuid,
  add column if not exists context_expires_at timestamptz,
  add column if not exists context_material_ids text[],
  add column if not exists context_plan_approval jsonb,
  add column if not exists upload_protocol_version smallint,
  add column if not exists material_consent_version text,
  add column if not exists material_consent_at timestamptz,
  add column if not exists material_upload_complete boolean not null default false;
alter table public.agent_payload_manifests drop constraint if exists agent_context_state_check;
alter table public.agent_payload_manifests add constraint agent_context_state_check
  check (context_state in ('pending', 'active'));

create index if not exists agent_runs_payload_cleanup_idx
  on public.agent_runs (payload_cleanup_status, payload_expires_at)
  where payload_cleanup_status <> 'deleted';
create index if not exists agent_payload_manifests_content_cleanup_idx
  on public.agent_payload_manifests (deletion_requested_at)
  where content_deleted_at is null;
create unique index if not exists agent_context_revision_unique
  on public.agent_payload_manifests (context_revision) where context_revision is not null;
create unique index if not exists agent_context_active_unique
  on public.agent_payload_manifests (run_id)
  where material_id = 'run-context' and context_state = 'active' and deleted_at is null;

create table if not exists public.agent_payload_upload_intents (
  manifest_id uuid not null references public.agent_payload_manifests(manifest_id) on delete cascade,
  object_kind text not null check (object_kind in ('body', 'manifest')),
  upload_token uuid not null,
  body_sha256 text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  body_bytes bigint not null check (body_bytes between 0 and 33554432),
  state text not null check (state in ('uploading', 'uploaded', 'uncertain')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  last_checked_at timestamptz,
  primary key (manifest_id, object_kind)
);
alter table public.agent_payload_upload_intents enable row level security;
revoke all on table public.agent_payload_upload_intents from public, anon, authenticated, service_role;
grant select on table public.agent_payload_upload_intents to service_role;

create table if not exists public.agent_material_run_lineage (
  manifest_id uuid not null references public.agent_payload_manifests(manifest_id) on delete cascade,
  run_id uuid not null references public.agent_runs(run_id) on delete cascade,
  primary key (manifest_id, run_id)
);
alter table public.agent_material_run_lineage enable row level security;
revoke all on table public.agent_material_run_lineage from public, anon, authenticated, service_role;
grant select on table public.agent_material_run_lineage to service_role;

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

-- Upload bez potvrde mladi od 15 minuta jos moze zavrsiti: dotad se brisanje ne smije potvrditi. Objekt koji
-- bi ipak stigao kasnije nema ziv redak, pa ga pokupi find_orphan_katedra_payload_objects (0225).
create or replace function public.katedra_payload_upload_in_progress(p_manifest_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agent_payload_upload_intents u
    where u.manifest_id = p_manifest_id
      and u.state <> 'uploaded'
      and u.started_at > now() - interval '15 minutes'
  )
$$;

-- Zateceni retci (samo baza koja nije prosla 0112 i 0113): kopija prije ovog ugovora dobiva protokol 0 i
-- nedokazan upload, materijal trag runa. Stupac protokola je NOT NULL tek nakon ovoga, pa drugi prolaz ne
-- nalazi nista.
update public.agent_payload_manifests set upload_protocol_version = 0 where upload_protocol_version is null;
alter table public.agent_payload_manifests alter column upload_protocol_version set default 1;
alter table public.agent_payload_manifests alter column upload_protocol_version set not null;
insert into public.agent_payload_upload_intents (manifest_id, object_kind, upload_token, body_sha256, body_bytes, state)
select m.manifest_id, k.kind, gen_random_uuid(), repeat('0', 64), 0, 'uncertain'
from public.agent_payload_manifests m cross join (values ('body'), ('manifest')) k(kind)
where m.content_deleted_at is null and m.upload_protocol_version = 0
on conflict do nothing;
insert into public.agent_material_run_lineage (manifest_id, run_id)
select m.manifest_id, m.run_id from public.agent_payload_manifests m
where m.run_id is not null
  and m.material_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
on conflict do nothing;
insert into public.agent_material_run_lineage (manifest_id, run_id)
select m.manifest_id, c.run_id from public.agent_payload_manifests m
join public.agent_payload_manifests c on c.user_id = m.user_id and c.project_id = m.project_id
  and m.material_id = any (c.context_material_ids) and c.run_id is not null
where m.material_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Cuvari retka: vrijede i mimo RPC-a
-- ---------------------------------------------------------------------------
-- Putanja u bucketu mora odgovarati vlasniku, projektu, runu i vrsti kopije.
create or replace function public.enforce_agent_payload_storage_namespace()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  prefix text:=new.user_id::text||'/'||new.project_id::text||'/';
  run_prefix text:=prefix||coalesce(new.run_id::text,'')||'/';
  version_prefix text:=run_prefix||'contexts/'||coalesce(new.context_revision::text,'')||'/';
  valid boolean:=false;
begin
  if new.storage_bucket='katedra-temporary-materials' then
    if new.material_id='run-context' and new.run_id is not null and new.context_revision is not null then
      valid:=new.storage_path=version_prefix||'manuscript-context.json'
        and new.manifest_path=version_prefix||'manuscript-context.manifest.json';
    elsif new.context_revision is null and new.context_state='active' then
      if new.material_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
        valid:=new.manifest_path=prefix||new.material_id||'.manifest.json'
          and left(new.storage_path,length(prefix||new.material_id||'-'))=prefix||new.material_id||'-'
          and position('/' in substr(new.storage_path,length(prefix)+1))=0;
      elsif new.material_id='run-context' and new.run_id is not null then
        valid:=new.storage_path=run_prefix||'manuscript-context.json' and new.manifest_path=run_prefix||'manuscript-context.manifest.json';
      elsif new.material_id ~ '^agent-execution:[0-9a-f-]{36}$' and new.run_id is not null then
        valid:=new.storage_path=run_prefix||'executions/'||substr(new.material_id,17)||'.json'
          and new.manifest_path=run_prefix||'executions/'||substr(new.material_id,17)||'.manifest.json';
      elsif new.material_id ~ '^agent-result:[A-Za-z0-9._-]+:[123]$' and new.run_id is not null then
        valid:=left(new.storage_path,length(run_prefix||'results/'))=run_prefix||'results/'
          and position('/' in substr(new.storage_path,length(run_prefix||'results/')+1))=0
          and new.storage_path like '%.json'
          and new.manifest_path=left(new.storage_path,length(new.storage_path)-5)||'.manifest.json';
      end if;
    end if;
  end if;
  if not coalesce(valid,false) then raise exception 'Agent payload storage namespace is invalid' using errcode='42501'; end if;
  return new;
end $$;

-- Najvise 72 sata, bez produljenja i ponovnog otvaranja; identitet je nepromjenjiv.
create or replace function public.guard_agent_payload_retention()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='INSERT' then
    if new.expires_at is null or new.expires_at>now()+interval '72 hours' then
      raise exception 'Payload retention exceeds 72 hours' using errcode='22023';
    end if;
  else
    if (old.deleted_at is not null and new.deleted_at is null)
      or (old.content_deleted_at is not null and new.content_deleted_at is null) then
      raise exception 'Revoked payloads cannot be reopened' using errcode='40901';
    end if;
    if row(new.user_id,new.project_id,new.material_id,new.storage_bucket,new.storage_path,new.manifest_path,new.created_at,new.upload_protocol_version)
      is distinct from row(old.user_id,old.project_id,old.material_id,old.storage_bucket,old.storage_path,old.manifest_path,old.created_at,old.upload_protocol_version) then
      raise exception 'Payload identity is immutable' using errcode='40901';
    end if;
    if new.expires_at>old.expires_at and not(
      old.context_state='pending' and new.context_state='active' and new.context_revision=old.context_revision
      and new.expires_at=old.context_expires_at and new.expires_at<=old.created_at+interval '72 hours'
    ) then raise exception 'Payload retention cannot be extended' using errcode='40901'; end if;
  end if;
  return new;
end $$;

-- Kopija uz run trazi ziv pristanak na snimku. Brava runa redom ide prije manifesta.
create or replace function public.guard_agent_payload_run_consent()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $$
declare r public.agent_runs%rowtype;
begin
  if new.run_id is null then return new; end if;
  select * into r from public.agent_runs ar
    where ar.run_id=new.run_id and ar.user_id=new.user_id and ar.project_id=new.project_id
    for update;
  if not found or r.snapshot_consent_version is distinct from 'agentic-snapshot-v1'
    or r.snapshot_consent_at is null or r.status not in ('initializing','pending','running','paused','blocked') then
    raise exception 'Run payload consent is absent or revoked' using errcode='40901';
  end if;
  return new;
end $$;

-- Materijal: pristanak upisuje posluzitelj, objava trazi dokaz oba uploada.
create or replace function public.guard_material_payload_custody()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.material_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then return new; end if;
  if tg_op='INSERT' then
    if public.katedra_request_role()<>'service_role'
      or new.material_consent_version is distinct from 'material-storage-v1'
      or new.material_consent_at is distinct from now() or new.material_upload_complete then
      raise exception 'Material allocation requires service-recorded consent' using errcode='42501';
    end if;
  else
    if row(new.material_consent_version,new.material_consent_at) is distinct from row(old.material_consent_version,old.material_consent_at)
      or (old.material_upload_complete and not new.material_upload_complete) then
      raise exception 'Material consent identity is immutable' using errcode='40901';
    end if;
    if new.run_id is not null and new.run_id is distinct from old.run_id and not new.material_upload_complete then
      raise exception 'Incomplete material cannot be attached' using errcode='40901';
    end if;
    if new.material_upload_complete and not old.material_upload_complete then
      if public.katedra_request_role()<>'service_role'
        or (select count(*) from public.agent_payload_upload_intents u where u.manifest_id=new.manifest_id and u.state='uploaded')<>2
        or (select count(*) from storage.objects o where o.bucket_id=new.storage_bucket and o.name in(new.storage_path,new.manifest_path))<>2 then
        raise exception 'Material publication requires completed uploads' using errcode='40901';
      end if;
    end if;
  end if;
  return new;
end $$;

-- Trag veza materijala i runa: odvajanje ne smije izbrisati ovlast za opoziv starijih izvedenih kopija.
create or replace function public.record_material_run_lineage()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.run_id is not null and new.material_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    insert into public.agent_material_run_lineage(manifest_id,run_id) values(new.manifest_id,new.run_id) on conflict do nothing;
  end if;
  return new;
end $$;

-- Redak je dokaz o datoteci: ne brise se dok fizicko brisanje nije potvrdeno, ni kaskadom od projekta.
-- Brisanje racuna (0223) prvo dokaze prazan Storage i potvrdi retke, pa ga ovo ne zaustavlja.
create or replace function public.guard_unresolved_agent_payload_delete()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if (old.content_deleted_at is null and exists(select 1 from public.agent_payload_upload_intents u where u.manifest_id=old.manifest_id))
    or exists(select 1 from public.agent_material_run_lineage l join public.agent_payload_manifests related on related.run_id=l.run_id
      where l.manifest_id=old.manifest_id and related.content_deleted_at is null) then
    raise exception 'Physical payload cleanup must finish before removing its evidence' using errcode='40901';
  end if;
  return old;
end $$;

drop trigger if exists agent_payload_storage_namespace_guard on public.agent_payload_manifests;
create trigger agent_payload_storage_namespace_guard before insert or update on public.agent_payload_manifests
  for each row execute function public.enforce_agent_payload_storage_namespace();
drop trigger if exists agent_payload_retention_guard on public.agent_payload_manifests;
create trigger agent_payload_retention_guard before insert or update on public.agent_payload_manifests
  for each row execute function public.guard_agent_payload_retention();
drop trigger if exists agent_payload_run_consent_guard on public.agent_payload_manifests;
create trigger agent_payload_run_consent_guard before insert or update of run_id on public.agent_payload_manifests
  for each row execute function public.guard_agent_payload_run_consent();
drop trigger if exists material_payload_custody_guard on public.agent_payload_manifests;
create trigger material_payload_custody_guard before insert or update on public.agent_payload_manifests
  for each row execute function public.guard_material_payload_custody();
drop trigger if exists material_run_lineage_record on public.agent_payload_manifests;
create trigger material_run_lineage_record after insert or update of run_id on public.agent_payload_manifests
  for each row execute function public.record_material_run_lineage();
drop trigger if exists agent_payload_unresolved_delete_guard on public.agent_payload_manifests;
create trigger agent_payload_unresolved_delete_guard before delete on public.agent_payload_manifests
  for each row execute function public.guard_unresolved_agent_payload_delete();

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
-- Slanje: rezervacija, jedan dopusten upload po objektu, objava
-- ---------------------------------------------------------------------------
-- Rok je 71 sat, ne 72: brisac (0225) ide po rasporedu, a studentu obecavamo brisanje unutar 72 sata.
create or replace function public.reserve_material_payload(
  p_user_id uuid,p_project_id uuid,p_run_id uuid,p_material_id uuid,p_consent_version text
) returns table(manifest_id uuid,storage_path text,manifest_path text,created_at timestamptz,expires_at timestamptz,consent_at timestamptz)
language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.agent_payload_manifests; prefix text; r public.agent_runs;
begin
  if public.katedra_request_role()<>'service_role' then raise exception 'Only service may allocate materials' using errcode='42501'; end if;
  if p_consent_version is distinct from 'material-storage-v1' or p_material_id is null
    or p_material_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'Current material consent and UUID are required' using errcode='22023';
  end if;
  if p_run_id is not null then
    select * into r from public.agent_runs where run_id=p_run_id and user_id=p_user_id and project_id=p_project_id for update;
    if not found or r.snapshot_consent_version is distinct from 'agentic-snapshot-v1' or r.snapshot_consent_at is null
      or r.status not in ('initializing','pending','running','paused','blocked') then raise exception 'Run consent is unavailable' using errcode='40901'; end if;
  end if;
  if not exists(select 1 from public.academic_projects p
    join public.katedra_project_locks l on l.project_id=p.id and l.user_id=p.user_id and l.status='locked'
    join public.entitlements e on e.user_id=l.user_id and e.academic_project_id=p.id
      and e.product_id='katedra_pass_'||l.product_key and e.provider='stripe' and e.status='active' and e.purchase_expires_at>now()
    where p.id=p_project_id and p.user_id=p_user_id and p.deleted_at is null) then
    raise exception 'An active exact project Pass is required' using errcode='42501';
  end if;
  prefix:=p_user_id::text||'/'||p_project_id::text||'/'||p_material_id::text;
  -- Serialize first allocation without extending an existing manifest on replay.
  perform pg_advisory_xact_lock(hashtextextended('material:'||prefix,0));
  select * into m from public.agent_payload_manifests a where a.storage_path=prefix||'-body' for update;
  if found then
    if row(m.user_id,m.project_id,m.run_id,m.material_id) is distinct from row(p_user_id,p_project_id,p_run_id,p_material_id::text)
      or m.material_consent_version is distinct from p_consent_version or m.material_consent_at is null
      or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now() or m.upload_protocol_version<>1 then
      raise exception 'Material allocation is unavailable' using errcode='40901';
    end if;
  else
    insert into public.agent_payload_manifests(user_id,project_id,run_id,material_id,storage_bucket,storage_path,manifest_path,expires_at,material_consent_version,material_consent_at)
    values(p_user_id,p_project_id,p_run_id,p_material_id::text,'katedra-temporary-materials',prefix||'-body',prefix||'.manifest.json',now()+interval '71 hours',p_consent_version,now()) returning * into m;
  end if;
  return query select m.manifest_id,m.storage_path,m.manifest_path,m.created_at,m.expires_at,m.material_consent_at;
end $$;

create or replace function public.begin_agent_payload_upload(
  p_manifest_id uuid,p_object_kind text,p_upload_token uuid,p_sha256 text,p_bytes bigint
) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.agent_payload_manifests; r public.agent_runs; u public.agent_payload_upload_intents; expected_run uuid;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only the service may authorize payload uploads' using errcode='42501';
  end if;
  if p_object_kind not in ('body','manifest') or p_object_kind is null or p_upload_token is null
    or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or p_bytes is null or p_bytes not between 0 and 33554432 then
    raise exception 'Invalid upload identity' using errcode='22023';
  end if;
  select * into m from public.agent_payload_manifests where manifest_id=p_manifest_id;
  if not found then raise exception 'Payload is missing' using errcode='40901'; end if;
  expected_run:=m.run_id;
  if expected_run is not null then
    select * into r from public.agent_runs where run_id=expected_run and user_id=m.user_id and project_id=m.project_id for update;
    if not found or r.snapshot_consent_version is distinct from 'agentic-snapshot-v1'
      or r.snapshot_consent_at is null or r.status not in ('initializing','pending','running','paused','blocked') then
      raise exception 'Run consent is absent or revoked' using errcode='40901';
    end if;
  end if;
  select * into m from public.agent_payload_manifests where manifest_id=p_manifest_id for update;
  if not found or m.run_id is distinct from expected_run then
    raise exception 'Payload binding changed; no upload was authorized' using errcode='40901';
  end if;
  if m.run_id is null or m.material_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    if m.material_consent_version is distinct from 'material-storage-v1' or m.material_consent_at is null then
      raise exception 'Material consent is absent' using errcode='40901';
    end if;
  end if;
  if m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now() then
    raise exception 'Upload allocation is expired or revoked' using errcode='40901';
  end if;
  if not exists(select 1 from public.academic_projects p
    join public.katedra_project_locks l on l.project_id=p.id and l.user_id=p.user_id and l.status='locked'
    join public.entitlements e on e.user_id=l.user_id and e.academic_project_id=p.id
      and e.product_id='katedra_pass_'||l.product_key and e.provider='stripe' and e.status='active' and e.purchase_expires_at>now()
    where p.id=m.project_id and p.user_id=m.user_id and p.deleted_at is null) then
    raise exception 'An active exact project Pass is required' using errcode='42501';
  end if;
  select * into u from public.agent_payload_upload_intents where manifest_id=p_manifest_id and object_kind=p_object_kind for update;
  if found then
    if u.body_sha256<>p_sha256 or u.body_bytes<>p_bytes then raise exception 'Upload identity differs' using errcode='40901'; end if;
    -- Even the same token cannot authorize a second HTTP upload after an
    -- ambiguous start response. Stored bytes may be read and hash-checked.
    return case when u.state='uploaded' then 'stored' else 'uncertain' end;
  end if;
  insert into public.agent_payload_upload_intents(manifest_id,object_kind,upload_token,body_sha256,body_bytes,state)
    values(p_manifest_id,p_object_kind,p_upload_token,p_sha256,p_bytes,'uploading');
  return 'upload';
end $$;

create or replace function public.finish_agent_payload_upload(
  p_manifest_id uuid,p_object_kind text,p_upload_token uuid,p_succeeded boolean
) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.agent_payload_manifests; u public.agent_payload_upload_intents; object_path text;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only the service may acknowledge uploads' using errcode='42501';
  end if;
  select * into m from public.agent_payload_manifests where manifest_id=p_manifest_id;
  if not found then raise exception 'Payload is missing' using errcode='40901'; end if;
  perform 1 from public.agent_runs where run_id=m.run_id for update;
  perform 1 from public.agent_payload_manifests where manifest_id=p_manifest_id for update;
  select * into u from public.agent_payload_upload_intents where manifest_id=p_manifest_id and object_kind=p_object_kind for update;
  if not found or u.upload_token is distinct from p_upload_token then raise exception 'Upload token mismatch' using errcode='40901'; end if;
  if u.state='uploaded' then return 'uploaded'; end if;
  object_path:=case when p_object_kind='body' then m.storage_path else m.manifest_path end;
  if p_succeeded is true and not exists(select 1 from storage.objects where bucket_id=m.storage_bucket and name=object_path) then
    raise exception 'Successful upload metadata is absent' using errcode='40901';
  end if;
  -- Late success is recorded after revocation: the object must remain
  -- discoverable for cleanup, while restrictive reads keep it inaccessible.
  update public.agent_payload_upload_intents set state=case when p_succeeded is true then 'uploaded' else 'uncertain' end,
    completed_at=case when p_succeeded is true then now() else null end
    where manifest_id=p_manifest_id and object_kind=p_object_kind;
  return case when p_succeeded is true then 'uploaded' else 'uncertain' end;
end $$;

create or replace function public.complete_material_payload(p_user_id uuid,p_project_id uuid,p_manifest_id uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.agent_payload_manifests; expected_run uuid; r public.agent_runs;
begin
  if public.katedra_request_role()<>'service_role' then raise exception 'Only service may publish materials' using errcode='42501'; end if;
  select * into m from public.agent_payload_manifests where manifest_id=p_manifest_id and user_id=p_user_id and project_id=p_project_id;
  if not found then raise exception 'Material allocation is unavailable' using errcode='40901'; end if;
  expected_run:=m.run_id;
  if expected_run is not null then
    select * into r from public.agent_runs where run_id=expected_run and user_id=p_user_id and project_id=p_project_id for update;
    if not found or r.snapshot_consent_version is distinct from 'agentic-snapshot-v1' or r.snapshot_consent_at is null
      or r.status not in ('initializing','pending','running','paused','blocked') then raise exception 'Run consent is unavailable' using errcode='40901'; end if;
  end if;
  select * into m from public.agent_payload_manifests where manifest_id=p_manifest_id for update;
  if m.run_id is distinct from expected_run or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now()
    or m.material_consent_version is distinct from 'material-storage-v1' or m.material_consent_at is null
    or (select count(*) from public.agent_payload_upload_intents u where u.manifest_id=m.manifest_id and u.state='uploaded')<>2
    or (select count(*) from storage.objects o where o.bucket_id=m.storage_bucket and o.name in(m.storage_path,m.manifest_path))<>2 then
    raise exception 'Material uploads are incomplete or revoked' using errcode='40901';
  end if;
  if not exists(select 1 from public.academic_projects p
    join public.katedra_project_locks l on l.project_id=p.id and l.user_id=p.user_id and l.status='locked'
    join public.entitlements e on e.user_id=l.user_id and e.academic_project_id=p.id
      and e.product_id='katedra_pass_'||l.product_key and e.provider='stripe' and e.status='active' and e.purchase_expires_at>now()
    where p.id=p_project_id and p.user_id=p_user_id and p.deleted_at is null) then
    raise exception 'An active exact project Pass is required' using errcode='42501';
  end if;
  update public.agent_payload_manifests set material_upload_complete=true where manifest_id=p_manifest_id;
  return p_manifest_id;
end $$;

-- Oporavak uploada s nejasnim ishodom: radnik procita objekt, usporedi otisak i potvrdi verziju.
create or replace function public.claim_agent_payload_upload_reconciliation(p_limit integer default 20)
returns table(manifest_id uuid,object_kind text,upload_token uuid,body_sha256 text,body_bytes bigint,storage_bucket text,storage_path text,storage_version text)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.katedra_request_role()<>'service_role' then raise exception 'Only service may reconcile uploads' using errcode='42501'; end if;
  return query with candidates as (
    select u.manifest_id,u.object_kind from public.agent_payload_upload_intents u
    join public.agent_payload_manifests m on m.manifest_id=u.manifest_id
    where u.state<>'uploaded' and m.upload_protocol_version=1 and m.content_deleted_at is null
      and (u.last_checked_at is null or u.last_checked_at<now()-interval '1 minute')
    order by u.last_checked_at asc nulls first,u.started_at,u.manifest_id,u.object_kind
    limit greatest(0,least(coalesce(p_limit,20),20)) for update of u skip locked
  ), claimed as (
    update public.agent_payload_upload_intents u set last_checked_at=now() from candidates c
    where u.manifest_id=c.manifest_id and u.object_kind=c.object_kind returning u.*
  ) select c.manifest_id,c.object_kind,c.upload_token,c.body_sha256,c.body_bytes,m.storage_bucket,
    case when c.object_kind='body' then m.storage_path else m.manifest_path end,o.version
    from claimed c join public.agent_payload_manifests m on m.manifest_id=c.manifest_id
    left join storage.objects o on o.bucket_id=m.storage_bucket and o.name=case when c.object_kind='body' then m.storage_path else m.manifest_path end;
end $$;

create or replace function public.confirm_agent_payload_upload(
  p_manifest_id uuid,p_object_kind text,p_upload_token uuid,p_sha256 text,p_bytes bigint,p_storage_version text
) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.agent_payload_manifests; u public.agent_payload_upload_intents; target_path text;
begin
  if public.katedra_request_role()<>'service_role' then raise exception 'Only service may confirm upload evidence' using errcode='42501'; end if;
  select * into m from public.agent_payload_manifests where manifest_id=p_manifest_id;
  if not found or m.upload_protocol_version<>1 then raise exception 'Upload protocol is not recoverable' using errcode='40901'; end if;
  perform 1 from public.agent_runs where run_id=m.run_id for update;
  perform 1 from public.agent_payload_manifests where manifest_id=p_manifest_id for update;
  select * into u from public.agent_payload_upload_intents where manifest_id=p_manifest_id and object_kind=p_object_kind for update;
  if not found or u.upload_token is distinct from p_upload_token or u.body_sha256 is distinct from p_sha256 or u.body_bytes is distinct from p_bytes then
    raise exception 'Upload evidence identity differs' using errcode='40901';
  end if;
  target_path:=case when p_object_kind='body' then m.storage_path else m.manifest_path end;
  if nullif(p_storage_version,'') is null or not exists(select 1 from storage.objects o
    where o.bucket_id=m.storage_bucket and o.name=target_path and o.version=p_storage_version) then
    raise exception 'Storage version changed during evidence verification' using errcode='40901';
  end if;
  update public.agent_payload_upload_intents set state='uploaded',completed_at=coalesce(completed_at,now())
    where manifest_id=p_manifest_id and object_kind=p_object_kind;
  return 'uploaded';
end $$;

-- ---------------------------------------------------------------------------
-- Citanje, i popis privatnosti koji radi i bez Passa
-- ---------------------------------------------------------------------------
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
set search_path = public, pg_temp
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
  if not exists (
    select 1
    from public.katedra_project_locks l
    where l.project_id = p_project_id
      and l.user_id = p_user_id
      and l.status = 'locked'
      and exists (
        select 1 from public.entitlements e
        where e.user_id = p_user_id
          and e.academic_project_id = p_project_id
          and e.product_id = ('katedra_pass_' || l.product_key)
          and e.provider = 'stripe'
          and e.status = 'active'
          and e.purchase_expires_at > now()
      )
  ) then
    raise exception 'An active exact Katedra Pass is required to list payloads' using errcode = '42501';
  end if;

  return query
  select m.material_id, m.manifest_id, m.storage_bucket,
         m.storage_path, m.manifest_path, m.expires_at
  from public.agent_payload_manifests m
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.material_consent_version='material-storage-v1' and m.material_consent_at is not null and m.material_upload_complete
    and m.deleted_at is null
    and m.expires_at > now()
    and m.material_id <> 'run-context'
    and m.material_id not like 'agent-result:%'
  order by m.created_at desc;
end $$;

create or replace function public.list_material_payload_privacy(p_user_id uuid,p_project_id uuid,p_after uuid default null)
returns table(material_id text,manifest_id uuid,created_at timestamptz,expires_at timestamptz,cleanup text)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if (select auth.uid()) is distinct from p_user_id and public.katedra_request_role()<>'service_role' then
    raise exception 'Only the owner may inspect material privacy' using errcode='42501';
  end if;
  if not exists(select 1 from public.academic_projects p where p.id=p_project_id and p.user_id=p_user_id and p.deleted_at is null) then
    raise exception 'Project is not owned by this account' using errcode='42501';
  end if;
  return query select m.material_id,m.manifest_id,m.created_at,m.expires_at,
    case when m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now() then 'pending' else 'retained' end
  from public.agent_payload_manifests m where m.user_id=p_user_id and m.project_id=p_project_id
    and (m.content_deleted_at is null or exists(
      select 1 from public.agent_material_run_lineage l join public.agent_payload_manifests related on related.run_id=l.run_id
      where l.manifest_id=m.manifest_id and related.user_id=m.user_id and related.project_id=m.project_id and related.content_deleted_at is null
    )) and (p_after is null or m.manifest_id>p_after)
    and m.material_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  order by m.manifest_id limit 101;
end $$;

-- Sirovi odgovori providera (agent-execution) su dokaz za oporavak, vlasnik ih ne cita iz Storagea.
create or replace function public.can_read_agent_payload(p_bucket text,p_path text)
returns boolean language sql stable security definer set search_path=public,pg_temp
as $$
  select exists(
    select 1 from public.agent_payload_manifests m
    join public.academic_projects p on p.id=m.project_id and p.user_id=m.user_id and p.deleted_at is null
    where m.user_id=(select auth.uid()) and m.storage_bucket=p_bucket
      and p_path in(m.storage_path,m.manifest_path)
      and m.material_id not like 'agent-execution:%'
      and (m.material_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        or (m.material_consent_version='material-storage-v1' and m.material_consent_at is not null and m.material_upload_complete))
      and m.deleted_at is null and m.content_deleted_at is null and m.expires_at>now()
      and (m.run_id is null or exists(
        select 1 from public.agent_runs r where r.run_id=m.run_id and r.user_id=m.user_id and r.project_id=m.project_id
          and r.snapshot_consent_version='agentic-snapshot-v1' and r.snapshot_consent_at is not null
      ))
  );
$$;

-- ---------------------------------------------------------------------------
-- Povlacenje pristanka: i bez Passa, zaustavlja i ovisne runove
-- ---------------------------------------------------------------------------
create or replace function public.request_agent_run_payload_deletion(
  p_user_id uuid,
  p_project_id uuid,
  p_run_id uuid,
  p_now timestamptz default now()
) returns table (
  manifest_id uuid,
  storage_bucket text,
  storage_path text,
  manifest_path text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  run_status text;
begin
  if (select auth.uid()) is distinct from p_user_id
     and public.katedra_request_role() <> 'service_role' then
    raise exception 'User may delete payloads only for the authenticated account' using errcode = '42501';
  end if;

  select r.status into run_status
  from public.agent_runs r
  where r.run_id = p_run_id and r.project_id = p_project_id and r.user_id = p_user_id;
  if run_status is null then
    raise exception 'Agent run is missing or does not belong to the project' using errcode = 'P0002';
  end if;
  if run_status not in ('completed', 'blocked', 'failed', 'cancelled') then
    raise exception 'Agent run must be terminal before payload deletion' using errcode = '40901';
  end if;

  return query update public.agent_payload_manifests m
  set deleted_at = coalesce(m.deleted_at, p_now),
      deletion_requested_at = coalesce(m.deletion_requested_at, p_now),
      deletion_error = null,
      updated_at = p_now
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.run_id = p_run_id
    and m.content_deleted_at is null
  returning m.manifest_id, m.storage_bucket, m.storage_path, m.manifest_path;

  if not found then
    update public.agent_runs
    set payload_cleanup_status = 'deleted', payload_deleted_at = coalesce(payload_deleted_at, p_now), payload_cleanup_error = null, updated_at = p_now
    where run_id = p_run_id;
  else
    update public.agent_runs
    set payload_cleanup_status = 'deletion_scheduled', payload_cleanup_error = null, updated_at = p_now
    where run_id = p_run_id;
  end if;
end $$;

create or replace function public.revoke_agent_run_consent(
  p_user_id uuid, p_project_id uuid, p_run_id uuid
) returns table (manifest_id uuid, storage_bucket text, storage_path text, manifest_path text)
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if (select auth.uid()) is distinct from p_user_id
     and public.katedra_request_role() <> 'service_role' then
    raise exception 'Consent withdrawal requires the authenticated owner' using errcode = '42501';
  end if;
  perform 1 from public.agent_runs r
    where r.run_id=p_run_id and r.project_id=p_project_id and r.user_id=p_user_id
    for update;
  if not found then
    raise exception 'Agent run was not found for this owner and project' using errcode = 'P0002';
  end if;

  update public.agent_runs r set
    snapshot_consent_version=null, snapshot_consent_at=null,
    status=case when r.status in ('completed','failed','cancelled') then r.status else 'cancelled' end,
    cancelled_at=case when r.status in ('completed','failed','cancelled') then r.cancelled_at else now() end,
    updated_at=now()
    where r.run_id=p_run_id and r.project_id=p_project_id and r.user_id=p_user_id;

  return query select * from public.request_agent_run_payload_deletion(p_user_id,p_project_id,p_run_id,now());
end $$;

create or replace function public.withdraw_material_payload_consent(p_user_id uuid,p_project_id uuid,p_material_id text)
returns table(manifest_id uuid,material_id text,storage_bucket text,storage_path text,manifest_path text,deleted_at timestamptz,run_id uuid,revoked_run_ids uuid[])
language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.agent_payload_manifests; observed_run uuid; observed_runs uuid[]; current_runs uuid[]; affected_run uuid;
begin
  if (select auth.uid()) is distinct from p_user_id and public.katedra_request_role()<>'service_role' then
    raise exception 'Consent withdrawal requires the authenticated owner' using errcode='42501';
  end if;
  if p_material_id is null or p_material_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'Invalid material identity' using errcode='22023';
  end if;
  if not exists(select 1 from public.academic_projects p where p.id=p_project_id and p.user_id=p_user_id and p.deleted_at is null) then
    raise exception 'Project is not owned by this account' using errcode='42501';
  end if;
  select * into m from public.agent_payload_manifests a where a.user_id=p_user_id and a.project_id=p_project_id and a.material_id=p_material_id;
  if not found then raise exception 'Material was not found' using errcode='P0002'; end if;
  observed_run:=m.run_id;
  select coalesce(array_agg(l.run_id order by l.run_id),'{}'::uuid[]) into observed_runs
    from public.agent_material_run_lineage l where l.manifest_id=m.manifest_id;
  perform 1 from public.agent_runs r where r.run_id=any(observed_runs) and r.user_id=p_user_id and r.project_id=p_project_id order by r.run_id for update;
  select * into m from public.agent_payload_manifests a where a.manifest_id=m.manifest_id for update;
  if not found or m.run_id is distinct from observed_run then
    raise exception 'Material binding changed; retry withdrawal' using errcode='40901';
  end if;
  select coalesce(array_agg(l.run_id order by l.run_id),'{}'::uuid[]) into current_runs
    from public.agent_material_run_lineage l where l.manifest_id=m.manifest_id;
  if current_runs is distinct from observed_runs then
    raise exception 'Material history changed; retry withdrawal' using errcode='40901';
  end if;
  foreach affected_run in array observed_runs loop
    perform public.revoke_agent_run_consent(p_user_id,p_project_id,affected_run);
  end loop;
  update public.agent_payload_manifests a set deleted_at=coalesce(a.deleted_at,now()),
    deletion_requested_at=coalesce(a.deletion_requested_at,now()),updated_at=now() where a.manifest_id=m.manifest_id;
  return query select a.manifest_id,a.material_id,a.storage_bucket,a.storage_path,a.manifest_path,a.deleted_at,a.run_id,observed_runs
    from public.agent_payload_manifests a where a.manifest_id=m.manifest_id;
end $$;

-- ---------------------------------------------------------------------------
-- Fizicko brisanje
-- ---------------------------------------------------------------------------
create or replace function public.agent_payload_deletion_ready(p_manifest_ids uuid[])
returns table (manifest_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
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
    and not public.katedra_payload_upload_in_progress(m.manifest_id);
end $$;

-- Jedino mjesto koje potvrduje brisanje: redak bez ijednog objekta u Storageu. Brave: runovi pa manifesti.
create or replace function public.ack_agent_payload_storage_removal(p_manifest_ids uuid[], p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected integer;
  run_ids uuid[];
  v_now timestamptz := coalesce(p_now, now());
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only the service may finalize physical deletion' using errcode = '42501';
  end if;
  select array_agg(distinct m.run_id) into run_ids
  from public.agent_payload_manifests m
  where m.manifest_id = any (coalesce(p_manifest_ids, '{}'::uuid[]));
  perform 1 from public.agent_runs r where r.run_id = any (run_ids) order by r.run_id for update;
  perform 1 from public.agent_payload_manifests m
  where m.manifest_id = any (coalesce(p_manifest_ids, '{}'::uuid[])) order by m.manifest_id for update;
  update public.agent_payload_manifests m
  set content_deleted_at = v_now, deletion_error = null, updated_at = v_now
  where m.manifest_id in (select d.manifest_id from public.agent_payload_deletion_ready(p_manifest_ids) d)
    and public.katedra_payload_objects(m.storage_bucket, m.storage_path, m.manifest_path) = 0;
  get diagnostics affected = row_count;
  update public.agent_runs r
  set payload_cleanup_status = 'deleted', payload_deleted_at = coalesce(r.payload_deleted_at, v_now),
      payload_cleanup_error = null, updated_at = v_now
  where r.run_id = any (run_ids) and r.status in ('completed', 'blocked', 'failed', 'cancelled')
    and not exists (
      select 1 from public.agent_payload_manifests m where m.run_id = r.run_id and m.content_deleted_at is null
    );
  return affected;
end $$;

create or replace function public.finalize_agent_payload_deletions(p_manifest_ids uuid[],p_now timestamptz default now())
returns table(deleted integer) language sql security definer set search_path=public,pg_temp as $$
  select public.ack_agent_payload_storage_removal(p_manifest_ids,p_now);
$$;

create or replace function public.finalize_agent_run_payload_deletion(p_user_id uuid,p_project_id uuid,p_run_id uuid,p_manifest_ids uuid[])
returns table(deleted integer) language sql security definer set search_path=public,pg_temp as $$
  select public.ack_agent_payload_storage_removal(array(select m.manifest_id from public.agent_payload_manifests m
    where m.user_id=p_user_id and m.project_id=p_project_id and m.run_id=p_run_id and m.manifest_id=any(coalesce(p_manifest_ids,'{}'::uuid[]))),now());
$$;

create or replace function public.finalize_user_agent_payload_deletion(p_user_id uuid,p_manifest_ids uuid[],p_now timestamptz default now())
returns table(deleted integer) language sql security definer set search_path=public,pg_temp as $$
  select public.ack_agent_payload_storage_removal(array(select m.manifest_id from public.agent_payload_manifests m
    where m.user_id=p_user_id and m.manifest_id=any(coalesce(p_manifest_ids,'{}'::uuid[]))),p_now);
$$;

-- 0067 uz potvrdu: Katedra prvo brise objekte pa zove ovu funkciju. Potvrdu dobiva samo redak ciji su
-- objekti stvarno nestali i kojemu nijedan upload vise nije u tijeku; ostali cekaju red iz 0225.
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
set search_path = public, pg_temp
as $$
declare
  ids uuid[];
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may clean temporary payload manifests' using errcode = '42501';
  end if;
  perform 1 from public.agent_runs r
  where r.run_id in (
    select m.run_id from public.agent_payload_manifests m where m.deleted_at is null and m.expires_at <= p_now
  ) order by r.run_id for update;
  with istekli as (
    update public.agent_payload_manifests m
    set deleted_at = p_now, deletion_requested_at = coalesce(m.deletion_requested_at, p_now), updated_at = p_now
    where m.deleted_at is null and m.expires_at <= p_now
    returning m.manifest_id
  )
  select array_agg(i.manifest_id) into ids from istekli i;
  perform public.ack_agent_payload_storage_removal(ids, p_now);
  return query
  select m.manifest_id, m.storage_bucket, m.storage_path, m.manifest_path
  from public.agent_payload_manifests m where m.manifest_id = any (coalesce(ids, '{}'::uuid[]));
end $$;

-- ---------------------------------------------------------------------------
-- Storage: korisnik cita samo zivu kopiju i ne moze izdati potpisanu adresu (ona nadzivi opoziv);
-- u bucket pise samo posluzitelj. Restriktivne politike ne daju nova prava.
-- ---------------------------------------------------------------------------
drop policy if exists agent_payload_live_read on storage.objects;
create policy agent_payload_live_read on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'katedra-temporary-materials' or public.can_read_agent_payload(bucket_id, name));
drop policy if exists agent_payload_no_signed_urls on storage.objects;
create policy agent_payload_no_signed_urls on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'katedra-temporary-materials' or storage.allow_any_operation(array[
    'object.get_authenticated', 'object.get_authenticated_info', 'object.head_authenticated_info',
    'object.list', 'object.list_v2', 'object.delete', 'object.delete_many'
  ]));
drop policy if exists agent_context_immutable on storage.objects;
create policy agent_context_immutable on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'katedra-temporary-materials' or split_part(name, '/', 4) <> 'contexts')
  with check (bucket_id <> 'katedra-temporary-materials' or split_part(name, '/', 4) <> 'contexts');
drop policy if exists agent_context_reserved_insert on storage.objects;
create policy agent_context_reserved_insert on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'katedra-temporary-materials' or split_part(name, '/', 4) <> 'contexts' or exists (
    select 1 from public.agent_payload_manifests m where m.user_id = (select auth.uid())
      and m.storage_bucket = bucket_id and name in (m.storage_path, m.manifest_path)
      and m.context_revision is not null and m.context_state = 'pending' and m.deleted_at is null and m.expires_at > now()));
drop policy if exists agent_run_server_upload_only on storage.objects;
create policy agent_run_server_upload_only on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'katedra-temporary-materials' or array_length(string_to_array(name, '/'), 1) <= 3);
drop policy if exists agent_run_no_client_overwrite on storage.objects;
create policy agent_run_no_client_overwrite on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'katedra-temporary-materials' or array_length(string_to_array(name, '/'), 1) <= 3)
  with check (bucket_id <> 'katedra-temporary-materials' or array_length(string_to_array(name, '/'), 1) <= 3);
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
  -- Okidaci i pomocne funkcije: API uloge ih ne zovu.
  foreach f in array array[
    'enforce_agent_payload_storage_namespace()',
    'guard_agent_payload_retention()',
    'guard_agent_payload_run_consent()',
    'guard_material_payload_custody()',
    'record_material_run_lineage()',
    'guard_unresolved_agent_payload_delete()',
    'enforce_katedra_agent_scope()',
    'katedra_payload_objects(text, text, text)',
    'katedra_payload_upload_in_progress(uuid)'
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
    'claim_agent_payload_upload_reconciliation(integer)',
    'confirm_agent_payload_upload(uuid, text, uuid, text, bigint, text)',
    'agent_payload_deletion_ready(uuid[])',
    'ack_agent_payload_storage_removal(uuid[], timestamptz)',
    'finalize_agent_payload_deletions(uuid[], timestamptz)',
    'finalize_agent_run_payload_deletion(uuid, uuid, uuid, uuid[])',
    'finalize_user_agent_payload_deletion(uuid, uuid[], timestamptz)',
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
    'request_agent_run_payload_deletion(uuid, uuid, uuid, timestamptz)',
    'revoke_agent_run_consent(uuid, uuid, uuid)',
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
