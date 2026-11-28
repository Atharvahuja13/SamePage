"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowUp, Check, CircleHelp, LoaderCircle, MessageCircle, RefreshCw, ShieldCheck, Sparkles, Users } from "lucide-react";
import { Brand } from "@/components/brand";
import { openWorkspaceGuide } from "@/components/workspace-guide";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import styles from "./chat.module.css";

type Member = { user_id: string; display_name: string; role: string };
type ChatMessage = {
  id: string;
  session_id: string;
  author_id: string | null;
  author_role: "member" | "tina";
  author_name: string;
  content: string;
  created_at: string;
  reply_to_message_id: string | null;
};
type SessionInfo = { id: string; title: string; brief: string };
type ChatResponse = { session: SessionInfo; members: Member[]; messages: ChatMessage[]; hasMore: boolean };
type ApiError = { error?: string; message?: ChatMessage };

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
const timeLabel = (date: string) => new Date(date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

export default function SessionChatPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const sessionId = typeof params.id === "string" ? params.id : "";
  const client = getSupabaseBrowserClient();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [userId, setUserId] = useState("");
  const [draft, setDraft] = useState("");
  const [askTina, setAskTina] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingTinaId, setPendingTinaId] = useState("");
  const [tinaFailure, setTinaFailure] = useState<{ messageId: string; text: string } | null>(null);
  const [pageError, setPageError] = useState("");
  const [composerError, setComposerError] = useState("");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const activeUserIdRef = useRef("");
  const authEpochRef = useRef(0);
  const nearBottomRef = useRef(true);
  const initialLoadRef = useRef(true);

  messagesRef.current = messages;

  const clearChatState = useCallback(() => {
    authEpochRef.current += 1;
    activeUserIdRef.current = "";
    setSession(null);
    setMembers([]);
    setMessages([]);
    setUserId("");
    setHasOlder(false);
    setTinaFailure(null);
    setPendingTinaId("");
    setDraft("");
    setAskTina(false);
    setComposerError("");
    setSending(false);
    setLoadingOlder(false);
    setPageError("");
  }, []);

  const loadChat = useCallback(async (showLoading = false, merge = false) => {
    if (!client || !sessionId) { setLoading(false); setPageError("This workspace is not connected to your account."); return; }
    if (showLoading) setLoading(true);
    let requestEpoch: number | null = null;
    try {
      const { data: authData, error: authError } = await client.auth.getSession();
      const accessToken = authData.session?.access_token;
      if (authError || !accessToken || !authData.session) {
        clearChatState();
        router.replace("/auth?next=" + encodeURIComponent("/sessions/" + sessionId + "/chat"));
        return;
      }
      const requestUserId = authData.session.user.id;
      if (activeUserIdRef.current !== requestUserId) {
        clearChatState();
        activeUserIdRef.current = requestUserId;
      }
      requestEpoch = authEpochRef.current;
      // Keep every response tied to the account that initiated it.
      setUserId(requestUserId);
      const response = await fetch("/api/sessions/" + sessionId + "/chat?limit=50", {
        headers: { Authorization: "Bearer " + accessToken },
        cache: "no-store",
      });
      if (authEpochRef.current !== requestEpoch || activeUserIdRef.current !== requestUserId) return;
      if (response.status === 401) {
        clearChatState();
        setPageError("Your sign-in expired. Sign in again to reopen this chat.");
        router.replace("/auth?next=" + encodeURIComponent("/sessions/" + sessionId + "/chat"));
        return;
      }
      const result = await response.json() as ChatResponse & ApiError;
      if (response.status === 404) {
        clearChatState();
        setPageError(result.error || "This chat is no longer available to your account.");
        return;
      }
      if (!response.ok) throw new Error(result.error || "This chat could not be loaded.");
      if (authEpochRef.current !== requestEpoch || activeUserIdRef.current !== requestUserId) return;
      setSession(result.session);
      setMembers(result.members);
      const currentMessages = messagesRef.current;
      const overlapsCurrentPage = result.messages.some((message) => currentMessages.some((current) => current.id === message.id));
      const missedHistoryWhileDisconnected = merge && currentMessages.length > 0 && result.messages.length > 0 && !overlapsCurrentPage;
      if (missedHistoryWhileDisconnected) nearBottomRef.current = true;
      if (!merge || missedHistoryWhileDisconnected) setHasOlder(result.hasMore || missedHistoryWhileDisconnected);
      setMessages((current) => merge && !missedHistoryWhileDisconnected ? mergeMessages(current, result.messages) : result.messages);
      setPageError("");
    } catch (error) {
      if (requestEpoch !== null && requestEpoch === authEpochRef.current) setPageError(error instanceof Error ? error.message : "This chat could not be loaded. Try again.");
    } finally {
      if (showLoading || (requestEpoch !== null && requestEpoch === authEpochRef.current)) setLoading(false);
    }
  }, [clearChatState, client, router, sessionId]);

  useEffect(() => { clearChatState(); void loadChat(true, false); }, [clearChatState, loadChat]);

  useEffect(() => {
    if (!client || !sessionId) return;
    const { data: authListener } = client.auth.onAuthStateChange((_event, authSession) => {
      if (!authSession) {
        clearChatState();
        setPageError("");
        router.replace("/auth?next=" + encodeURIComponent("/sessions/" + sessionId + "/chat"));
      } else if (activeUserIdRef.current !== authSession.user.id) {
        clearChatState();
        activeUserIdRef.current = authSession.user.id;
        setUserId(authSession.user.id);
        setPageError("");
        queueMicrotask(() => { void loadChat(true, false); });
      }
    });
    const channel = client.channel("session-group-chat-" + sessionId)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "session_messages",
        filter: "session_id=eq." + sessionId,
      }, () => { void loadChat(false, true); })
      .subscribe((status) => setRealtimeConnected(status === "SUBSCRIBED"));

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadChat(false, true);
    }, 6000);
    const onFocus = () => { if (document.visibilityState === "visible") void loadChat(false, true); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      authListener.subscription.unsubscribe();
      void client.removeChannel(channel);
    };
  }, [clearChatState, client, loadChat, router, sessionId]);

  useEffect(() => {
    if (nearBottomRef.current) endRef.current?.scrollIntoView({ behavior: initialLoadRef.current ? "instant" : "smooth", block: "end" });
    initialLoadRef.current = false;
  }, [messages]);

  function updateScrollPosition() {
    const element = listRef.current;
    if (element) nearBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 110;
  }

  async function getAccessToken() {
    if (!client) return null;
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) return null;
    return data.session.access_token;
  }

  async function loadOlderMessages() {
    if (loadingOlder || !hasOlder || !messages.length) return;
    const requestEpoch = authEpochRef.current;
    setLoadingOlder(true);
    nearBottomRef.current = false;
    try {
      const accessToken = await getAccessToken();
      if (!accessToken) { router.replace("/auth?next=" + encodeURIComponent("/sessions/" + sessionId + "/chat")); return; }
      const first = messages[0];
      const query = new URLSearchParams({ limit: "50", before: first.created_at, beforeId: first.id });
      const response = await fetch("/api/sessions/" + sessionId + "/chat?" + query.toString(), { headers: { Authorization: "Bearer " + accessToken }, cache: "no-store" });
      if (requestEpoch !== authEpochRef.current) return;
      const result = await response.json() as Partial<ChatResponse> & ApiError;
      if (!response.ok || !result.messages) throw new Error(result.error || "Older messages could not be loaded.");
      if (requestEpoch !== authEpochRef.current) return;
      setMessages((current) => mergeMessages(result.messages ?? [], current));
      setHasOlder(Boolean(result.hasMore));
      setPageError("");
    } catch (error) {
      if (requestEpoch === authEpochRef.current) setPageError(error instanceof Error ? error.message : "Older messages could not be loaded.");
    } finally {
      if (requestEpoch === authEpochRef.current) setLoadingOlder(false);
    }
  }

  async function askTinaAbout(messageId: string) {
    const requestEpoch = authEpochRef.current;
    const accessToken = await getAccessToken();
    if (requestEpoch !== authEpochRef.current) return;
    if (!accessToken) { router.replace("/auth?next=" + encodeURIComponent("/sessions/" + sessionId + "/chat")); return; }
    setPendingTinaId(messageId);
    setTinaFailure(null);
    try {
      const response = await fetch("/api/sessions/" + sessionId + "/chat/tina", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ messageId }),
      });
      const result = await response.json() as { message?: ChatMessage; error?: string };
      if (requestEpoch !== authEpochRef.current) return;
      if (!response.ok || !result.message) throw new Error(result.error || "Tina could not reply. Your message is still saved.");
      setMessages((current) => mergeMessages(current, [result.message as ChatMessage]));
    } catch (error) {
      if (requestEpoch === authEpochRef.current) setTinaFailure({ messageId, text: error instanceof Error ? error.message : "Tina couldn’t reply. Your message is still saved; try again." });
    } finally {
      if (requestEpoch === authEpochRef.current) setPendingTinaId("");
    }
  }

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    const requestEpoch = authEpochRef.current;
    const shouldAskTina = askTina || /^@tina(?:\s|$)/i.test(content);
    const accessToken = await getAccessToken();
    if (requestEpoch !== authEpochRef.current) return;
    if (!accessToken) { router.replace("/auth?next=" + encodeURIComponent("/sessions/" + sessionId + "/chat")); return; }
    setSending(true);
    setComposerError("");
    setTinaFailure(null);
    try {
      const response = await fetch("/api/sessions/" + sessionId + "/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ content }),
      });
      const result = await response.json() as { message?: ChatMessage; error?: string };
      if (requestEpoch !== authEpochRef.current) return;
      if (!response.ok || !result.message) throw new Error(result.error || "Your message could not be sent. Try again.");
      nearBottomRef.current = true;
      setMessages((current) => mergeMessages(current, [result.message as ChatMessage]));
      setDraft("");
      setAskTina(false);
      setSending(false);
      if (shouldAskTina) await askTinaAbout(result.message.id);
    } catch (error) {
      if (requestEpoch === authEpochRef.current) {
        setComposerError(error instanceof Error ? error.message : "Your message could not be sent. Try again.");
        setSending(false);
      }
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  if (loading) return <main className={styles.page}><div className={styles.loading}><LoaderCircle className="spinner" size={20}/> Opening your group chat…</div></main>;

  return <div className={styles.page}>
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Brand href="/dashboard" />
        <nav className={styles.headerNav} aria-label="Session navigation">
          <Link className={styles.backLink} href={"/sessions/" + sessionId}><ArrowLeft size={15}/> Session details</Link>
          <button type="button" className="topbar-help" onClick={openWorkspaceGuide} aria-label="Open the SamePage guide"><CircleHelp size={18}/></button>
        </nav>
      </div>
    </header>
    <main className={styles.main}>
      <div className={styles.breadcrumb}><Link href="/sessions">Your sessions</Link><span>/</span><Link href={"/sessions/" + sessionId}>{session?.title || "Team session"}</Link><span>/</span><strong>Group chat</strong></div>
      {pageError && <div className={styles.pageError} role="alert"><AlertCircle size={16}/><span>{pageError}</span><button type="button" onClick={() => void loadChat(true, false)}><RefreshCw size={14}/> Try again</button></div>}

      {!session ? <section className={styles.chatCard} aria-labelledby="chat-unavailable-title"><div className={styles.unavailable}><ShieldCheck size={20}/><h1 id="chat-unavailable-title">This chat isn’t available</h1><p>Only members of this session can open its group conversation.</p><Link href="/sessions"><ArrowLeft size={14}/> Back to sessions</Link></div></section> : <>

      <section className={styles.chatCard} aria-labelledby="chat-title">
        <div className={styles.chatHeader}>
          <div className={styles.headingMark}><MessageCircle size={19}/></div>
          <div className={styles.headingCopy}>
            <span className={styles.eyebrow}>SESSION GROUP CHAT</span>
            <h1 id="chat-title">{session?.title || "Team conversation"}</h1>
            <p>Talk through the work together. Tina only answers when someone asks.</p>
          </div>
          <div className={styles.connection} role="status"><i className={realtimeConnected ? styles.connectedDot : styles.pollingDot}/><span>{realtimeConnected ? "Live" : "Reconnecting · checking for messages"}</span></div>
        </div>

        <div className={styles.teamBar}>
          <div className={styles.memberAvatars} aria-hidden="true">{members.slice(0, 5).map((member, index) => <span className={styles.memberAvatar} key={member.user_id} style={{ zIndex: 10 - index }}>{initials(member.display_name)}</span>)}{members.length > 5 && <span className={styles.moreMembers}>+{members.length - 5}</span>}</div>
          <div className={styles.memberNames}><Users size={14}/><span>{members.map((member) => member.user_id === userId ? member.display_name + " (you)" : member.display_name).join(" · ") || "Your team"}</span></div>
          <Link className={styles.detailsLink} href={"/sessions/" + sessionId}>Session details <ArrowLeft size={13}/></Link>
        </div>

        {session?.brief && <div className={styles.brief}><span>SHARED ASSIGNMENT</span><p>{session.brief}</p></div>}
        <div className={styles.privacyNote}><ShieldCheck size={15}/><span>This chat is shared with session members. Individual plans stay private until the host runs Branch Test. Tina sees this session’s brief, recent group chat, and a team-approved agreement only.</span></div>

        <div className={styles.messageList} ref={listRef} onScroll={updateScrollPosition} role="log" aria-label="Session group messages" aria-live="polite" aria-relevant="additions">
          {hasOlder && <button type="button" className={styles.loadOlder} onClick={() => void loadOlderMessages()} disabled={loadingOlder}>{loadingOlder ? <LoaderCircle size={14} className="spinner"/> : <RefreshCw size={13}/>} Load earlier messages</button>}
          {!messages.length && <div className={styles.emptyState}><span><MessageCircle size={21}/></span><strong>Start the team conversation</strong><p>Share a question or talk through the assignment. Use Ask Tina when you want her to weigh in.</p></div>}
          {messages.map((message) => {
            const mine = message.author_role === "member" && message.author_id === userId;
            const tina = message.author_role === "tina";
            return <article key={message.id} className={`${styles.messageRow} ${mine ? styles.ownMessage : ""} ${tina ? styles.tinaMessage : ""}`}>
              {tina && <span className={styles.tinaIcon}><Sparkles size={15}/></span>}
              {!mine && !tina && <span className={styles.avatar}>{initials(message.author_name)}</span>}
              <div className={styles.messageStack}>
                <div className={styles.messageMeta}><strong>{mine ? "You" : tina ? "Executive Assistant Tina" : message.author_name}</strong><time dateTime={message.created_at} title={new Date(message.created_at).toLocaleString()}>{timeLabel(message.created_at)}</time>{mine && <Check size={12} aria-label="Sent"/>}</div>
                <div className={styles.bubble}>{message.content}</div>
                {mine && tinaFailure?.messageId === message.id && <div className={styles.tinaError} role="alert"><span>{tinaFailure.text}</span><button type="button" onClick={() => void askTinaAbout(message.id)} disabled={Boolean(pendingTinaId)}><RefreshCw size={13}/> Retry Tina</button></div>}
                {mine && pendingTinaId === message.id && <div className={styles.tinaPending} role="status"><LoaderCircle size={13} className="spinner"/> Tina is reading the shared session context…</div>}
              </div>
            </article>;
          })}
          <div ref={endRef}/>
        </div>

        <form className={styles.composer} onSubmit={submitMessage}>
          <label className={styles.srOnly} htmlFor="session-chat-composer">Message your session</label>
          <textarea id="session-chat-composer" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleComposerKeyDown} maxLength={2000} placeholder="Message the group… start with @Tina or press Ask Tina for a reply." aria-describedby="chat-composer-help" />
          <div className={styles.composerFooter}>
            <div className={styles.composerTools}>
              <button type="button" className={`${styles.askTinaButton} ${askTina ? styles.askTinaActive : ""}`} onClick={() => setAskTina((value) => !value)} aria-pressed={askTina}><Sparkles size={15}/>{askTina ? "Tina will reply" : "Ask Tina"}</button>
              <span id="chat-composer-help" className={styles.composerHelp}><CircleHelp size={13}/> Shift + Enter for a new line</span>
            </div>
            <div className={styles.sendTools}><span className={styles.characterCount}>{draft.length}/2000</span><button type="submit" className={styles.sendButton} disabled={!draft.trim() || sending || Boolean(pendingTinaId)} aria-label={sending ? "Sending message" : askTina ? "Send message and ask Tina" : "Send message"}>{sending || pendingTinaId ? <LoaderCircle size={17} className="spinner"/> : <ArrowUp size={18}/>}</button></div>
          </div>
          {composerError && <div className={styles.composerError} role="alert">{composerError}</div>}
        </form>
      </section>
      <p className={styles.footerNote}>Tina can clarify and suggest next steps. Your team makes and approves every decision.</p>
      </>}
    </main>
  </div>;
}
