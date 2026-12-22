-- Katedra: red za fizicko brisanje isteklih i povucenih privremenih kopija.
--
-- Katedra studentu obecava brisanje najkasnije 72 sata nakon pohrane, a do sada to nista nije pokretalo:
-- Lekta nema ni pg_cron posao ni Edge funkciju za agent_payload_manifests, a Katedrin
-- lib/agents/payload-cleanup.ts nema nijednog pozivatelja. Uz to Katedrin popis gleda samo retke bez
-- deleted_at, pa povucena kopija cije je brisanje jednom palo ne bi bila pokusana ponovno.
--
-- list_pending_agent_payload_deletions(p_now): ugovor iz PR-a #57 (isti potpis). Istekle retke oznaci
-- obrisanima (od tog trenutka se vise ne citaju) i vrati sve cije datoteke jos nisu potvrdeno nestale:
-- materijale, kontekst i rezultate runova. Datoteke brise Edge funkcija cleanup-katedra-payloads kroz
-- Storage API (SQL ne smije i ne moze obrisati bajtove), a finalize_agent_payload_deletions (0224)
-- potvrduje samo ono cega u storage.objects vise nema. Neuspjeh ostaje u redu za sljedeci prolaz.
--
-- RASPORED NIJE OVDJE (treba stvarni PROJECT_REF i tajnu; isto kao 0027). Vlasnik ga ukljucuje nakon
-- deploya funkcije i postavljanja Edge tajne KATEDRA_PAYLOAD_CLEANUP_CRON_SECRET:
--
-- select cron.schedule('cleanup-katedra-payloads', '*/15 * * * *', $$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/cleanup-katedra-payloads',
--     headers := jsonb_build_object('Content-Type', 'application/json',
--       'Authorization', 'Bearer <KATEDRA_PAYLOAD_CLEANUP_CRON_SECRET>'),
--     body := '{}'::jsonb);
-- $$);

create or replace function public.list_pending_agent_payload_deletions(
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
    raise exception 'Only service role may list pending temporary payload deletions' using errcode = '42501';
  end if;
  return query
  with kandidati as (
    select m.manifest_id
    from public.agent_payload_manifests m
    where m.content_deleted_at is null
      and (m.deleted_at is not null or m.expires_at <= p_now)
      and not public.katedra_payload_upload_in_progress(m.manifest_id)
    order by m.expires_at, m.manifest_id
    limit 500
    for update skip locked
  )
  update public.agent_payload_manifests m
  set deleted_at = coalesce(m.deleted_at, p_now), updated_at = p_now
  from kandidati k
  where m.manifest_id = k.manifest_id
  returning m.manifest_id, m.storage_bucket, m.storage_path, m.manifest_path;
end $$;

alter function public.list_pending_agent_payload_deletions(timestamptz) owner to postgres;
revoke all on function public.list_pending_agent_payload_deletions(timestamptz) from public, anon, authenticated;
grant execute on function public.list_pending_agent_payload_deletions(timestamptz) to service_role;

-- Datoteke bez zivog retka: ostaci prije 0224, obrisani projekt ili korisnik, upload koji je stigao nakon
-- potvrde brisanja. Red iznad ih ne vidi jer polazi od manifesta. Prag od 60 minuta pokriva upload koji
-- je krenuo prije nego sto je redak zapisan (stari agentni put). Oznaceno istekle retke vodi red iznad.
create or replace function public.find_orphan_katedra_payload_objects(
  p_grace_minutes integer default 60,
  p_limit integer default 500
) returns table (object_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may list orphan payload objects' using errcode = '42501';
  end if;
  return query
  select o.name::text
  from storage.objects o
  where o.bucket_id = 'katedra-temporary-materials'
    and o.created_at < now() - make_interval(mins => greatest(coalesce(p_grace_minutes, 60), 15))
    and not exists (
      select 1 from public.agent_payload_manifests m
      where m.storage_bucket = o.bucket_id
        and o.name in (m.storage_path, m.manifest_path)
        and m.content_deleted_at is null
    )
  order by o.created_at, o.name
  limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end $$;

alter function public.find_orphan_katedra_payload_objects(integer, integer) owner to postgres;
revoke all on function public.find_orphan_katedra_payload_objects(integer, integer) from public, anon, authenticated;
grant execute on function public.find_orphan_katedra_payload_objects(integer, integer) to service_role;

notify pgrst, 'reload schema';
