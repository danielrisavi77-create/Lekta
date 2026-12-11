-- Katedra: sinkronizacija rukopisa medu uredajima (opt-in).
--
-- Rukopis je do sada zivio samo u pregledniku (IndexedDB). Ova tablica cuva JEDNU zadnju
-- kopiju rukopisa po (korisnik, projekt) samo za trajni racun koji je izricito ukljucio
-- sinkronizaciju (consent_version = 'manuscript-sync-v1'). Gost i anonimni racun ne sinkroniziraju.
--
-- Konkurentnost: optimisticna, po broju revizije. Klijent salje base_revision; ako se ne
-- poklapa s trenutnom, RPC vraca 'conflict' i zadnju kopiju, nista ne prepisuje.
-- Brisanje racuna: FK on delete cascade prema auth.users. Iskljucenje sinkronizacije ili
-- brisanje projekta brise redak (katedra_delete_manuscript).
--
-- Idempotentno: create ... if not exists, create or replace, drop policy if exists.

create table if not exists public.katedra_manuscript_sync (
  user_id uuid not null references auth.users(id) on delete cascade,
  project_key text not null check (project_key ~ '^[A-Za-z0-9_-]{1,100}$'),
  revision bigint not null check (revision > 0),
  manuscript jsonb not null check (jsonb_typeof(manuscript) = 'object'),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  content_bytes integer not null check (content_bytes between 2 and 5242880),
  title text not null default '' check (length(title) <= 300),
  device_id text check (device_id is null or device_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  consent_version text not null check (consent_version = 'manuscript-sync-v1'),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, project_key)
);

create index if not exists katedra_manuscript_sync_user_updated_idx
  on public.katedra_manuscript_sync (user_id, updated_at desc);

alter table public.katedra_manuscript_sync enable row level security;
revoke all on table public.katedra_manuscript_sync from public, anon, authenticated;
grant select, delete on table public.katedra_manuscript_sync to authenticated;
grant select, delete on table public.katedra_manuscript_sync to service_role;

drop policy if exists katedra_manuscript_sync_owner_select on public.katedra_manuscript_sync;
create policy katedra_manuscript_sync_owner_select on public.katedra_manuscript_sync
  for select to authenticated
  using (user_id = (select auth.uid()) and public.academic_suite_is_permanent_user());

drop policy if exists katedra_manuscript_sync_owner_delete on public.katedra_manuscript_sync;
create policy katedra_manuscript_sync_owner_delete on public.katedra_manuscript_sync
  for delete to authenticated
  using (user_id = (select auth.uid()) and public.academic_suite_is_permanent_user());

comment on table public.katedra_manuscript_sync is
  'Katedra: zadnja sinkronizirana kopija rukopisa po (korisnik, projekt). Samo opt-in, samo trajni racun. Upis iskljucivo kroz katedra_put_manuscript.';

-- Upis s optimisticnom konkurentnoscu. Pise samo vlasnik (auth.uid()), samo trajni racun.
-- p_base_revision = 0 znaci "jos nemam udaljenu kopiju".
create or replace function public.katedra_put_manuscript(
  p_project_key text,
  p_base_revision bigint,
  p_manuscript jsonb,
  p_content_sha256 text,
  p_title text,
  p_device_id text,
  p_consent_version text,
  p_consent_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := (select auth.uid());
  current_row public.katedra_manuscript_sync;
  bytes integer;
begin
  if uid is null or not public.academic_suite_is_permanent_user() then
    raise exception 'Sinkronizacija je dostupna samo prijavljenom trajnom racunu' using errcode = '42501';
  end if;
  if p_consent_version is distinct from 'manuscript-sync-v1' or p_consent_at is null
     or p_consent_at > now() + interval '5 minutes' then
    raise exception 'Privola za sinkronizaciju nije valjana' using errcode = '22023';
  end if;
  if p_project_key is null or p_project_key !~ '^[A-Za-z0-9_-]{1,100}$'
     or p_base_revision is null or p_base_revision < 0
     or p_manuscript is null or jsonb_typeof(p_manuscript) <> 'object'
     or p_content_sha256 is null or p_content_sha256 !~ '^[0-9a-f]{64}$'
     or (p_device_id is not null and p_device_id !~ '^[A-Za-z0-9_-]{1,100}$') then
    raise exception 'Neispravan zahtjev za sinkronizaciju' using errcode = '22023';
  end if;
  bytes := octet_length(p_manuscript::text);
  if bytes > 5242880 then
    raise exception 'Rukopis je prevelik za sinkronizaciju' using errcode = '22023';
  end if;

  -- Serijaliziraj upise za isti projekt (i prvi upis kad redak jos ne postoji).
  perform pg_advisory_xact_lock(hashtextextended('katedra-manuscript:' || uid::text || ':' || p_project_key, 0));
  select * into current_row from public.katedra_manuscript_sync
    where user_id = uid and project_key = p_project_key for update;

  if found then
    if current_row.content_sha256 = p_content_sha256 then
      return jsonb_build_object('status', 'unchanged', 'revision', current_row.revision,
        'updatedAt', current_row.updated_at);
    end if;
    if current_row.revision <> p_base_revision then
      return jsonb_build_object('status', 'conflict', 'revision', current_row.revision,
        'updatedAt', current_row.updated_at, 'deviceId', current_row.device_id);
    end if;
    update public.katedra_manuscript_sync set
      revision = current_row.revision + 1,
      manuscript = p_manuscript,
      content_sha256 = p_content_sha256,
      content_bytes = bytes,
      title = left(coalesce(p_title, ''), 300),
      device_id = p_device_id,
      consent_version = p_consent_version,
      consent_at = p_consent_at,
      updated_at = now()
    where user_id = uid and project_key = p_project_key
    returning * into current_row;
  else
    if p_base_revision <> 0 then
      return jsonb_build_object('status', 'missing');
    end if;
    insert into public.katedra_manuscript_sync(user_id, project_key, revision, manuscript,
      content_sha256, content_bytes, title, device_id, consent_version, consent_at)
    values (uid, p_project_key, 1, p_manuscript, p_content_sha256, bytes,
      left(coalesce(p_title, ''), 300), p_device_id, p_consent_version, p_consent_at)
    returning * into current_row;
  end if;

  return jsonb_build_object('status', 'saved', 'revision', current_row.revision,
    'updatedAt', current_row.updated_at);
end $$;

revoke all on function public.katedra_put_manuscript(text, bigint, jsonb, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.katedra_put_manuscript(text, bigint, jsonb, text, text, text, text, timestamptz) to authenticated;
