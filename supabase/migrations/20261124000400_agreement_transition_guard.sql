-- An agreement review can start only for a newly saved version by the host,
-- after every actionable finding has a human resolution or dismissal.
create or replace function public.start_agreement_review(p_session_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_phase public.session_phase;
  v_updated_at timestamptz;
  v_latest_version_created_at timestamptz;
  v_latest_version_author uuid;
  v_analysis_id uuid;
  v_analysis_result jsonb;
begin
  if not private.is_session_owner(p_session_id) then raise exception 'Only the session host can publish an agreement'; end if;
  select s.phase, s.updated_at into v_phase, v_updated_at
  from public.sessions s where s.id = p_session_id for update;
  if not found or v_phase not in ('resolving', 'approving') then raise exception 'Session is not ready for agreement review'; end if;

  select av.created_at, av.created_by into v_latest_version_created_at, v_latest_version_author
  from public.agreement_versions av
  where av.session_id = p_session_id
  order by av.version desc limit 1;
  if v_latest_version_created_at is null
    or v_latest_version_created_at <= v_updated_at
    or v_latest_version_author <> (select auth.uid()) then
    raise exception 'Save a new agreement version before reopening review';
  end if;

  select ar.id, ar.result into v_analysis_id, v_analysis_result
  from public.analysis_runs ar
  where ar.session_id = p_session_id
  order by ar.created_at desc limit 1;
  if v_analysis_id is null then raise exception 'Run Branch Test before publishing an agreement'; end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(v_analysis_result->'findings', '[]'::jsonb)) as finding(item)
    where finding.item->>'classification' in ('confirmed_contradiction', 'potential_conflict')
      and not exists (
        select 1 from public.conflict_resolutions cr
        where cr.session_id = p_session_id
          and cr.analysis_run_id = v_analysis_id
          and cr.finding_key = finding.item->>'id'
      )
  ) then
    raise exception 'Resolve or dismiss every actionable finding before agreement review';
  end if;

  update public.sessions set phase = 'approving', updated_at = now()
  where id = p_session_id;
end;
$$;

revoke all on function public.start_agreement_review(uuid) from public, anon;
grant execute on function public.start_agreement_review(uuid) to authenticated;

