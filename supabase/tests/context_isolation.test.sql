begin;

create extension if not exists pgtap with schema extensions;

-- These identities and all related rows are synthetic and rolled back at the end.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('a1111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'context-a@example.invalid', '', now(), now(), now()),
  ('b2222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'context-b@example.invalid', '', now(), now(), now()),
  ('c3333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'context-new@example.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (user_id, display_name)
values
  ('a1111111-1111-4111-8111-111111111111', 'Student A'),
  ('b2222222-2222-4222-8222-222222222222', 'Student B'),
  ('c3333333-3333-4333-8333-333333333333', 'New student')
on conflict (user_id) do update set display_name = excluded.display_name;

-- A owns two different projects so the suite covers switching project IDs
-- within one account as well as crossing account boundaries.
insert into public.sessions (id, owner_id, title, project_brief, invite_token_hash)
values
  ('a4444444-4444-4444-8444-444444444444', 'a1111111-1111-4111-8111-111111111111', 'Water filter study A', 'Build and test a classroom water filter.', 'context-isolation-a1'),
  ('a4444444-4444-4444-8445-444444444444', 'a1111111-1111-4111-8111-111111111111', 'Plant study A2', 'Compare two light conditions.', 'context-isolation-a2'),
  ('b5555555-5555-4555-8555-555555555555', 'b2222222-2222-4222-8222-222222222222', 'Water study B', 'Compare water samples.', 'context-isolation-b');

insert into public.session_members (session_id, user_id, display_name, role)
values
  ('a4444444-4444-4444-8444-444444444444', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'owner'),
  ('a4444444-4444-4444-8445-444444444444', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'owner'),
  ('b5555555-5555-4555-8555-555555555555', 'b2222222-2222-4222-8222-222222222222', 'Student B', 'owner');

insert into public.call_sessions (id, session_id, created_by, room_name, status, ended_at)
values
  ('a6666666-6666-4666-8666-666666666666', 'a4444444-4444-4444-8444-444444444444', 'a1111111-1111-4111-8111-111111111111', 'context-room-a1', 'ended', now()),
  ('a6666666-6666-4666-8667-666666666666', 'a4444444-4444-4444-8445-444444444444', 'a1111111-1111-4111-8111-111111111111', 'context-room-a2', 'ended', now()),
  ('b7777777-7777-4777-8777-777777777777', 'b5555555-5555-4555-8555-555555555555', 'b2222222-2222-4222-8222-222222222222', 'context-room-b', 'ended', now());

insert into public.call_tasks (id, call_id, session_id, owner_user_id, owner_name, task)
values
  ('a8888888-8888-4888-8888-888888888888', 'a6666666-6666-4666-8666-666666666666', 'a4444444-4444-4444-8444-444444444444', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'Build the classroom filter'),
  ('a8888888-8888-4888-8888-888888888889', 'a6666666-6666-4666-8667-666666666666', 'a4444444-4444-4444-8445-444444444444', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'Measure plant growth'),
  ('b9999999-9999-4999-8999-999999999999', 'b7777777-7777-4777-8777-777777777777', 'b5555555-5555-4555-8555-555555555555', 'b2222222-2222-4222-8222-222222222222', 'Student B', 'Compare water samples');

insert into public.projects (id, source_session_id, source_call_id, created_by, title, objective)
values
  ('aa000000-0000-4000-8000-000000000001', 'a4444444-4444-4444-8444-444444444444', 'a6666666-6666-4666-8666-666666666666', 'a1111111-1111-4111-8111-111111111111', 'Water filter study A', 'Build and test a classroom water filter.'),
  ('aa000000-0000-4000-8000-000000000002', 'a4444444-4444-4444-8445-444444444444', 'a6666666-6666-4666-8667-666666666666', 'a1111111-1111-4111-8111-111111111111', 'Plant study A2', 'Compare two light conditions.'),
  ('bb000000-0000-4000-8000-000000000002', 'b5555555-5555-4555-8555-555555555555', 'b7777777-7777-4777-8777-777777777777', 'b2222222-2222-4222-8222-222222222222', 'Water study B', 'Compare water samples.');

insert into public.project_tasks (id, project_id, source_call_task_id, owner_user_id, owner_name, task)
values
  ('aa111111-1111-4111-8111-111111111111', 'aa000000-0000-4000-8000-000000000001', 'a8888888-8888-4888-8888-888888888888', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'Build the classroom filter'),
  ('aa111111-1111-4111-8111-111111111112', 'aa000000-0000-4000-8000-000000000002', 'a8888888-8888-4888-8888-888888888889', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'Measure plant growth'),
  ('bb222222-2222-4222-8222-222222222222', 'bb000000-0000-4000-8000-000000000002', 'b9999999-9999-4999-8999-999999999999', 'b2222222-2222-4222-8222-222222222222', 'Student B', 'Compare water samples');

insert into public.project_messages (project_id, author_id, author_name, role, content)
values
  ('aa000000-0000-4000-8000-000000000001', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'user', 'Project A1 private canary.'),
  ('aa000000-0000-4000-8000-000000000002', 'a1111111-1111-4111-8111-111111111111', 'Student A', 'user', 'Project A2 private canary.'),
  ('bb000000-0000-4000-8000-000000000002', 'b2222222-2222-4222-8222-222222222222', 'Student B', 'user', 'Project B private canary.');

select extensions.plan(21);

-- Project A1: one owner, multiple projects, no access to B's data.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a1111111-1111-4111-8111-111111111111', true);
select extensions.is((select count(*) from public.projects where id = 'aa000000-0000-4000-8000-000000000001'), 1::bigint, 'User A can read the selected Project A1');
select extensions.is((select count(*) from public.projects where id = 'bb000000-0000-4000-8000-000000000002'), 0::bigint, 'User A cannot read User B project');
select extensions.is((select count(*) from public.project_tasks where project_id = 'bb000000-0000-4000-8000-000000000002'), 0::bigint, 'User A cannot read User B tasks');
select extensions.is((select count(*) from public.project_messages where project_id = 'bb000000-0000-4000-8000-000000000002'), 0::bigint, 'User A cannot read User B conversation');
select extensions.is((select count(*) from public.profiles where user_id = 'b2222222-2222-4222-8222-222222222222'), 0::bigint, 'User A cannot read User B personal profile');
select extensions.is((select count(*) from public.projects where id = 'aa000000-0000-4000-8000-000000000002'), 1::bigint, 'User A can switch to their separately authorized Project A2');
select extensions.is((select count(*) from public.projects where id = 'aa000000-0000-4000-8000-000000000001'), 1::bigint, 'an active-project query for A1 returns only A1 even though A also owns A2');
select extensions.throws_ok(
  'insert into public.project_messages (project_id, author_id, author_name, role, content) values (''bb000000-0000-4000-8000-000000000002'', ''a1111111-1111-4111-8111-111111111111'', ''Student A'', ''user'', ''Unauthorized message'')',
  '42501',
  null::text,
  'User A cannot insert a project message into User B project'
);

-- Project B's own identity is used for authorized-before controls.
select set_config('request.jwt.claim.sub', 'b2222222-2222-4222-8222-222222222222', true);
select extensions.is((select count(*) from public.projects where id = 'bb000000-0000-4000-8000-000000000002'), 1::bigint, 'User B can read their project before deletion');
select extensions.is((select count(*) from public.project_tasks where project_id = 'bb000000-0000-4000-8000-000000000002'), 1::bigint, 'User B can read their task before deletion');
select extensions.is((select count(*) from public.project_messages where project_id = 'bb000000-0000-4000-8000-000000000002'), 1::bigint, 'User B can read their conversation before deletion');
select extensions.is((select count(*) from public.profiles where user_id = 'a1111111-1111-4111-8111-111111111111'), 0::bigint, 'User B cannot read User A personal profile');
select extensions.is((select count(*) from public.projects where id = 'aa000000-0000-4000-8000-000000000001'), 0::bigint, 'User B cannot read User A project');

-- User C must be the JWT subject for new-account assertions.
select set_config('request.jwt.claim.sub', 'c3333333-3333-4333-8333-333333333333', true);
select extensions.is((select count(*) from public.profiles where user_id = 'c3333333-3333-4333-8333-333333333333'), 1::bigint, 'a new user can read their own profile');
select extensions.is((select count(*) from public.sessions where owner_id = 'c3333333-3333-4333-8333-333333333333'), 0::bigint, 'a new user has no preloaded sessions');
select extensions.is((select count(*) from public.projects where created_by = 'c3333333-3333-4333-8333-333333333333'), 0::bigint, 'a new user has no preloaded projects');
select extensions.is((select count(*) from public.projects where id = 'aa000000-0000-4000-8000-000000000001'), 0::bigint, 'a new user cannot read another account project');
select extensions.is((select count(*) from public.project_messages where project_id = 'aa000000-0000-4000-8000-000000000001'), 0::bigint, 'a new user cannot read another account conversation');

-- Delete B's session as the fixture owner, then verify absence as B, who had
-- just been proven able to read the project and its children.
reset role;
delete from public.sessions where id = 'b5555555-5555-4555-8555-555555555555';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'b2222222-2222-4222-8222-222222222222', true);
select extensions.is((select count(*) from public.projects where id = 'bb000000-0000-4000-8000-000000000002'), 0::bigint, 'User B project is absent after its source session is deleted');
select extensions.is((select count(*) from public.project_tasks where project_id = 'bb000000-0000-4000-8000-000000000002'), 0::bigint, 'User B tasks are absent after project deletion');
select extensions.is((select count(*) from public.project_messages where project_id = 'bb000000-0000-4000-8000-000000000002'), 0::bigint, 'User B conversation is absent after project deletion');

select * from extensions.finish();
rollback;
