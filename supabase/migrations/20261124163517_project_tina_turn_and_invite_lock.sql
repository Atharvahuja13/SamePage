-- Serialize seat allocation and make a completed call recover into a project.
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

  perform 1 from public.sessions s where s.id = v_invite.session_id for update;
  if not found then raise exception 'That session is no longer available'; end if;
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

create or replace function private.create_project_when_call_ends()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if old.status is distinct from 'ended' and new.status = 'ended' then
    update public.sessions set kickoff_status = 'completed' where id = new.session_id;
    insert into public.projects(source_session_id, source_call_id, created_by, title, objective)
    select s.id, new.id, new.created_by, s.title, coalesce(s.project_brief, '')
    from public.sessions s where s.id = new.session_id
    on conflict (source_session_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.create_project_when_call_ends() from public, anon, authenticated;
create trigger samepage_call_end_project
  after update of status on public.call_sessions
  for each row execute function private.create_project_when_call_ends();

-- Keep a user message, Tina's response, and any published progress in one DB transaction.
create or replace function public.save_project_tina_turn(
  p_project_id uuid,
  p_user_id uuid,
  p_user_message text,
  p_tina_reply text,
  p_publish_update boolean,
  p_rewrite text,
  p_progress_state text,
  p_risk_note text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_session_id uuid;
  v_author_name text;
begin
  if p_user_id is null then raise exception 'A project participant is required'; end if;
  if char_length(trim(p_user_message)) not between 1 and 1600 or char_length(trim(p_tina_reply)) not between 1 and 1400 then
    raise exception 'A project message is not valid';
  end if;
  select p.source_session_id into v_session_id from public.projects p where p.id = p_project_id;
  if not found then raise exception 'The project could not be found'; end if;
  select m.display_name into v_author_name from public.session_members m where m.session_id = v_session_id and m.user_id = p_user_id;
  if not found then raise exception 'Only project teammates can save a Tina message'; end if;

  insert into public.project_messages(project_id, author_id, author_name, role, content)
  values (p_project_id, p_user_id, v_author_name, 'user', trim(p_user_message));

  if p_publish_update then
    if char_length(trim(p_rewrite)) not between 1 and 1600
      or p_progress_state not in ('on_track', 'at_risk', 'blocked', 'complete', 'unclear')
      or char_length(coalesce(p_risk_note, '')) > 500 then
      raise exception 'The progress update is not valid';
    end if;
    insert into public.project_updates(project_id, author_id, author_name, original_text, tina_rewrite, progress_state, risk_note)
    values (p_project_id, p_user_id, v_author_name, trim(p_user_message), trim(p_rewrite), p_progress_state, coalesce(trim(p_risk_note), ''));
  end if;

  insert into public.project_messages(project_id, author_id, author_name, role, content)
  values (p_project_id, null, 'Executive Assistant Tina', 'tina', trim(p_tina_reply));
  update public.projects set updated_at = now() where id = p_project_id;
end;
$$;
revoke all on function public.save_project_tina_turn(uuid, uuid, text, text, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.save_project_tina_turn(uuid, uuid, text, text, boolean, text, text, text) to service_role;
