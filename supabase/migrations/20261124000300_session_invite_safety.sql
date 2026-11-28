-- Session creation can use normal RLS-protected inserts. Invite redemption
-- still needs a tightly scoped function to look up a session before membership.

alter function public.create_session(text, text, text) security invoker;
grant insert on public.sessions, public.session_members to authenticated;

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
  if p_invite_token is null or char_length(p_invite_token) <> 96 then raise exception 'This invitation link is invalid or expired'; end if;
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

revoke all on function public.join_session_by_invite(text, text) from public, anon;
grant execute on function public.join_session_by_invite(text, text) to authenticated;

