-- Cover call-related foreign keys and reviewer lookups.
create index call_sessions_created_by_idx on public.call_sessions (created_by);
create index call_task_drafts_call_session_idx on public.call_task_drafts (call_id, session_id);
create index call_tasks_call_session_idx on public.call_tasks (call_id, session_id);
create index call_tasks_reviewed_by_idx on public.call_tasks (reviewed_by);
