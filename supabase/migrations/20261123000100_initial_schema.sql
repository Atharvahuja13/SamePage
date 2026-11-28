-- SamePage MLP: auth-backed team sessions with private independent plans.
-- All public tables enable RLS. Invite secrets are stored only as SHA-256 digests.

create extension if not exists pgcrypto with schema extensions;

create type public.session_phase as enum ('collecting', 'analyzing', 'resolving', 'approving');
create type public.resolution_state as enum ('resolved', 'dismissed');

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 100),
  project_brief text not null default '' check (char_length(project_brief) <= 4000),
  invite_token_hash text not null unique,
  phase public.session_phase not null default 'collecting',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.session_members (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 48),
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  unique (session_id, user_id)
);

create table public.intentions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  deliverable text not null check (char_length(deliverable) between 1 and 2000),
  approach text not null default '' check (char_length(approach) <= 3000),
  dependencies text not null default '' check (char_length(dependencies) <= 1500),
  assumptions text not null default '' check (char_length(assumptions) <= 1500),
  exclusions text not null default '' check (char_length(exclusions) <= 1500),
  acceptance_criteria text not null default '' check (char_length(acceptance_criteria) <= 1500),
  deadline text not null default '' check (char_length(deadline) <= 200),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, user_id)
);

create table public.analysis_runs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  model text not null,
  prompt_version text not null,
  result jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.conflict_resolutions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  analysis_run_id uuid not null references public.analysis_runs(id) on delete cascade,
  finding_key text not null,
  answer text not null check (char_length(answer) between 1 and 3000),
  state public.resolution_state not null,
  resolved_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (analysis_run_id, finding_key)
);

create table public.agreement_versions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  version integer not null check (version > 0),
  body jsonb not null,
  model text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (session_id, version)
);

create table public.agreement_approvals (
  id uuid primary key default gen_random_uuid(),
  agreement_version_id uuid not null references public.agreement_versions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  approved boolean not null,
  note text not null default '' check (char_length(note) <= 1000),
  responded_at timestamptz not null default now(),
  unique (agreement_version_id, user_id)
);

create index sessions_owner_created_idx on public.sessions (owner_id, created_at desc);
create index session_members_user_idx on public.session_members (user_id, session_id);
create index intentions_session_idx on public.intentions (session_id, submitted_at);
create index analysis_runs_session_idx on public.analysis_runs (session_id, created_at desc);
create index agreement_versions_session_idx on public.agreement_versions (session_id, version desc);

-- Avoid recursive RLS policies by checking membership through narrowly scoped
-- SECURITY DEFINER predicates. The functions expose only booleans and are not
-- callable by anon users.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_session_member(p_session_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.session_members sm
    where sm.session_id = p_session_id and sm.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_session_owner(p_session_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.sessions s
    where s.id = p_session_id and s.owner_id = (select auth.uid())
  );
$$;

revoke all on function private.is_session_member(uuid) from public, anon;
revoke all on function private.is_session_owner(uuid) from public, anon;
grant execute on function private.is_session_member(uuid) to authenticated;
grant execute on function private.is_session_owner(uuid) to authenticated;

alter table public.sessions enable row level security;
alter table public.session_members enable row level security;
alter table public.intentions enable row level security;
alter table public.analysis_runs enable row level security;
alter table public.conflict_resolutions enable row level security;
alter table public.agreement_versions enable row level security;
alter table public.agreement_approvals enable row level security;

grant select on public.sessions, public.session_members, public.intentions,
  public.analysis_runs, public.conflict_resolutions, public.agreement_versions,
  public.agreement_approvals to authenticated;
grant insert, update on public.intentions to authenticated;
grant insert on public.sessions, public.session_members, public.analysis_runs,
  public.conflict_resolutions, public.agreement_versions to authenticated;
grant update on public.conflict_resolutions to authenticated;
grant insert, update on public.agreement_approvals to authenticated;

create policy "members read their sessions" on public.sessions
for select to authenticated
using (private.is_session_member(id));

create policy "owner may create sessions" on public.sessions
for insert to authenticated
with check (owner_id = (select auth.uid()));

create policy "members read membership names" on public.session_members
for select to authenticated
using (private.is_session_member(session_id));

create policy "owner creates initial membership" on public.session_members
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and role = 'owner'
  and private.is_session_owner(session_id)
);

create policy "participants read intentions after reveal, own plan before" on public.intentions
for select to authenticated
using (
  user_id = (select auth.uid())
  or (
    private.is_session_member(session_id)
    and exists (
      select 1 from public.sessions s
      where s.id = session_id and s.phase <> 'collecting'
    )
  )
);

