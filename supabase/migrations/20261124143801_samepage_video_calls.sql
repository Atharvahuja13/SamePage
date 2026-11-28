-- Private LiveKit calls with AI-generated, human-reviewed action drafts.
-- Raw call audio and transcripts are not stored by SamePage.

create table public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  room_name text not null unique check (char_length(room_name) between 3 and 120),
  status text not null default 'active' check (status in ('active', 'ended', 'failed')),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (id, session_id),
  check ((status = 'active' and ended_at is null) or (status <> 'active' and ended_at is not null))
);

create unique index call_sessions_one_active_per_session_idx
  on public.call_sessions (session_id) where status = 'active';
create index call_sessions_session_recent_idx
  on public.call_sessions (session_id, created_at desc);

create table public.call_task_drafts (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null,
  session_id uuid not null,
  summary text not null check (char_length(summary) between 1 and 2400),
  open_questions jsonb not null default '[]'::jsonb check (jsonb_typeof(open_questions) = 'array'),
  model text not null check (char_length(model) between 1 and 200),
  generated_at timestamptz not null default now(),
  unique (call_id),
  foreign key (call_id, session_id)
    references public.call_sessions(id, session_id) on delete cascade
);

create table public.call_tasks (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null,
  session_id uuid not null,
  owner_user_id uuid references auth.users(id) on delete set null,
  owner_name text not null check (char_length(owner_name) between 1 and 80),
  task text not null check (char_length(task) between 4 and 700),
  due_text text check (due_text is null or char_length(due_text) <= 200),
  evidence text not null default '' check (char_length(evidence) <= 600),
  certainty text not null default 'unclear' check (certainty in ('explicit', 'inferred', 'unclear')),
  review_state text not null default 'unconfirmed' check (review_state in ('unconfirmed', 'confirmed', 'corrected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (call_id, session_id)
    references public.call_sessions(id, session_id) on delete cascade
);

create index call_tasks_call_idx on public.call_tasks (call_id, created_at);
create index call_tasks_owner_idx on public.call_tasks (owner_user_id, review_state);

alter table public.call_sessions enable row level security;
alter table public.call_task_drafts enable row level security;
alter table public.call_tasks enable row level security;

grant select on public.call_sessions, public.call_task_drafts, public.call_tasks to authenticated;
grant all on public.call_sessions, public.call_task_drafts, public.call_tasks to service_role;

create policy "Session members can view their calls"
  on public.call_sessions for select to authenticated
  using (exists (
    select 1 from public.session_members m
    where m.session_id = call_sessions.session_id
      and m.user_id = (select auth.uid())
  ));

create policy "Session members can view call task drafts"
  on public.call_task_drafts for select to authenticated
  using (exists (
    select 1 from public.session_members m
    where m.session_id = call_task_drafts.session_id
      and m.user_id = (select auth.uid())
  ));

create policy "Session members can view call tasks"
  on public.call_tasks for select to authenticated
  using (exists (
    select 1 from public.session_members m
    where m.session_id = call_tasks.session_id
      and m.user_id = (select auth.uid())
  ));

create or replace function public.save_call_task_draft(
  p_call_id uuid,
  p_session_id uuid,
  p_summary text,
  p_open_questions jsonb,
  p_model text,
  p_tasks jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_draft_id uuid;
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
  ) then
    raise exception 'Call is not ready for task notes';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_tasks) as task_row(owner_user_id uuid)
    where task_row.owner_user_id is not null
      and not exists (
        select 1 from public.session_members m
        where m.session_id = p_session_id and m.user_id = task_row.owner_user_id
      )
  ) then
    raise exception 'Call task owner is not a session member';
  end if;

  insert into public.call_task_drafts(call_id, session_id, summary, open_questions, model)
  values (p_call_id, p_session_id, p_summary, p_open_questions, p_model)
  on conflict (call_id) do update set
    summary = excluded.summary,
    open_questions = excluded.open_questions,
    model = excluded.model,
    generated_at = now()
  returning id into v_draft_id;

  delete from public.call_tasks where call_id = p_call_id;
  insert into public.call_tasks(
    call_id, session_id, owner_user_id, owner_name, task, due_text, evidence, certainty
  )
  select
    p_call_id,
    p_session_id,
    task_row.owner_user_id,
    task_row.owner_name,
    task_row.task,
    task_row.due_text,
    task_row.evidence,
    task_row.certainty
  from jsonb_to_recordset(p_tasks) as task_row(
    owner_user_id uuid,
    owner_name text,
    task text,
    due_text text,
    evidence text,
    certainty text
  );

  return v_draft_id;
end;
$$;

revoke all on function public.save_call_task_draft(uuid, uuid, text, jsonb, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_call_task_draft(uuid, uuid, text, jsonb, text, jsonb)
  to service_role;
