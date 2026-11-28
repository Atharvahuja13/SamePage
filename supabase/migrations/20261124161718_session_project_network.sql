-- SamePage people, selected kickoff invitations, and the persistent project
-- created from a completed Tina call.

alter table public.sessions
  add column kickoff_status text not null default 'setup'
  check (kickoff_status in ('setup', 'calling', 'completed'));

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 48),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
grant select on public.profiles to authenticated;
create policy "people read their own profile" on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function private.sync_profile_from_auth_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles(user_id, display_name)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Teammate'), 48)
  )
  on conflict (user_id) do update
    set display_name = excluded.display_name, updated_at = now();
  return new;
end;
$$;
revoke all on function private.sync_profile_from_auth_user() from public, anon, authenticated;
create trigger samepage_profile_sync
  after insert or update on auth.users
  for each row execute function private.sync_profile_from_auth_user();

insert into public.profiles(user_id, display_name)
select
  u.id,
  left(coalesce(nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Teammate'), 48)
from auth.users u
on conflict (user_id) do nothing;

create table public.friendships (
  user_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  friend_name text not null check (char_length(friend_name) between 1 and 48),
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
create index friendships_friend_idx on public.friendships(friend_id, user_id);
alter table public.friendships enable row level security;
grant select on public.friendships to authenticated;
create policy "people read their own friendships" on public.friendships
  for select to authenticated using (user_id = (select auth.uid()));

create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  requester_name text not null check (char_length(requester_name) between 1 and 48),
  recipient_name text not null check (char_length(recipient_name) between 1 and 48),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (requester_id, recipient_id),
  check (requester_id <> recipient_id)
);
create index friend_requests_recipient_idx on public.friend_requests(recipient_id, status, created_at desc);
alter table public.friend_requests enable row level security;
grant select on public.friend_requests to authenticated;
create policy "people read their own friend requests" on public.friend_requests
  for select to authenticated using (requester_id = (select auth.uid()) or recipient_id = (select auth.uid()));

create table public.friend_invites (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz
);
alter table public.friend_invites enable row level security;
grant select on public.friend_invites to authenticated;
create policy "people read invites they created" on public.friend_invites
  for select to authenticated using (inviter_id = (select auth.uid()));

create or replace function public.send_friend_request(p_email text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_target uuid;
  v_sender_name text;
  v_target_name text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_email is null or char_length(trim(p_email)) not between 5 and 320 or position('@' in p_email) < 2 then
    raise exception 'Enter a valid email address';
  end if;

  select u.id into v_target from auth.users u where lower(u.email) = lower(trim(p_email)) limit 1;
  if v_target is null or v_target = v_user then return; end if;
  if exists (select 1 from public.friendships f where f.user_id = v_user and f.friend_id = v_target) then return; end if;

  select p.display_name into v_sender_name from public.profiles p where p.user_id = v_user;
  select p.display_name into v_target_name from public.profiles p where p.user_id = v_target;
  insert into public.friend_requests(requester_id, recipient_id, requester_name, recipient_name)
  values (v_user, v_target, coalesce(v_sender_name, 'Teammate'), coalesce(v_target_name, 'Teammate'))
  on conflict (requester_id, recipient_id) do update
    set status = 'pending', created_at = now(), responded_at = null
    where public.friend_requests.status = 'declined';
end;
$$;

create or replace function public.respond_friend_request(p_request_id uuid, p_accept boolean)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_request public.friend_requests%rowtype;
  v_user_name text;
  v_friend_name text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select * into v_request from public.friend_requests r
    where r.id = p_request_id and r.recipient_id = v_user and r.status = 'pending'
    for update;
  if not found then raise exception 'That friend request is no longer waiting'; end if;

  if p_accept then
    select p.display_name into v_user_name from public.profiles p where p.user_id = v_user;
    select p.display_name into v_friend_name from public.profiles p where p.user_id = v_request.requester_id;
    insert into public.friendships(user_id, friend_id, friend_name)
    values (v_user, v_request.requester_id, coalesce(v_friend_name, v_request.requester_name)),
           (v_request.requester_id, v_user, coalesce(v_user_name, v_request.recipient_name))
    on conflict (user_id, friend_id) do update set friend_name = excluded.friend_name;
    update public.friend_requests set status = 'accepted', responded_at = now() where id = v_request.id;
    return 'accepted';
  end if;

  update public.friend_requests set status = 'declined', responded_at = now() where id = v_request.id;
  return 'declined';
end;
$$;

create or replace function public.create_friend_invite()
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  insert into public.friend_invites(inviter_id, token_hash)
  values (v_user, encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'));
  return v_token;
end;
$$;

create or replace function public.accept_friend_invite(p_token text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_invite public.friend_invites%rowtype;
  v_user_name text;
  v_friend_name text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_token is null or char_length(p_token) <> 96 then raise exception 'This friend link is invalid or expired'; end if;
  select * into v_invite from public.friend_invites i
    where i.token_hash = encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    for update;
  if not found or v_invite.expires_at < now() then raise exception 'This friend link is invalid or expired'; end if;
  if v_invite.inviter_id = v_user then raise exception 'Open this link from another SamePage account'; end if;
  if v_invite.accepted_by is not null and v_invite.accepted_by <> v_user then raise exception 'This friend link has already been used'; end if;

  select p.display_name into v_user_name from public.profiles p where p.user_id = v_user;
  select p.display_name into v_friend_name from public.profiles p where p.user_id = v_invite.inviter_id;
  insert into public.friendships(user_id, friend_id, friend_name)
  values (v_user, v_invite.inviter_id, coalesce(v_friend_name, 'Teammate')),
         (v_invite.inviter_id, v_user, coalesce(v_user_name, 'Teammate'))
  on conflict (user_id, friend_id) do update set friend_name = excluded.friend_name;
  update public.friend_invites set accepted_by = v_user, accepted_at = coalesce(accepted_at, now()) where id = v_invite.id;
  return coalesce(v_friend_name, 'Teammate');
end;
$$;

revoke all on function public.send_friend_request(text) from public, anon;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke all on function public.create_friend_invite() from public, anon;
revoke all on function public.accept_friend_invite(text) from public, anon;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.create_friend_invite() to authenticated;
grant execute on function public.accept_friend_invite(text) to authenticated;

create table public.session_invites (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete cascade,
  invited_user_id uuid not null references auth.users(id) on delete cascade,
  inviter_name text not null check (char_length(inviter_name) between 1 and 48),
  invited_name text not null check (char_length(invited_name) between 1 and 48),
  session_title text not null check (char_length(session_title) between 2 and 100),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (session_id, invited_user_id),
  check (invited_by <> invited_user_id)
);
create index session_invites_user_status_idx on public.session_invites(invited_user_id, status, created_at desc);
alter table public.session_invites enable row level security;
grant select on public.session_invites to authenticated;
create policy "people read invitations addressed to them or owned by them" on public.session_invites
  for select to authenticated
  using (invited_user_id = (select auth.uid()) or private.is_session_owner(session_id));
create policy "session owners invite their accepted friends" on public.session_invites
  for insert to authenticated
  with check (
    invited_by = (select auth.uid())
    and private.is_session_owner(session_id)
    and exists (select 1 from public.friendships f where f.user_id = (select auth.uid()) and f.friend_id = invited_user_id)
  );

create policy "invited people can join as members" on public.session_members
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and role = 'member'
    and exists (
      select 1 from public.session_invites i
      where i.session_id = session_members.session_id
        and i.invited_user_id = (select auth.uid())
        and i.status = 'pending'
    )
  );

create or replace function public.create_session_with_invites(
  p_title text,
  p_project_brief text,
  p_display_name text,
  p_invited_user_ids uuid[] default '{}'
)
returns table(session_id uuid, invite_token text)
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_id uuid := gen_random_uuid();
  v_inviter_name text := trim(p_display_name);
  v_invite_count integer := coalesce(cardinality(p_invited_user_ids), 0);
  v_valid_count integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if char_length(trim(p_title)) < 2 or char_length(p_title) > 100 then raise exception 'Title must be 2–100 characters'; end if;
  if char_length(p_project_brief) > 4000 then raise exception 'Project brief is too long'; end if;
  if char_length(v_inviter_name) < 1 or char_length(v_inviter_name) > 48 then raise exception 'Display name must be 1–48 characters'; end if;
  if v_invite_count > 5 then raise exception 'A kickoff can invite up to five teammates'; end if;
  if v_invite_count <> (select count(distinct x.friend_id) from unnest(coalesce(p_invited_user_ids, '{}'::uuid[])) as x(friend_id)) then
    raise exception 'Choose each teammate once';
  end if;
  select count(*) into v_valid_count
  from unnest(coalesce(p_invited_user_ids, '{}'::uuid[])) as x(friend_id)
  join public.friendships f on f.user_id = v_user and f.friend_id = x.friend_id;
  if v_valid_count <> v_invite_count then raise exception 'Choose only teammates who have accepted your friend request'; end if;

  insert into public.sessions(id, owner_id, title, project_brief, invite_token_hash)
  values (v_id, v_user, trim(p_title), trim(coalesce(p_project_brief, '')),
    encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'));
  insert into public.session_members(session_id, user_id, display_name, role)
  values (v_id, v_user, v_inviter_name, 'owner');
  insert into public.session_invites(session_id, invited_by, invited_user_id, inviter_name, invited_name, session_title)
  select v_id, v_user, f.friend_id, v_inviter_name, f.friend_name, trim(p_title)
  from public.friendships f
  where f.user_id = v_user and f.friend_id = any(coalesce(p_invited_user_ids, '{}'::uuid[]));

  return query select v_id, v_token;
end;
$$;
revoke all on function public.create_session_with_invites(text, text, text, uuid[]) from public, anon;
grant execute on function public.create_session_with_invites(text, text, text, uuid[]) to authenticated;

create or replace function public.accept_session_invite(p_invite_id uuid, p_display_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_invite public.session_invites%rowtype;
  v_count integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if char_length(trim(p_display_name)) < 1 or char_length(p_display_name) > 48 then raise exception 'Display name must be 1–48 characters'; end if;
  select * into v_invite from public.session_invites i
    where i.id = p_invite_id and i.invited_user_id = v_user
    for update;
  if not found then raise exception 'That invitation could not be found'; end if;
  if v_invite.status = 'accepted' and exists (
    select 1 from public.session_members sm where sm.session_id = v_invite.session_id and sm.user_id = v_user
  ) then return v_invite.session_id; end if;
  if v_invite.status <> 'pending' then raise exception 'That invitation is no longer available'; end if;
  select count(*) into v_count from public.session_members sm where sm.session_id = v_invite.session_id;
  if v_count >= 6 then raise exception 'This session already has six participants'; end if;

  insert into public.session_members(session_id, user_id, display_name, role)
  values (v_invite.session_id, v_user, trim(p_display_name), 'member')
  on conflict (session_id, user_id) do nothing;
  update public.session_invites set status = 'accepted', responded_at = now() where id = v_invite.id;
  return v_invite.session_id;
end;
$$;
revoke all on function public.accept_session_invite(uuid, text) from public, anon;
grant execute on function public.accept_session_invite(uuid, text) to authenticated;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  source_session_id uuid not null unique references public.sessions(id) on delete cascade,
  source_call_id uuid not null references public.call_sessions(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(title) between 2 and 100),
  objective text not null default '' check (char_length(objective) <= 4000),
  call_summary text not null default '' check (char_length(call_summary) <= 2400),
  open_questions jsonb not null default '[]'::jsonb check (jsonb_typeof(open_questions) = 'array'),
  status text not null default 'active' check (status in ('active', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_status_recent_idx on public.projects(status, updated_at desc);

create table public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  source_call_task_id uuid not null unique references public.call_tasks(id) on delete cascade,
  owner_user_id uuid references auth.users(id) on delete set null,
  owner_name text not null check (char_length(owner_name) between 1 and 80),
  task text not null check (char_length(task) between 4 and 700),
  due_text text check (due_text is null or char_length(due_text) <= 200),
  evidence text not null default '' check (char_length(evidence) <= 600),
  certainty text not null default 'unclear' check (certainty in ('explicit', 'inferred', 'unclear')),
  review_state text not null default 'unconfirmed' check (review_state in ('unconfirmed', 'confirmed', 'corrected')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'blocked', 'done')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index project_tasks_project_status_idx on public.project_tasks(project_id, status, created_at);
create index project_tasks_owner_status_idx on public.project_tasks(owner_user_id, status);

create table public.project_updates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 48),
  original_text text not null check (char_length(original_text) between 1 and 1600),
  tina_rewrite text not null check (char_length(tina_rewrite) between 1 and 1600),
  progress_state text not null check (progress_state in ('on_track', 'at_risk', 'blocked', 'complete', 'unclear')),
  risk_note text not null default '' check (char_length(risk_note) <= 500),
  created_at timestamptz not null default now()
);
create index project_updates_project_recent_idx on public.project_updates(project_id, created_at desc);

create table public.project_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_name text not null check (char_length(author_name) between 1 and 48),
  role text not null check (role in ('user', 'tina')),
  content text not null check (char_length(content) between 1 and 1600),
  created_at timestamptz not null default now(),
  check ((role = 'user' and author_id is not null) or (role = 'tina' and author_id is null))
);
create index project_messages_project_recent_idx on public.project_messages(project_id, created_at desc);

alter table public.projects enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_updates enable row level security;
alter table public.project_messages enable row level security;
grant select on public.projects, public.project_tasks, public.project_updates, public.project_messages to authenticated;
grant all on public.projects, public.project_tasks, public.project_updates, public.project_messages to service_role;

create policy "session members read their projects" on public.projects
  for select to authenticated using (private.is_session_member(source_session_id));
create policy "session members read project tasks" on public.project_tasks
  for select to authenticated using (exists (
    select 1 from public.projects p
    where p.id = project_tasks.project_id and private.is_session_member(p.source_session_id)
  ));
create policy "session members read project updates" on public.project_updates
  for select to authenticated using (exists (
    select 1 from public.projects p
    where p.id = project_updates.project_id and private.is_session_member(p.source_session_id)
  ));
create policy "session members read project messages" on public.project_messages
  for select to authenticated using (exists (
    select 1 from public.projects p
    where p.id = project_messages.project_id and private.is_session_member(p.source_session_id)
  ));

create or replace function public.ensure_project_from_call(p_call_id uuid, p_session_id uuid)
returns uuid
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_call public.call_sessions%rowtype;
  v_session public.sessions%rowtype;
begin
  select * into v_call from public.call_sessions c
    where c.id = p_call_id and c.session_id = p_session_id and c.status = 'ended';
  if not found then raise exception 'The kickoff call must be ended before the project is created'; end if;
  select * into v_session from public.sessions s where s.id = p_session_id;
  if not found then raise exception 'The kickoff session could not be found'; end if;

  insert into public.projects(source_session_id, source_call_id, created_by, title, objective)
  values (p_session_id, p_call_id, v_call.created_by, v_session.title, v_session.project_brief)
  on conflict (source_session_id) do update set
    source_call_id = excluded.source_call_id,
    title = excluded.title,
    objective = excluded.objective,
    status = 'active',
    updated_at = now()
  returning id into v_project_id;
  return v_project_id;
end;
$$;
revoke all on function public.ensure_project_from_call(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ensure_project_from_call(uuid, uuid) to service_role;

create or replace function public.save_call_task_draft(
  p_call_id uuid,
  p_session_id uuid,
  p_summary text,
  p_open_questions jsonb,
  p_model text,
  p_tasks jsonb
)
returns uuid
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_draft_id uuid;
  v_project_id uuid;
  v_created_by uuid;
  v_title text;
  v_objective text;
begin
  if char_length(p_summary) not between 1 and 2400
    or char_length(p_model) not between 1 and 200
    or jsonb_typeof(p_open_questions) <> 'array'
    or jsonb_typeof(p_tasks) <> 'array'
    or jsonb_array_length(p_tasks) > 16 then
    raise exception 'Invalid call notes';
  end if;
  if not exists (
    select 1 from public.call_sessions c
    where c.id = p_call_id and c.session_id = p_session_id and c.status = 'ended'
    for update
  ) then raise exception 'Call is not ready for task notes'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_tasks) as task_row(owner_user_id uuid)
    where task_row.owner_user_id is not null
      and not exists (select 1 from public.session_members m where m.session_id = p_session_id and m.user_id = task_row.owner_user_id)
  ) then raise exception 'Call task owner is not a session member'; end if;

  select c.created_by, s.title, s.project_brief into v_created_by, v_title, v_objective
  from public.call_sessions c join public.sessions s on s.id = c.session_id
  where c.id = p_call_id and c.session_id = p_session_id;

  insert into public.call_task_drafts(call_id, session_id, summary, open_questions, model)
  values (p_call_id, p_session_id, p_summary, p_open_questions, p_model)
  on conflict (call_id) do update set
    summary = excluded.summary,
    open_questions = excluded.open_questions,
    model = excluded.model,
    generated_at = now()
  returning id into v_draft_id;

  delete from public.call_tasks where call_id = p_call_id;
  insert into public.call_tasks(call_id, session_id, owner_user_id, owner_name, task, due_text, evidence, certainty)
  select p_call_id, p_session_id, task_row.owner_user_id, task_row.owner_name, task_row.task,
    task_row.due_text, task_row.evidence, task_row.certainty
  from jsonb_to_recordset(p_tasks) as task_row(
    owner_user_id uuid, owner_name text, task text, due_text text, evidence text, certainty text
  );

  insert into public.projects(source_session_id, source_call_id, created_by, title, objective, call_summary, open_questions)
  values (p_session_id, p_call_id, v_created_by, v_title, coalesce(v_objective, ''), p_summary, p_open_questions)
  on conflict (source_session_id) do update set
    source_call_id = excluded.source_call_id,
    call_summary = excluded.call_summary,
    open_questions = excluded.open_questions,
    status = 'active',
    updated_at = now()
  returning id into v_project_id;

  insert into public.project_tasks(project_id, source_call_task_id, owner_user_id, owner_name, task, due_text, evidence, certainty, review_state)
  select v_project_id, c.id, c.owner_user_id, c.owner_name, c.task, c.due_text, c.evidence, c.certainty, c.review_state
  from public.call_tasks c where c.call_id = p_call_id
  on conflict (source_call_task_id) do update set
    project_id = excluded.project_id,
    owner_user_id = excluded.owner_user_id,
    owner_name = excluded.owner_name,
    task = excluded.task,
    due_text = excluded.due_text,
    evidence = excluded.evidence,
    certainty = excluded.certainty,
    review_state = excluded.review_state,
    updated_at = now();

  return v_draft_id;
end;
$$;
revoke all on function public.save_call_task_draft(uuid, uuid, text, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_call_task_draft(uuid, uuid, text, jsonb, text, jsonb) to service_role;
