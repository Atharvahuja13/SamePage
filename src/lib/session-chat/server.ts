import "server-only";

export type SessionChatMember = { user_id: string; display_name: string; role: string };
export type SessionChatMessage = {
  id: string;
  session_id: string;
  author_id: string | null;
  author_role: "member" | "tina";
  content: string;
  created_at: string;
  reply_to_message_id: string | null;
};

export function presentSessionChatMessage(message: SessionChatMessage, members: SessionChatMember[]) {
  return {
    ...message,
    author_name: message.author_role === "tina"
      ? "Executive Assistant Tina"
      : members.find((member) => member.user_id === message.author_id)?.display_name ?? "Former teammate",
  };
}
