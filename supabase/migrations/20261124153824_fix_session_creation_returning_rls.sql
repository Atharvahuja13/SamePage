-- The invoker-scoped create_session RPC cannot RETURNING-read the newly
-- inserted session before its owner membership exists: the sessions SELECT
-- policy intentionally exposes rows only to members. Generate the id first,
-- insert without RETURNING, then create the owner membership in the same
-- transaction so the RPC remains atomic and RLS-protected.
create or replace function public.create_session(p_title text, p_project_brief text, p_display_name text)
returns table(session_id uuid, invite_token text)
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_id uuid := gen_random_uuid();
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if char_length(trim(p_title)) < 2 or char_length(p_title) > 100 then raise exception 'Title must be 2–100 characters'; end if;
  if char_length(p_project_brief) > 4000 then raise exception 'Project brief is too long'; end if;
  if char_length(trim(p_display_name)) < 1 or char_length(p_display_name) > 48 then raise exception 'Display name must be 1–48 characters'; end if;

  insert into public.sessions(id, owner_id, title, project_brief, invite_token_hash)
  values (
    v_id,
    v_user,
    trim(p_title),
    trim(coalesce(p_project_brief, '')),
    encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex')
  );

  insert into public.session_members(session_id, user_id, display_name, role)
  values (v_id, v_user, trim(p_display_name), 'owner');

  return query select v_id, v_token;
end;
$$;
