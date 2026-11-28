-- Analysis and agreement versions are written only after server-side AI
-- validation. Keep the service-role key server-only in the Next.js runtime.

revoke insert on public.sessions, public.session_members, public.analysis_runs,
  public.agreement_versions from authenticated;

grant select, insert, update on public.sessions, public.analysis_runs,
  public.agreement_versions to service_role;

drop function if exists public.complete_branch_test(uuid, text, text, jsonb);

create or replace function public.complete_branch_test(
  p_session_id uuid,
  p_model text,
  p_prompt_version text,
  p_result jsonb,
  p_actor_id uuid
)
returns uuid
language plpgsql security invoker
set search_path = ''
as $$
declare v_run uuid; v_phase public.session_phase;
begin
  if not exists (
    select 1 from public.sessions s
    where s.id = p_session_id and s.owner_id = p_actor_id
  ) then raise exception 'Only the session host can complete Branch Test'; end if;
  select s.phase into v_phase from public.sessions s where s.id = p_session_id for update;
  if v_phase <> 'analyzing' then raise exception 'Branch Test is not in progress'; end if;
  if jsonb_typeof(p_result) <> 'object' or char_length(p_model) > 200 then raise exception 'Invalid analysis result'; end if;
  insert into public.analysis_runs(session_id, model, prompt_version, result, created_by)
  values (p_session_id, p_model, p_prompt_version, p_result, p_actor_id)
  returning id into v_run;
  update public.sessions set phase = 'resolving', updated_at = now() where id = p_session_id;
  return v_run;
end;
$$;

revoke all on function public.complete_branch_test(uuid, text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.complete_branch_test(uuid, text, text, jsonb, uuid) to service_role;

create index if not exists agreement_approvals_user_idx on public.agreement_approvals (user_id);
create index if not exists agreement_versions_created_by_idx on public.agreement_versions (created_by);
create index if not exists analysis_runs_created_by_idx on public.analysis_runs (created_by);
create index if not exists conflict_resolutions_session_idx on public.conflict_resolutions (session_id);
create index if not exists conflict_resolutions_resolved_by_idx on public.conflict_resolutions (resolved_by);
create index if not exists intentions_user_idx on public.intentions (user_id);

