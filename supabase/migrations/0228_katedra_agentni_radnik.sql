-- Katedra: ugovor agentnog radnika (pristanak na snimku, kontekst, rezultati, izvrsenja kod providera).
--
-- Produkcija ovo vec ima iz 0104 do 0114 (PR #57, primijenjene, a nespojene); cista baza iz mastera nema, a
-- Katedra sve ove RPC-e zove. Datoteka ih u repozitoriju prvi put zapisuje i obje baze dovodi na isti oblik.
-- Tijela su iz #57, izmijenjen je samo izvor uloge (0218). Stupci i cuvari su u 0224, opoziv u 0224,
-- naplata u 0226. Agenti u Katedri ostaju ugaseni njezinom postavkom; ova migracija nista ne ukljucuje.

create or replace function public.record_agent_run_snapshot_consent(
  p_user_id uuid,
  p_project_id uuid,
  p_run_id uuid,
  p_consent_version text,
  p_consent_at timestamptz
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if (select auth.uid()) is distinct from p_user_id
     and public.katedra_request_role() <> 'service_role' then
    raise exception 'User may record consent only for the authenticated account' using errcode = '42501';
  end if;
  if p_consent_version <> 'agentic-snapshot-v1'
     or p_consent_at is null
     or p_consent_at > now() + interval '5 minutes'
     or p_consent_at < now() - interval '90 days' then
    raise exception 'Agent snapshot consent is invalid or stale' using errcode = '22023';
  end if;

  update public.agent_runs
  set snapshot_consent_version = p_consent_version,
      snapshot_consent_at = p_consent_at,
      payload_cleanup_status = 'temporarily_uploaded',
      payload_expires_at = coalesce(payload_expires_at, now() + interval '72 hours'),
      payload_cleanup_error = null,
      updated_at = now()
  where run_id = p_run_id
    and project_id = p_project_id
    and user_id = p_user_id
    and status = 'initializing';

  if not found then
    raise exception 'Agent run is missing, inactive or does not belong to the project' using errcode = '40901';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Kontekst runa: rezerviraj, posalji, pa objavi atomarno; plan odobrava vlasnik
-- ---------------------------------------------------------------------------
create or replace function public.assert_agent_context_edit(p_user_id uuid,p_project_id uuid,p_run_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_user_id is null or p_project_id is null or p_run_id is null
    or ((select auth.uid()) is distinct from p_user_id and public.katedra_request_role()<>'service_role') then
    raise exception 'Context owner mismatch' using errcode='42501';
  end if;
  perform 1 from public.agent_runs r where r.run_id=p_run_id and r.user_id=p_user_id and r.project_id=p_project_id
    and r.status in ('initializing','paused','blocked')
    and r.snapshot_consent_version='agentic-snapshot-v1'
    and r.snapshot_consent_at between now()-interval '90 days' and now()
    and r.payload_cleanup_status not in ('deletion_scheduled','deleted') for update;
  if not found then raise exception 'Run is not editable or snapshot consent is missing' using errcode='40901'; end if;
  if not exists(select 1 from public.academic_projects p
    join public.katedra_project_locks l on l.project_id=p.id and l.user_id=p.user_id and l.status='locked'
    join public.entitlements e on e.user_id=l.user_id and e.academic_project_id=p.id
      and e.product_id='katedra_pass_'||l.product_key and e.provider='stripe'
      and e.status='active' and e.purchase_expires_at>now()
    where p.id=p_project_id and p.user_id=p_user_id and p.deleted_at is null) then
    raise exception 'An active exact project Pass is required' using errcode='42501';
  end if;
end $$;

create or replace function public.reserve_agent_run_context(p_user_id uuid,p_project_id uuid,p_run_id uuid)
returns table(manifest_id uuid,context_revision uuid,storage_path text,manifest_path text,expires_at timestamptz)
language plpgsql security definer set search_path=public,pg_temp as $$
declare revision uuid:=gen_random_uuid(); base_id uuid; prefix text; target_expiry timestamptz:=now()+interval '72 hours';
begin
  perform public.assert_agent_context_edit(p_user_id,p_project_id,p_run_id);
  select m.manifest_id into base_id from public.agent_payload_manifests m
    where m.run_id=p_run_id and m.material_id='run-context' and m.context_state='active' and m.deleted_at is null;
  prefix:=p_user_id::text||'/'||p_project_id::text||'/'||p_run_id::text||'/contexts/'||revision::text||'/';
  return query insert into public.agent_payload_manifests as m
    (user_id,project_id,run_id,material_id,storage_bucket,storage_path,manifest_path,expires_at,
      context_revision,context_state,context_base_manifest_id,context_expires_at)
    values(p_user_id,p_project_id,p_run_id,'run-context','katedra-temporary-materials',prefix||'manuscript-context.json',
      prefix||'manuscript-context.manifest.json',now()+interval '15 minutes',revision,'pending',base_id,target_expiry)
    returning m.manifest_id,m.context_revision,m.storage_path,m.manifest_path,m.context_expires_at;
end $$;

create or replace function public.replace_agent_payloads_for_run(
  p_user_id uuid,
  p_project_id uuid,
  p_run_id uuid,
  p_material_ids text[]
) returns table (
  material_id text,
  manifest_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested_count integer := coalesce(array_length(p_material_ids, 1), 0);
  eligible_count integer := 0;
begin
  if (select auth.uid()) is distinct from p_user_id
     and public.katedra_request_role() <> 'service_role' then
    raise exception 'User may replace payloads only for the authenticated account' using errcode = '42501';
  end if;
  if p_user_id is null or p_project_id is null or p_run_id is null then
    raise exception 'Invalid agent payload replacement request' using errcode = '22023';
  end if;
  if requested_count > 100 then
    raise exception 'Too many payloads to replace' using errcode = '22023';
  end if;
  if exists (
    select 1 from (
      select unnest(coalesce(p_material_ids, '{}'::text[])) as material_id
      group by material_id
      having count(*) > 1
    ) duplicate_ids
  ) then
    raise exception 'Duplicate payload ids are not allowed' using errcode = '22023';
  end if;
  if exists (
    select 1
    from unnest(coalesce(p_material_ids, '{}'::text[])) as requested(material_id)
    where nullif(trim(requested.material_id), '') is null
       or length(requested.material_id) > 200
       or requested.material_id = 'run-context'
       or requested.material_id like 'agent-result:%'
       or requested.material_id like 'agent-execution:%'
  ) then
    raise exception 'Only user input material ids may be replaced' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user_id and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the user' using errcode = '42501';
  end if;
  -- Serialize replacement requests for the same run before checking or
  -- mutating its selection. This also keeps the lock order consistent with
  -- worker lifecycle transitions, which lock the run before its steps.
  perform 1
  from public.agent_runs r
  where r.run_id = p_run_id
    and r.project_id = p_project_id
    and r.user_id = p_user_id
    and r.status in ('initializing', 'pending', 'running', 'paused', 'blocked')
  for update;

  if not found then
    raise exception 'Agent run is missing, inactive or does not belong to the project' using errcode = '40901';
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
          and e.status = 'active'
          and e.purchase_expires_at > now()
      )
  ) then
    raise exception 'An active exact Katedra Pass is required for temporary payloads' using errcode = '42501';
  end if;

  -- Lock every requested material before eligibility is evaluated. Without
  -- this second lock, two runs could both observe the same unassigned
  -- material and attach it successfully in competing transactions.
  perform 1
  from public.agent_payload_manifests m
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.material_id = any(coalesce(p_material_ids, '{}'::text[]))
  order by m.material_id
  for update;

  select count(*)::integer into eligible_count
  from public.agent_payload_manifests m
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.material_id = any(coalesce(p_material_ids, '{}'::text[]))
    and m.deleted_at is null
    and m.expires_at > now()
    and (
      m.run_id is null
      or m.run_id = p_run_id
      or not exists (
        select 1 from public.agent_runs previous
        where previous.run_id = m.run_id
          and previous.status in ('initializing', 'pending', 'running', 'paused', 'blocked')
      )
    );

  if eligible_count <> requested_count then
    raise exception 'One or more requested payloads are missing, expired or already active in another run' using errcode = '40901';
  end if;

  update public.agent_payload_manifests m
  set run_id = null, updated_at = now()
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.run_id = p_run_id
    and m.deleted_at is null
    and m.material_id <> 'run-context'
    and m.material_id not like 'agent-result:%'
    and m.material_id not like 'agent-execution:%';

  return query
  update public.agent_payload_manifests m
  set run_id = p_run_id, updated_at = now()
  where m.user_id = p_user_id
    and m.project_id = p_project_id
    and m.material_id = any(coalesce(p_material_ids, '{}'::text[]))
    and m.deleted_at is null
    and m.expires_at > now()
    and (
      m.run_id is null
      or m.run_id = p_run_id
      or not exists (
        select 1 from public.agent_runs previous
        where previous.run_id = m.run_id
          and previous.status in ('initializing', 'pending', 'running', 'paused', 'blocked')
      )
    )
  returning m.material_id, m.manifest_id;
end $$;

create or replace function public.commit_agent_run_context(p_user_id uuid,p_project_id uuid,p_run_id uuid,p_manifest_id uuid,p_material_ids text[])
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare candidate public.agent_payload_manifests; current_id uuid; sorted_ids text[];
begin
  perform public.assert_agent_context_edit(p_user_id,p_project_id,p_run_id);
  select * into candidate from public.agent_payload_manifests m where m.manifest_id=p_manifest_id
    and m.user_id=p_user_id and m.project_id=p_project_id and m.run_id=p_run_id and m.material_id='run-context'
    and m.context_revision is not null and m.deleted_at is null and m.expires_at>now() for update;
  if not found then raise exception 'Context reservation unavailable' using errcode='40901'; end if;
  select coalesce(array_agg(v order by v),'{}') into sorted_ids from unnest(coalesce(p_material_ids,'{}')) v;
  select m.manifest_id into current_id from public.agent_payload_manifests m
    where m.run_id=p_run_id and m.material_id='run-context' and m.context_state='active' and m.deleted_at is null;
  if candidate.context_state='active' then
    if current_id=p_manifest_id and candidate.context_material_ids is not distinct from sorted_ids then return p_manifest_id; end if;
    raise exception 'Context commit replay differs' using errcode='40901';
  end if;
  if current_id is distinct from candidate.context_base_manifest_id then
    raise exception 'Active context changed since reservation' using errcode='40901';
  end if;
  if (select count(*) from storage.objects o where o.bucket_id=candidate.storage_bucket
    and o.name in(candidate.storage_path,candidate.manifest_path))<>2 then
    raise exception 'Both context objects must exist before commit' using errcode='40901';
  end if;
  -- Isti run lock i ista transakcija: nevaljan materijal ne mijenja ni izbor ni kontekst.
  perform public.replace_agent_payloads_for_run(p_user_id,p_project_id,p_run_id,p_material_ids);
  update public.agent_payload_manifests set deleted_at=now(),deletion_requested_at=now(),updated_at=now()
    where manifest_id=current_id;
  update public.agent_payload_manifests set context_state='active',expires_at=context_expires_at,
    context_material_ids=sorted_ids,updated_at=now() where manifest_id=p_manifest_id;
  return p_manifest_id;
end $$;

create or replace function public.approve_agent_run_context_plan(
  p_user_id uuid,p_project_id uuid,p_run_id uuid,p_context_revision uuid,p_plan_revision text,p_approve boolean
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare approval jsonb;
begin
  perform public.assert_agent_context_edit(p_user_id,p_project_id,p_run_id);
  if p_approve is distinct from true or p_plan_revision is null or p_plan_revision !~ '^[a-f0-9]{64}$' then
    raise exception 'Explicit approval of the displayed plan revision is required' using errcode='22023';
  end if;
  approval:=jsonb_build_object('schemaVersion',1,'runId',p_run_id,'projectId',p_project_id,
    'planRevision',p_plan_revision,'approvedBy',p_user_id,'approvedAt',now());
  update public.agent_payload_manifests set context_plan_approval=approval,updated_at=now()
    where user_id=p_user_id and project_id=p_project_id and run_id=p_run_id
      and material_id='run-context' and context_state='active' and context_revision=p_context_revision
      and deleted_at is null and expires_at>now();
  if not found then raise exception 'The active context revision changed' using errcode='40901'; end if;
  return approval;
end $$;

create or replace function public.reserve_agent_result_payload(
  p_user_id uuid,p_project_id uuid,p_run_id uuid,p_step_id uuid,p_attempt integer
) returns table(manifest_id uuid,storage_path text,manifest_path text,created_at timestamptz,expires_at timestamptz)
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.agent_runs; m public.agent_payload_manifests; target_path text; target_material text;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only the service may allocate agent results' using errcode='42501';
  end if;
  select * into r from public.agent_runs where run_id=p_run_id and user_id=p_user_id and project_id=p_project_id for update;
  if not found or r.snapshot_consent_version is distinct from 'agentic-snapshot-v1' or r.snapshot_consent_at is null
    or r.status not in ('pending','running','paused','blocked') then raise exception 'Run result consent is unavailable' using errcode='40901'; end if;
  if p_attempt is null or p_attempt not between 1 and 3 or not exists(select 1 from public.agent_steps s
    where s.step_id=p_step_id and s.run_id=p_run_id and s.attempt=p_attempt and s.status in ('running','verified','failed')) then
    raise exception 'Result step identity is invalid' using errcode='40901';
  end if;
  if not exists(select 1 from public.academic_projects p
    join public.katedra_project_locks l on l.project_id=p.id and l.user_id=p.user_id and l.status='locked'
    join public.entitlements e on e.user_id=l.user_id and e.academic_project_id=p.id
      and e.product_id='katedra_pass_'||l.product_key and e.provider='stripe' and e.status='active' and e.purchase_expires_at>now()
    where p.id=p_project_id and p.user_id=p_user_id and p.deleted_at is null) then
    raise exception 'An active exact project Pass is required' using errcode='42501';
  end if;
  target_path:=p_user_id::text||'/'||p_project_id::text||'/'||p_run_id::text||'/results/'||p_step_id::text||'-'||p_attempt::text||'.json';
  target_material:='agent-result:'||p_step_id::text||':'||p_attempt::text;
  select * into m from public.agent_payload_manifests p where p.storage_path=target_path for update;
  if found then
    if m.user_id is distinct from p_user_id or m.project_id is distinct from p_project_id or m.run_id is distinct from p_run_id
      or m.material_id<>target_material or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now() or m.upload_protocol_version<>1 then
      raise exception 'Result allocation is unavailable' using errcode='40901';
    end if;
  else
    insert into public.agent_payload_manifests(user_id,project_id,run_id,material_id,storage_bucket,storage_path,manifest_path,expires_at)
    values(p_user_id,p_project_id,p_run_id,target_material,'katedra-temporary-materials',target_path,left(target_path,length(target_path)-5)||'.manifest.json',now()+interval '72 hours') returning * into m;
  end if;
  return query select m.manifest_id,m.storage_path,m.manifest_path,m.created_at,m.expires_at;
end $$;

-- ---------------------------------------------------------------------------
-- Izvrsenja kod providera: najvise jedan poziv po identitetu zahtjeva, i nakon pada radnika
-- ---------------------------------------------------------------------------
-- Bez teksta upita i odgovora. Identitet potrosenog zahtjeva prezivi brisanje runa, projekta i kopija.
create table if not exists public.agent_provider_executions (
  execution_id uuid primary key default gen_random_uuid(),
  request_id text not null unique check(length(request_id) between 1 and 100),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null,
  run_id uuid not null,
  context_revision uuid not null,
  step_id uuid not null,
  attempt smallint not null check(attempt between 1 and 3),
  operation text not null check(operation in ('provider','passage')),
  provider text not null check(length(provider) between 1 and 100),
  model text not null check(length(model) between 1 and 100),
  input_sha256 text not null check(input_sha256 ~ '^[0-9a-f]{64}$'),
  state text not null default 'claimed' check(state in ('claimed','started','response_ready','settled')),
  lease_owner uuid not null,
  lease_expires_at timestamptz not null,
  start_token uuid,
  started_at timestamptz,
  manifest_id uuid,
  response_sha256 text check(response_sha256 ~ '^[0-9a-f]{64}$'),
  response_bytes bigint check(response_bytes between 1 and 1500000),
  descriptor_sha256 text check(descriptor_sha256 ~ '^[0-9a-f]{64}$'),
  descriptor_bytes bigint check(descriptor_bytes between 1 and 1500000),
  input_tokens integer check(input_tokens>=0),
  output_tokens integer check(output_tokens>=0),
  charged bigint check(charged>0),
  pricing_version text check(length(pricing_version) between 1 and 100),
  response_recorded_at timestamptz,
  response_committed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.agent_provider_executions enable row level security;
revoke all on public.agent_provider_executions from public,anon,authenticated,service_role;
grant select on public.agent_provider_executions to service_role;

-- Red brava: run, izvrsenje, manifest i intent, pa brave naplate i novcanika.
create or replace function public.assert_agent_execution_scope(
  p_user uuid,p_project uuid,p_run uuid,p_context uuid
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.agent_runs;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only service may access provider executions' using errcode='42501';
  end if;
  select * into r from public.agent_runs where run_id=p_run and user_id=p_user and project_id=p_project for update;
  if not found or r.status not in ('pending','running','paused','blocked','completed')
    or r.snapshot_consent_version is distinct from 'agentic-snapshot-v1'
    or r.snapshot_consent_at is null or r.snapshot_consent_at>now()
    or r.payload_cleanup_status in ('deletion_scheduled','deleted') then
    raise exception 'Execution run consent unavailable' using errcode='40901';
  end if;
  if not exists(select 1 from public.agent_payload_manifests m where m.run_id=p_run
    and m.user_id=p_user and m.project_id=p_project and m.material_id='run-context'
    and m.context_revision=p_context and m.context_state='active'
    and m.deleted_at is null and m.content_deleted_at is null and m.expires_at>now()) then
    raise exception 'Execution context unavailable' using errcode='40901';
  end if;
  if not exists(select 1 from public.academic_projects p
    join public.katedra_project_locks l on l.project_id=p.id and l.user_id=p.user_id and l.status='locked'
    join public.entitlements e on e.user_id=l.user_id and e.academic_project_id=p.id
      and e.product_id='katedra_pass_'||l.product_key and e.provider='stripe'
      and e.status='active' and e.purchase_expires_at>now()
    where p.id=p_project and p.user_id=p_user and p.deleted_at is null) then
    raise exception 'An active exact project Pass is required' using errcode='42501';
  end if;
end $$;

create or replace function public.claim_agent_provider_execution(p_identity jsonb,p_owner uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.agent_provider_executions; m public.agent_payload_manifests;
  u uuid; p uuid; r uuid; c uuid; s uuid; a smallint;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only service may claim provider executions' using errcode='42501';
  end if;
  if p_identity is null or jsonb_typeof(p_identity)<>'object' or p_owner is null
    or p_identity-array['userId','projectId','runId','contextRevision','stepId','attempt','operation','provider','model','inputSha256','requestId']<>'{}'::jsonb
    or not(p_identity ?& array['userId','projectId','runId','contextRevision','stepId','attempt','operation','provider','model','inputSha256','requestId'])
    or coalesce(jsonb_typeof(p_identity->'attempt'),'')<>'number'
    or coalesce(p_identity->>'attempt','') !~ '^[123]$'
    or coalesce(p_identity->>'operation','') not in ('provider','passage')
    or coalesce(p_identity->>'inputSha256','') !~ '^[0-9a-f]{64}$'
    or coalesce(length(trim(p_identity->>'requestId')),0) not between 1 and 100
    or coalesce(length(trim(p_identity->>'provider')),0) not between 1 and 100
    or coalesce(length(trim(p_identity->>'model')),0) not between 1 and 100 then
    raise exception 'Invalid execution identity' using errcode='22023';
  end if;
  u:=(p_identity->>'userId')::uuid; p:=(p_identity->>'projectId')::uuid;
  r:=(p_identity->>'runId')::uuid; c:=(p_identity->>'contextRevision')::uuid;
  s:=(p_identity->>'stepId')::uuid; a:=(p_identity->>'attempt')::smallint;
  if u is null or p is null or r is null or c is null or s is null or a not between 1 and 3 then
    raise exception 'Invalid execution scope' using errcode='22023';
  end if;
  perform public.assert_agent_execution_scope(u,p,r,c);
  -- The run lock serializes same-run callers; the unique request key catches
  -- cross-run collisions without leaking another execution's metadata.
  select * into e from public.agent_provider_executions where request_id=p_identity->>'requestId' for update;
  if found then
    if row(e.user_id,e.project_id,e.run_id,e.context_revision,e.step_id,e.attempt,e.operation,e.provider,e.model,e.input_sha256)
      is distinct from row(u,p,r,c,s,a,p_identity->>'operation',p_identity->>'provider',p_identity->>'model',p_identity->>'inputSha256') then
      raise exception 'Execution identity conflict' using errcode='23505';
    end if;
    if e.state<>'claimed' then
      select * into m from public.agent_payload_manifests where manifest_id=e.manifest_id;
      if not found or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now() then
        return jsonb_build_object('status','unavailable','executionId',e.execution_id);
      end if;
      return jsonb_build_object('status',case when e.state in ('response_ready','settled') then e.state
          when e.response_recorded_at is not null then 'response_recorded' else 'unresolved' end,
        'executionId',e.execution_id,'manifestId',m.manifest_id,'storagePath',m.storage_path,
        'manifestPath',m.manifest_path,'expiresAt',m.expires_at,
        'responseSha256',e.response_sha256,'responseBytes',e.response_bytes,
        'descriptorSha256',e.descriptor_sha256,'descriptorBytes',e.descriptor_bytes,
        'inputTokens',e.input_tokens,'outputTokens',e.output_tokens,'charged',e.charged,'pricingVersion',e.pricing_version);
    end if;
    if e.lease_owner<>p_owner and e.lease_expires_at>now() then
      return jsonb_build_object('status','busy','executionId',e.execution_id);
    end if;
    if e.lease_expires_at<=now() then
      update public.agent_provider_executions set lease_owner=p_owner,lease_expires_at=now()+interval '60 seconds'
        where execution_id=e.execution_id returning * into e;
    end if;
  else
    insert into public.agent_provider_executions(request_id,user_id,project_id,run_id,context_revision,
      step_id,attempt,operation,provider,model,input_sha256,lease_owner,lease_expires_at)
    values(p_identity->>'requestId',u,p,r,c,s,a,p_identity->>'operation',p_identity->>'provider',
      p_identity->>'model',p_identity->>'inputSha256',p_owner,now()+interval '60 seconds') returning * into e;
  end if;
  return jsonb_build_object('status','claimed','executionId',e.execution_id,'leaseExpiresAt',e.lease_expires_at);
end $$;

create or replace function public.start_agent_provider_execution(p_execution uuid,p_owner uuid,p_worker_id text,p_step_claimed_at timestamptz)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.agent_provider_executions; m public.agent_payload_manifests; prefix text;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only service may start provider executions' using errcode='42501';
  end if;
  select * into e from public.agent_provider_executions where execution_id=p_execution;
  if not found then raise exception 'Execution unavailable' using errcode='40901'; end if;
  perform public.assert_agent_execution_scope(e.user_id,e.project_id,e.run_id,e.context_revision);
  select * into e from public.agent_provider_executions where execution_id=p_execution for update;
  if e.state<>'claimed' then return jsonb_build_object('status','unresolved','executionId',e.execution_id); end if;
  if p_owner is null or e.lease_owner<>p_owner or e.lease_expires_at<=now() then
    raise exception 'Execution lease unavailable' using errcode='40901';
  end if;
  if not exists(select 1 from public.agent_steps s where s.step_id=e.step_id and s.run_id=e.run_id
      and s.attempt=e.attempt and s.status='running'
      and s.lease_owner=p_worker_id and s.claimed_at=p_step_claimed_at and s.lease_expires_at>now())
    or not exists(select 1 from public.agent_runs r where r.run_id=e.run_id and r.status='running') then
    raise exception 'Execution step is not running' using errcode='40901';
  end if;
  prefix:=e.user_id::text||'/'||e.project_id::text||'/'||e.run_id::text||'/executions/'||e.execution_id::text;
  insert into public.agent_payload_manifests(user_id,project_id,run_id,material_id,storage_bucket,storage_path,manifest_path,expires_at)
    values(e.user_id,e.project_id,e.run_id,'agent-execution:'||e.execution_id::text,
      'katedra-temporary-materials',prefix||'.json',prefix||'.manifest.json',now()+interval '72 hours') returning * into m;
  -- Never regenerate under a legacy billing identity, even if its response was
  -- never captured. Existing billing authority uses the same advisory key.
  perform pg_advisory_xact_lock(hashtext(e.request_id));
  if exists(select 1 from public.katedra_billing_attempts where request_id=e.request_id) then
    raise exception 'Billing identity already consumed' using errcode='23505';
  end if;
  update public.agent_provider_executions set state='started',start_token=gen_random_uuid(),started_at=now(),manifest_id=m.manifest_id
    where execution_id=e.execution_id returning * into e;
  -- The token is returned only by this transition, never by a repeated start or claim.
  return jsonb_build_object('status','start','executionId',e.execution_id,'startToken',e.start_token,
    'manifestId',m.manifest_id,'storagePath',m.storage_path,'manifestPath',m.manifest_path,
    'createdAt',m.created_at,'expiresAt',m.expires_at);
end $$;

create or replace function public.record_agent_provider_response(p_execution uuid,p_start_token uuid,p_evidence jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.agent_provider_executions; i integer; o integer; amount bigint;
  body_hash text; descriptor_hash text; body_size bigint; descriptor_size bigint; pricing text;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only service may record provider responses' using errcode='42501';
  end if;
  if p_evidence is null or jsonb_typeof(p_evidence)<>'object'
    or p_evidence-array['responseSha256','responseBytes','descriptorSha256','descriptorBytes','inputTokens','outputTokens','charged','pricingVersion']<>'{}'::jsonb then
    raise exception 'Invalid response evidence' using errcode='22023';
  end if;
  body_hash:=p_evidence->>'responseSha256'; descriptor_hash:=p_evidence->>'descriptorSha256';
  body_size:=(p_evidence->>'responseBytes')::bigint; descriptor_size:=(p_evidence->>'descriptorBytes')::bigint;
  i:=(p_evidence->>'inputTokens')::integer; o:=(p_evidence->>'outputTokens')::integer;
  amount:=(p_evidence->>'charged')::bigint; pricing:=p_evidence->>'pricingVersion';
  if coalesce(body_hash,'') !~ '^[0-9a-f]{64}$' or coalesce(descriptor_hash,'') !~ '^[0-9a-f]{64}$'
    or coalesce(body_size,0) not between 1 and 1500000 or coalesce(descriptor_size,0) not between 1 and 1500000
    or coalesce(length(pricing),0) not between 1 and 100
    or not ((i is null and o is null and amount is null)
      or (i is not null and o is not null and amount is not null and i>=0 and o>=0
        and (i>0 or o>0) and amount between 1 and 1000000000000)) then
    raise exception 'Invalid immutable response evidence' using errcode='22023';
  end if;
  select * into e from public.agent_provider_executions where execution_id=p_execution;
  if not found then raise exception 'Execution unavailable' using errcode='40901'; end if;
  perform 1 from public.agent_runs where run_id=e.run_id for update;
  select * into e from public.agent_provider_executions where execution_id=p_execution for update;
  if e.state='claimed' or p_start_token is null or e.start_token is distinct from p_start_token then
    raise exception 'Original execution start token required' using errcode='42501';
  end if;
  if e.response_recorded_at is not null then
    if row(e.response_sha256,e.response_bytes,e.descriptor_sha256,e.descriptor_bytes,e.input_tokens,e.output_tokens,e.charged,e.pricing_version)
      is distinct from row(body_hash,body_size,descriptor_hash,descriptor_size,i,o,amount,pricing) then
      raise exception 'Original response evidence is immutable' using errcode='23505';
    end if;
  else
    update public.agent_provider_executions set response_sha256=body_hash,response_bytes=body_size,
      descriptor_sha256=descriptor_hash,descriptor_bytes=descriptor_size,input_tokens=i,output_tokens=o,
      charged=amount,pricing_version=pricing,response_recorded_at=now() where execution_id=e.execution_id;
  end if;
  return jsonb_build_object('status','response_recorded','executionId',e.execution_id);
end $$;

create or replace function public.commit_agent_provider_response(p_execution uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.agent_provider_executions; m public.agent_payload_manifests;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only service may publish provider responses' using errcode='42501';
  end if;
  select * into e from public.agent_provider_executions where execution_id=p_execution;
  if not found then raise exception 'Execution unavailable' using errcode='40901'; end if;
  perform public.assert_agent_execution_scope(e.user_id,e.project_id,e.run_id,e.context_revision);
  select * into e from public.agent_provider_executions where execution_id=p_execution for update;
  select * into m from public.agent_payload_manifests where manifest_id=e.manifest_id for update;
  if not found or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now()
    or e.response_recorded_at is null or e.state='claimed' then
    raise exception 'Response custody unavailable' using errcode='40901';
  end if;
  if (select count(*) from public.agent_payload_upload_intents u where u.manifest_id=m.manifest_id and u.state='uploaded'
    and ((u.object_kind='body' and u.body_sha256=e.response_sha256 and u.body_bytes=e.response_bytes)
      or (u.object_kind='manifest' and u.body_sha256=e.descriptor_sha256 and u.body_bytes=e.descriptor_bytes)))<>2
    or (select count(*) from storage.objects o where o.bucket_id=m.storage_bucket and o.name in(m.storage_path,m.manifest_path))<>2 then
    raise exception 'Original response uploads are incomplete' using errcode='40901';
  end if;
  if e.state='started' then
    update public.agent_provider_executions set state='response_ready',response_committed_at=now() where execution_id=e.execution_id;
  end if;
  return jsonb_build_object('status','response_ready','executionId',e.execution_id);
end $$;

create or replace function public.settle_agent_provider_execution(p_execution uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.agent_provider_executions; m public.agent_payload_manifests; outcome jsonb;
begin
  if public.katedra_request_role()<>'service_role' then
    raise exception 'Only service may settle provider executions' using errcode='42501';
  end if;
  select * into e from public.agent_provider_executions where execution_id=p_execution;
  if not found then raise exception 'Execution unavailable' using errcode='40901'; end if;
  perform public.assert_agent_execution_scope(e.user_id,e.project_id,e.run_id,e.context_revision);
  select * into e from public.agent_provider_executions where execution_id=p_execution for update;
  select * into m from public.agent_payload_manifests where manifest_id=e.manifest_id for update;
  if not found or m.deleted_at is not null or m.content_deleted_at is not null or m.expires_at<=now()
    or e.state not in ('response_ready','settled') then
    raise exception 'Original response must be available before settlement' using errcode='40901';
  end if;
  if e.input_tokens is null or e.output_tokens is null or e.charged is null then
    return jsonb_build_object('status','pending_reconciliation','reason','usage_evidence_required');
  end if;
  -- record_katedra_billing_usage validates existing identity/usage/amount, including
  -- already-settled rows. No current pricing or replay input can change the debit.
  outcome:=public.record_katedra_billing_usage(e.user_id,e.project_id,e.request_id,e.charged,e.model,e.input_tokens,e.output_tokens);
  if outcome->>'status'<>'already_settled' then outcome:=public.reconcile_katedra_billing(e.request_id); end if;
  if outcome->>'status' in ('settled','already_settled') then
    update public.agent_provider_executions set state='settled' where execution_id=e.execution_id;
  end if;
  return outcome||jsonb_build_object('charged',e.charged,'inputTokens',e.input_tokens,'outputTokens',e.output_tokens,'pricingVersion',e.pricing_version);
end $$;

do $$
declare
  f text;
begin
  -- Okidaci i pomocne funkcije: API uloge ih ne zovu.
  foreach f in array array[
    'assert_agent_context_edit(uuid, uuid, uuid)',
    'assert_agent_execution_scope(uuid, uuid, uuid, uuid)'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  -- Samo posluzitelj.
  foreach f in array array[
    'reserve_agent_result_payload(uuid, uuid, uuid, uuid, integer)',
    'claim_agent_provider_execution(jsonb, uuid)',
    'start_agent_provider_execution(uuid, uuid, text, timestamptz)',
    'record_agent_provider_response(uuid, uuid, jsonb)',
    'commit_agent_provider_response(uuid)',
    'settle_agent_provider_execution(uuid)'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- Katedra ih zove sa sesijom korisnika; vlasnistvo provjerava tijelo funkcije.
  foreach f in array array[
    'record_agent_run_snapshot_consent(uuid, uuid, uuid, text, timestamptz)',
    'reserve_agent_run_context(uuid, uuid, uuid)',
    'commit_agent_run_context(uuid, uuid, uuid, uuid, text[])',
    'approve_agent_run_context_plan(uuid, uuid, uuid, uuid, text, boolean)',
    'replace_agent_payloads_for_run(uuid, uuid, uuid, text[])'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function public.assert_agent_execution_scope(uuid, uuid, uuid, uuid) from service_role;

notify pgrst, 'reload schema';