create policy "participants submit their own plan while collecting" on public.intentions
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and private.is_session_member(session_id)
  and exists (select 1 from public.sessions s where s.id = session_id and s.phase = 'collecting')
);

create policy "participants update their own plan while collecting" on public.intentions
for update to authenticated
using (
  user_id = (select auth.uid())
  and private.is_session_member(session_id)
  and exists (select 1 from public.sessions s where s.id = session_id and s.phase = 'collecting')
)
with check (
  user_id = (select auth.uid())
  and private.is_session_member(session_id)
  and exists (select 1 from public.sessions s where s.id = session_id and s.phase = 'collecting')
);

create policy "members read analysis after reveal" on public.analysis_runs
for select to authenticated
using (private.is_session_member(session_id));

create policy "members read resolutions" on public.conflict_resolutions
for select to authenticated
using (private.is_session_member(session_id));

create policy "owner records resolutions" on public.conflict_resolutions
for insert to authenticated
with check (
  resolved_by = (select auth.uid())
  and private.is_session_owner(session_id)
  and exists (select 1 from public.sessions s where s.id = session_id and s.phase = 'resolving')
);

create policy "owner revises resolutions" on public.conflict_resolutions
for update to authenticated
using (private.is_session_owner(session_id))
with check (resolved_by = (select auth.uid()) and private.is_session_owner(session_id));

create policy "members read agreement versions" on public.agreement_versions
for select to authenticated
using (private.is_session_member(session_id));

create policy "owner creates agreement versions" on public.agreement_versions
for insert to authenticated
with check (created_by = (select auth.uid()) and private.is_session_owner(session_id));

create policy "members read approvals" on public.agreement_approvals
for select to authenticated
using (
  exists (
    select 1 from public.agreement_versions av
    where av.id = agreement_version_id and private.is_session_member(av.session_id)
  )
);

create policy "members record their own approval" on public.agreement_approvals
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.agreement_versions av
    join public.sessions s on s.id = av.session_id
    where av.id = agreement_version_id
      and private.is_session_member(av.session_id)
      and s.phase = 'approving'
  )
);

create policy "members update their own approval" on public.agreement_approvals
for update to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.agreement_versions av
    join public.sessions s on s.id = av.session_id
    where av.id = agreement_version_id
      and private.is_session_member(av.session_id)
      and s.phase = 'approving'
  )
);

