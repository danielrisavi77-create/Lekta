-- 0215_admin_profile_demand_stats.sql
-- Agregat potraznje po profilu fakulteta i vrsti rada iz anonimnih analytics dogadjaja.
--
-- Izvor: analytics_events (0034). Dogadjaji paywall_viewed, checkout_started i repair_completed
-- nose data.profileId i data.workType (PR #506; allowlist u src/analytics/event-sanitizer.ts).
-- Funkcija vraca SAMO brojeve po (profileId, workType): nikad redak dogadjaja, path, app_version
-- ni ikakav identifikator. analytics_events ionako nema user_id ni ip_hash.
--
-- Pristup: isti obrazac kao admin_coverage_stats (0065). security definer, prazan search_path,
-- revoke od public/anon/authenticated, grant samo service_role. Zove je jedino Edge funkcija
-- admin-stats (JWT + admin_users gate) kad se ovaj pogled ugradi u dispatcher.
--
-- Idempotentno: create or replace, revoke i grant su ponovljivi.

create or replace function admin_profile_demand_stats(p_from timestamptz, p_to timestamptz, p_limit int default 100)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with ev as (
    select
      coalesce(nullif(left(e.data->>'profileId', 80), ''), 'nepoznato') as profile_id,
      coalesce(nullif(left(e.data->>'workType', 40), ''), 'nepoznato') as work_type,
      e.event
    from public.analytics_events e
    where e.created_at >= p_from and e.created_at < p_to
      and e.event in ('paywall_viewed', 'checkout_started', 'repair_completed')
  ),
  cells as (
    select profile_id, work_type,
      count(*) filter (where event = 'paywall_viewed') as paywall_viewed,
      count(*) filter (where event = 'checkout_started') as checkout_started,
      count(*) filter (where event = 'repair_completed') as repair_completed
    from ev
    group by profile_id, work_type
    order by count(*) filter (where event = 'paywall_viewed') desc,
             count(*) filter (where event = 'checkout_started') desc,
             profile_id, work_type
    limit greatest(least(coalesce(p_limit, 100), 500), 1)
  )
  select jsonb_build_object(
    'generatedAt', now(),
    'range', jsonb_build_object('from', p_from, 'to', p_to),
    'cells', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'profileId', profile_id, 'workType', work_type,
        'paywallViewed', paywall_viewed, 'checkoutStarted', checkout_started,
        'repairCompleted', repair_completed
      ) order by paywall_viewed desc, checkout_started desc, profile_id, work_type), '[]'::jsonb)
      from cells
    )
  );
$$;

comment on function admin_profile_demand_stats(timestamptz, timestamptz, int) is
  'Potraznja po profilu fakulteta i vrsti rada: brojevi paywall_viewed, checkout_started, repair_completed iz analytics_events. Bez osobnih podataka. Samo service_role (admin-stats).';

revoke all on function admin_profile_demand_stats(timestamptz, timestamptz, int) from public, anon, authenticated;
grant execute on function admin_profile_demand_stats(timestamptz, timestamptz, int) to service_role;
