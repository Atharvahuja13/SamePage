begin;

create extension if not exists pgtap with schema extensions;

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('d1111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'chat-a@example.invalid', '', now(), now(), now()),
  ('d2222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'chat-b@example.invalid', '', now(), now(), now()),
  ('d3333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'chat-outsider@example.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (user_id, display_name)
values
  ('d1111111-1111-4111-8111-111111111111', 'Chat Student A'),
  ('d2222222-2222-4222-8222-222222222222', 'Chat Student B'),
  ('d3333333-3333-4333-8333-333333333333', 'Chat Outsider')
on conflict (user_id) do update set display_name = excluded.display_name;

insert into public.sessions (id, owner_id, title, project_brief, invite_token_hash)
values
  ('d4444444-4444-4444-8444-444444444444', 'd1111111-1111-4111-8111-111111111111', 'Shared bridge assignment', 'Build a paper bridge.', 'chat-shared-session'),
  ('d4444444-4444-4444-8445-444444444444', 'd1111111-1111-4111-8111-111111111111', 'Private second assignment', 'User A private session.', 'chat-private-session');

insert into public.session_members (session_id, user_id, display_name, role)
values
  ('d4444444-4444-4444-8444-444444444444', 'd1111111-1111-4111-8111-111111111111', 'Chat Student A', 'owner'),
  ('d4444444-4444-4444-8444-444444444444', 'd2222222-2222-4222-8222-222222222222', 'Chat Student B', 'member'),
  ('d4444444-4444-4444-8445-444444444444', 'd1111111-1111-4111-8111-111111111111', 'Chat Student A', 'owner');

insert into public.session_messages (id, session_id, author_id, author_role, content)
values ('d5555555-5555-4555-8555-555555555551', 'd4444444-4444-4444-8444-444444444444', 'd1111111-1111-4111-8111-111111111111', 'member', 'Shared project canary.');

insert into public.session_messages (id, session_id, author_id, author_role, content, reply_to_message_id)
values ('d5555555-5555-4555-8555-555555555552', 'd4444444-4444-4444-8444-444444444444', null, 'tina', 'Tina shared-session reply.', 'd5555555-5555-4555-8555-555555555551');

select extensions.plan(12);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd1111111-1111-4111-8111-111111111111', true);
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8444-444444444444'), 2::bigint, 'a session member can read member and Tina chat messages');
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8445-444444444444'), 0::bigint, 'a member query is scoped to the selected session');
insert into public.session_messages (session_id, author_id, author_role, content)
values ('d4444444-4444-4444-8444-444444444444', 'd1111111-1111-4111-8111-111111111111', 'member', 'Authorized member message.');
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8444-444444444444'), 3::bigint, 'a member can post a message as their own authenticated identity');
select extensions.throws_ok(
  'insert into public.session_messages (session_id, author_id, author_role, content) values (''d4444444-4444-4444-8444-444444444444'', ''d2222222-2222-4222-8222-222222222222'', ''member'', ''Forged author'')',
  '42501', null::text, 'a member cannot forge another author id'
);
select extensions.throws_ok(
  'insert into public.session_messages (session_id, author_id, author_role, content, reply_to_message_id) values (''d4444444-4444-4444-8444-444444444444'', null, ''tina'', ''Forged Tina reply'', ''d5555555-5555-4555-8555-555555555551'')',
  '42501', null::text, 'authenticated members cannot insert Tina replies'
);
select extensions.ok(not has_function_privilege('authenticated', 'public.claim_session_chat_tina_request(uuid,uuid)', 'EXECUTE'), 'authenticated users cannot invoke the private Tina rate-limit claim');

select set_config('request.jwt.claim.sub', 'd2222222-2222-4222-8222-222222222222', true);
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8444-444444444444'), 3::bigint, 'the invited teammate sees the same group chat');
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8445-444444444444'), 0::bigint, 'the teammate cannot read a separate private session');
insert into public.session_messages (session_id, author_id, author_role, content)
values ('d4444444-4444-4444-8444-444444444444', 'd2222222-2222-4222-8222-222222222222', 'member', 'Teammate response.');
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8444-444444444444'), 4::bigint, 'the invited teammate can post under their own authenticated identity');

select set_config('request.jwt.claim.sub', 'd3333333-3333-4333-8333-333333333333', true);
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8444-444444444444'), 0::bigint, 'a different account cannot read the group chat');
select extensions.throws_ok(
  'insert into public.session_messages (session_id, author_id, author_role, content) values (''d4444444-4444-4444-8444-444444444444'', ''d3333333-3333-4333-8333-333333333333'', ''member'', ''Outsider message'')',
  '42501', null::text, 'a different account cannot post to the group chat'
);

reset role;
delete from public.sessions where id = 'd4444444-4444-4444-8444-444444444444';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd2222222-2222-4222-8222-222222222222', true);
select extensions.is((select count(*) from public.session_messages where session_id = 'd4444444-4444-4444-8444-444444444444'), 0::bigint, 'deleted session chat history is no longer visible');

select * from extensions.finish();
rollback;