-- The invite token is returned exactly once by the create RPC. Only its hash is
-- retained in the database. Joining requires a real authenticated account.
create or replace function public.create_session(p_title text, p_project_brief text, p_display_name text)
returns table(session_id uuid, invite_token text)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_id uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if char_length(trim(p_title)) < 2 or char_length(p_title) > 100 then raise exception 'Title must be 2–100 characters'; end if;
  if char_length(p_project_brief) > 4000 then raise exception 'Project brief is too long'; end if;
  if char_length(trim(p_display_name)) < 1 or char_length(p_display_name) > 48 then raise exception 'Display name must be 1–48 characters'; end if;
  insert into public.sessions(owner_id, title, project_brief, invite_token_hash)
  values (v_user, trim(p_title), trim(coalesce(p_project_brief, '')), encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'))
  returning id into v_id;
  insert into public.session_members(session_id, user_id, display_name, role)
  values (v_id, v_user, trim(p_display_name), 'owner');
  return query select v_id, v_token;
end;
$$;

create or replace function public.join_session_by_invite(p_invite_token text, p_display_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_session public.sessions%rowtype;
  v_count integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if char_length(trim(p_display_name)) < 1 or char_length(p_display_name) > 48 then raise exception 'Display name must be 1–48 characters'; end if;
  select * into v_session from public.sessions s
  where s.invite_token_hash = encode(extensions.digest(convert_to(p_invite_token, 'UTF8'), 'sha256'), 'hex')
  for update;
  if not found then raise exception 'This invitation link is invalid or expired'; end if;
  if v_session.phase <> 'collecting' then raise exception 'This session is no longer accepting participants'; end if;
  if exists (select 1 from public.session_members sm where sm.session_id = v_session.id and sm.user_id = v_user) then
    return v_session.id;
  end if;
  select count(*) into v_count from public.session_members sm where sm.session_id = v_session.id;
  if v_count >= 6 then raise exception 'This session already has six participants'; end if;
  insert into public.session_members(session_id, user_id, display_name, role)
  values (v_session.id, v_user, trim(p_display_name), 'member');
  return v_session.id;
end;
$$;

create or replace function public.rotate_session_invite(p_session_id uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not private.is_session_owner(p_session_id) then raise exception 'Only the session host can create an invitation'; end if;
  update public.sessions set invite_token_hash = encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex')
  where id = p_session_id and phase = 'collecting';
  if not found then raise exception 'This session is no longer accepting participants'; end if;
  return v_token;
end;
$$;

create or replace function public.submission_status(p_session_id uuid)
returns table(user_id uuid, display_name text, has_submitted boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.is_session_member(p_session_id) then raise exception 'Not a session member'; end if;
  return query
    select sm.user_id, sm.display_name, i.id is not null
    from public.session_members sm
    left join public.intentions i on i.session_id = sm.session_id and i.user_id = sm.user_id
    where sm.session_id = p_session_id order by sm.joined_at;
end;
$$;

create or replace function public.begin_branch_test(p_session_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_members integer; v_submissions integer;
begin
  if not private.is_session_owner(p_session_id) then raise exception 'Only the session host can run Branch Test'; end if;
  select count(*) into v_members from public.session_members sm where sm.session_id = p_session_id;
  select count(*) into v_submissions from public.intentions i where i.session_id = p_session_id;
  if v_members < 2 or v_members > 6 or v_submissions <> v_members then raise exception 'Every participant must submit before Branch Test'; end if;
  update public.sessions set phase = 'analyzing', updated_at = now()
  where id = p_session_id and phase = 'collecting';
  if not found then raise exception 'Branch Test is already running or this session has moved forward'; end if;
end;
$$;

create or replace function public.abort_branch_test(p_session_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_session_owner(p_session_id) then raise exception 'Only the session host can recover Branch Test'; end if;
  update public.sessions set phase = 'collecting', updated_at = now()
  where id = p_session_id and phase = 'analyzing';
end;
$$;

create or replace function public.complete_branch_test(p_session_id uuid, p_model text, p_prompt_version text, p_result jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_run uuid;
begin
  if not private.is_session_owner(p_session_id) then raise exception 'Only the session host can complete Branch Test'; end if;
  if (select phase from public.sessions where id = p_session_id for update) <> 'analyzing' then raise exception 'Branch Test is not in progress'; end if;
  if jsonb_typeof(p_result) <> 'object' or char_length(p_model) > 200 then raise exception 'Invalid analysis result'; end if;
  insert into public.analysis_runs(session_id, model, prompt_version, result, created_by)
  values (p_session_id, p_model, p_prompt_version, p_result, v_user)
  returning id into v_run;
  update public.sessions set phase = 'resolving', updated_at = now() where id = p_session_id;
  return v_run;
end;
$$;

create or replace function public.start_agreement_review(p_session_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_session_owner(p_session_id) then raise exception 'Only the session host can publish an agreement'; end if;
  if not exists (select 1 from public.agreement_versions av where av.session_id = p_session_id) then raise exception 'Create an agreement version first'; end if;
  update public.sessions set phase = 'approving', updated_at = now()
  where id = p_session_id and phase in ('resolving', 'approving');
  if not found then raise exception 'Session is not ready for agreement review'; end if;
end;
$$;

create or replace function public.reopen_resolution(p_session_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_session_owner(p_session_id) then raise exception 'Only the session host can reopen clarification'; end if;
  update public.sessions set phase = 'resolving', updated_at = now()
  where id = p_session_id and phase = 'approving';
  if not found then raise exception 'This session is not in agreement review'; end if;
end;
$$;

revoke all on function public.create_session(text, text, text) from public, anon;
revoke all on function public.join_session_by_invite(text, text) from public, anon;
revoke all on function public.rotate_session_invite(uuid) from public, anon;
revoke all on function public.submission_status(uuid) from public, anon;
revoke all on function public.begin_branch_test(uuid) from public, anon;
revoke all on function public.abort_branch_test(uuid) from public, anon;
revoke all on function public.complete_branch_test(uuid, text, text, jsonb) from public, anon;
revoke all on function public.start_agreement_review(uuid) from public, anon;
revoke all on function public.reopen_resolution(uuid) from public, anon;
grant execute on function public.create_session(text, text, text) to authenticated;
grant execute on function public.join_session_by_invite(text, text) to authenticated;
grant execute on function public.rotate_session_invite(uuid) to authenticated;
grant execute on function public.submission_status(uuid) to authenticated;
grant execute on function public.begin_branch_test(uuid) to authenticated;
grant execute on function public.abort_branch_test(uuid) to authenticated;
grant execute on function public.complete_branch_test(uuid, text, text, jsonb) to authenticated;
grant execute on function public.start_agreement_review(uuid) to authenticated;
grant execute on function public.reopen_resolution(uuid) to authenticated;
