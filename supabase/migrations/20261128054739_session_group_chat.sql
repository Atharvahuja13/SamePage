-- Session group chat is distinct from post-kickoff project updates.
-- Messages belong to exactly one session and are visible to its current members.

create table public.session_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  author_id uuid references auth.users(id) on delete cascade,
  author_role text not null check (author_role in ('member', 'tina')),
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now(),
  reply_to_message_id uuid,
  unique (id, session_id),
  unique (reply_to_message_id),
  foreign key (reply_to_message_id, session_id)
    references public.session_messages(id, session_id) on delete cascade,
  check (
    (author_role = 'member' and author_id is not null and reply_to_message_id is null)
    or (author_role = 'tina' and author_id is null and reply_to_message_id is not null)
  )
);

create index session_messages_history_idx
  on public.session_messages(session_id, created_at desc, id desc);

alter table public.session_messages enable row level security;
grant select, insert on public.session_messages to authenticated;
grant all on public.session_messages to service_role;

create policy "session members read their group chat"
  on public.session_messages for select to authenticated
  using (private.is_session_member(session_id));

create policy "members write only their own group messages"
  on public.session_messages for insert to authenticated
  with check (
    author_role = 'member'
    and author_id = (select auth.uid())
    and reply_to_message_id is null
    and private.is_session_member(session_id)
  );

-- Keep only minimal request counters for a small server-side Tina limit.
-- The private schema is not exposed through the Data API.
create table private.session_chat_tina_limits (
  session_id uuid not null references public.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null check (request_count > 0),
  primary key (session_id, user_id)
);

grant usage on schema private to service_role;
grant select, insert, update, delete on private.session_chat_tina_limits to service_role;

create or replace function public.claim_session_chat_tina_request(
  p_session_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_window timestamptz := date_trunc('minute', statement_timestamp());
  v_count integer;
begin
  if p_session_id is null or p_user_id is null or not exists (
    select 1 from public.session_members sm
    where sm.session_id = p_session_id and sm.user_id = p_user_id
  ) then
    return false;
  end if;

  insert into private.session_chat_tina_limits(session_id, user_id, window_start, request_count)
  values (p_session_id, p_user_id, v_window, 1)
  on conflict (session_id, user_id) do update
    set window_start = excluded.window_start,
        request_count = case
          when private.session_chat_tina_limits.window_start = excluded.window_start
            then private.session_chat_tina_limits.request_count + 1
          else 1
        end
  returning request_count into v_count;

  return v_count <= 3;
end;
$$;

revoke all on function public.claim_session_chat_tina_request(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_session_chat_tina_request(uuid, uuid) to service_role;

-- Realtime is an optimization; the UI also resyncs history periodically.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'session_messages'
    ) then
    execute 'alter publication supabase_realtime add table public.session_messages';
  end if;
end;
$$;
