-- Katedra: pravo na AI za projekt bez Passa (ugovor KATEDRA_PROJECT_ACCESS_CONTRACT.md).
--
-- Novcanik (katedra_wallets) vrijedi za cijeli racun, a besplatni starter za jedan projekt, pa stanje
-- novcanika samo po sebi ne smije odobriti projekt. Bez ove funkcije Katedra na svaki projekt bez
-- Passa vraca 503.
--
-- katedra_authorize_project_ai(p_user, p_project_id) -> jsonb
--   { status: 'allowed', balance }              aktivan Pass projekta ili preostali starter
--   { status: 'insufficient_balance', balance } starter je potrosen
--   { status: 'no_grant', balance: 0 }          racun nema pravo na starter: anonimni racun, ili je vec
--                                               iskoristio katedra_billing_settings.starter_projects
--   greska 42501                                tudi, obrisani ili nepostojeci projekt, kriva uloga
--
-- Starter od 5000 jedinica (FREE_STARTER_TOKENS u Katedrinom lib/katedra-free-starter.js) dodjeljuje se
-- ovdje, idempotentno, istim kljucem 'free:<projekt>' kao Katedrin stari put: uz ugovor v2/v3 Katedra ga
-- sama vise ne dodjeljuje. Broj startera po racunu broji se iz katedra_topups, koji korisnik ne moze
-- brisati, pa brisanje i ponovno stvaranje projekta ne daje novi. Preostalo = 5000 minus naplate TOG projekta, nikad vise od novcanika.
-- Dva istodobna zahtjeva istog projekta zaustavlja rezervacija (0219, ugovor v3), jer ovaj poziv ne
-- nosi request_id.

create or replace function public.katedra_authorize_project_ai(
  p_user uuid,
  p_project_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_starter constant bigint := 5000;
  v_session text;
  v_wallet bigint;
  v_spent bigint;
  v_left bigint;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may authorize project AI' using errcode = '42501';
  end if;
  if p_user is null or p_project_id is null then
    raise exception 'Invalid project AI authorization' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the billing user' using errcode = '42501';
  end if;

  -- Isti kljuc kao katedra_reserve_request: dodjela i citanje ne preklapaju se s rezervacijom.
  perform pg_advisory_xact_lock(hashtext(p_user::text));
  perform public.katedra_close_stale_pending(p_user);

  if exists (
    select 1 from public.entitlements e
    where e.user_id = p_user
      and e.academic_project_id = p_project_id
      and e.provider = 'stripe'
      and e.status = 'active'
      and e.purchase_expires_at > now()
      and (
        e.product_id in ('katedra_pass_seminarski', 'katedra_pass_zavrsni', 'katedra_pass_diplomski',
          'katedra_pass_specijalisticki', 'katedra_pass_doktorski')
        or (e.product_id is null and e.work_type in ('seminarski', 'zavrsni', 'diplomski'))
      )
  ) then
    select w.balance into v_wallet from public.katedra_wallets w where w.user_id = p_user;
    return jsonb_build_object('status', 'allowed', 'balance', coalesce(v_wallet, 0));
  end if;

  -- Samo trajni racun (isto pravilo kao 0039). Nepoznato nije dopusteno.
  if not exists (select 1 from auth.users u where u.id = p_user and u.is_anonymous is false) then
    return jsonb_build_object('status', 'no_grant', 'balance', 0);
  end if;

  v_session := 'free:' || p_project_id::text;
  if (
    select count(*) from public.katedra_topups t
    where t.user_id = p_user and t.stripe_session_id like 'free:%' and t.stripe_session_id <> v_session
  ) >= (select s.starter_projects from public.katedra_billing_settings s)
  and not exists (select 1 from public.katedra_topups t where t.stripe_session_id = v_session) then
    return jsonb_build_object('status', 'no_grant', 'balance', 0);
  end if;
  perform public.katedra_grant(p_user, c_starter, v_session, 0);
  if not exists (
    select 1 from public.katedra_topups t where t.stripe_session_id = v_session and t.user_id = p_user
  ) then
    return jsonb_build_object('status', 'no_grant', 'balance', 0);
  end if;

  select coalesce(sum(a.charged), 0)::bigint into v_spent
  from public.katedra_billing_attempts a
  where a.project_id = p_project_id
    and a.user_id = p_user
    and a.status in ('settled', 'pending_reconciliation');
  select w.balance into v_wallet from public.katedra_wallets w where w.user_id = p_user;

  v_left := greatest(least(c_starter - v_spent, coalesce(v_wallet, 0)), 0);
  return jsonb_build_object(
    'status', case when v_left > 0 then 'allowed' else 'insufficient_balance' end,
    'balance', v_left
  );
end $$;

alter function public.katedra_authorize_project_ai(uuid, uuid) owner to postgres;
revoke all on function public.katedra_authorize_project_ai(uuid, uuid) from public, anon, authenticated;
grant execute on function public.katedra_authorize_project_ai(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
