-- Keep foreign-key joins and deletion checks efficient for the new chat tables.
create index if not exists session_chat_tina_limits_user_id_idx
  on private.session_chat_tina_limits(user_id);

create index if not exists session_messages_author_id_idx
  on public.session_messages(author_id);

create index if not exists session_messages_reply_session_idx
  on public.session_messages(reply_to_message_id, session_id);
