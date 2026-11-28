-- Clarification and approval responses are append-only events. The UI derives
-- the current state from the most recent event for each finding/person.

alter table public.conflict_resolutions
  drop constraint if exists conflict_resolutions_analysis_run_id_finding_key_key;
alter table public.conflict_resolutions
  add column event_order bigint generated always as identity;
create index conflict_resolutions_latest_idx
  on public.conflict_resolutions (analysis_run_id, finding_key, event_order desc);
drop policy if exists "owner revises resolutions" on public.conflict_resolutions;
revoke update on public.conflict_resolutions from authenticated;

alter table public.agreement_approvals
  drop constraint if exists agreement_approvals_agreement_version_id_user_id_key;
alter table public.agreement_approvals
  add column event_order bigint generated always as identity;
create index agreement_approvals_latest_idx
  on public.agreement_approvals (agreement_version_id, user_id, event_order desc);
drop policy if exists "members update their own approval" on public.agreement_approvals;
revoke update on public.agreement_approvals from authenticated;

