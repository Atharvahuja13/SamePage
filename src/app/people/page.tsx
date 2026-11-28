"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, CircleHelp, Copy, LoaderCircle, Mail, UserRoundPlus, Users, X } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";
import { openWorkspaceGuide } from "@/components/workspace-guide";

type Friend = { friend_id: string; friend_name: string; created_at: string };
type RequestRow = { id: string; requester_id: string; recipient_id: string; requester_name: string; recipient_name: string; status: string; created_at: string };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

export default function PeoplePage() {
  const client = getSupabaseBrowserClient();
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [email, setEmail] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!client) { setLoading(false); return; }
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) { router.replace("/auth?next=%2Fpeople"); return; }
    setUserId(auth.user.id);
    const [friendResult, requestResult] = await Promise.all([
      client.from("friendships").select("friend_id,friend_name,created_at").eq("user_id", auth.user.id).order("friend_name"),
      client.from("friend_requests").select("id,requester_id,recipient_id,requester_name,recipient_name,status,created_at").or(`requester_id.eq.${auth.user.id},recipient_id.eq.${auth.user.id}`).order("created_at", { ascending: false }),
    ]);
    if (friendResult.error || requestResult.error) setError("People could not be loaded. Refresh and try again.");
    else { setFriends((friendResult.data ?? []) as Friend[]); setRequests((requestResult.data ?? []) as RequestRow[]); }
    setLoading(false);
  }, [client, router]);

  useEffect(() => { void load(); }, [load]);

  async function sendRequest(event: FormEvent) {
    event.preventDefault(); if (!client) return;
    setError(""); setNotice(""); setBusy("request");
    const { error: requestError } = await client.rpc("send_friend_request", { p_email: email.trim() });
    if (requestError) setError(requestError.message || "The friend request could not be sent.");
    else { setNotice("Request sent if that email belongs to a SamePage account. We don’t reveal whether an address is registered."); setEmail(""); await load(); }
    setBusy("");
  }

  async function respond(request: RequestRow, accept: boolean) {
    if (!client) return;
    setError(""); setNotice(""); setBusy(request.id);
    const { error: responseError } = await client.rpc("respond_friend_request", { p_request_id: request.id, p_accept: accept });
    if (responseError) setError(responseError.message || "This request could not be updated.");
    else { setNotice(accept ? `${request.requester_name} is now your SamePage friend.` : "Friend request declined."); await load(); }
    setBusy("");
  }

  async function createInvite() {
    if (!client) return;
    setError(""); setNotice(""); setBusy("invite");
    const { data, error: inviteError } = await client.rpc("create_friend_invite");
    if (inviteError || !data) setError(inviteError?.message || "A friend link could not be created.");
    else { setInviteUrl(`${window.location.origin}/friends/accept/${data}`); setNotice("Your private friend link is ready. It expires in 14 days and works for one person."); }
    setBusy("");
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(inviteUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setError("The browser blocked copying. Select the link and copy it manually."); }
  }

  const incoming = requests.filter((request) => request.recipient_id === userId && request.status === "pending");
  const outgoing = requests.filter((request) => request.requester_id === userId && request.status === "pending");

  return <div className="workspace-shell">
    <aside className="workspace-sidebar"><Brand href="/dashboard"/><nav className="workspace-nav" aria-label="Workspace navigation"><Link className="workspace-nav-link" href="/dashboard"><ArrowLeft size={18}/> Home</Link><Link className="workspace-nav-link" href="/sessions"><Users size={18}/> Sessions</Link><Link className="workspace-nav-link active" href="/people" aria-current="page"><UserRoundPlus size={18}/> People</Link></nav><div className="sidebar-privacy"><span className="sidebar-privacy-icon"><Users size={17}/></span><strong>Build your team</strong><p>Friends are the people you can invite straight into a SamePage kickoff.</p><Link href="/dashboard#new-session">Start a kickoff <ArrowRight size={13}/></Link></div></aside>
    <div className="workspace-main"><header className="workspace-topbar"><div className="people-top-label"><span className="eyebrow"><span className="eyebrow-dot"/> Your SamePage network</span></div><div className="workspace-top-actions"><button type="button" className="topbar-help" onClick={openWorkspaceGuide} aria-label="Open the SamePage guide"><CircleHelp size={19}/></button><Link className="btn btn-quiet btn-small" href="/dashboard">Back to workspace</Link></div></header>
      <main className="workspace-content people-content">
        <section className="people-hero"><div><span className="eyebrow"><span className="eyebrow-dot"/> People make the plan real</span><h1 className="display">Bring your team into the room.</h1><p>Add people once, then choose them for each kickoff. Friends only see a session after you invite them and they accept.</p></div><div className="people-hero-art"><span><Users size={30}/></span><i/><i/><i/></div></section>
        {error && <div className="inline-error" role="alert">{error}</div>}{notice && <div className="inline-success" role="status">{notice}</div>}
        <div className="people-grid">
          <section id="people-actions" className="card people-card"><div className="people-card-heading"><span className="people-card-icon"><Mail size={17}/></span><div><h2>Find a teammate</h2><p>Send a request to the email they use for SamePage.</p></div></div><form className="people-request-form" onSubmit={sendRequest}><label className="sr-only" htmlFor="friend-email">Teammate email</label><input id="friend-email" type="email" className="input" autoComplete="email" required maxLength={320} placeholder="name@example.com" value={email} onChange={(event) => setEmail(event.target.value)}/><button className="btn btn-primary" disabled={busy === "request"}>{busy === "request" ? <LoaderCircle size={14} className="spinner"/> : <UserRoundPlus size={14}/>} Send request</button></form><div className="people-or-divider"><span/>or<span/></div><button className="btn btn-quiet people-link-button" disabled={busy === "invite"} onClick={() => void createInvite()}>{busy === "invite" ? <LoaderCircle size={14} className="spinner"/> : <Copy size={14}/>} Create a one person friend link</button>{inviteUrl && <div className="copy-row people-invite-link"><input className="input" readOnly value={inviteUrl} aria-label="Friend invitation link"/><button className="btn btn-soft btn-small" onClick={() => void copyLink()}>{copied ? <Check size={13}/> : <Copy size={13}/>} {copied ? "Copied" : "Copy"}</button></div>}</section>
          <section className="card people-card people-friends-card"><div className="people-card-heading"><span className="people-card-icon"><Users size={17}/></span><div><h2>Your people</h2><p>Teammates available to invite into a kickoff.</p></div><span className="session-count">{friends.length}</span></div>{loading ? <div className="sessions-loading"><LoaderCircle size={16} className="spinner"/> Loading your people…</div> : friends.length ? <div className="people-list">{friends.map((friend) => <div className="people-row" key={friend.friend_id}><span className="user-avatar">{initials(friend.friend_name)}</span><span><strong>{friend.friend_name}</strong><small>Friend since {new Date(friend.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small></span><CheckCircle2 size={16}/></div>)}</div> : <div className="people-empty"><Users size={20}/><strong>Your team starts here</strong><span>Send a request or share a friend link. Accepted teammates will appear here.</span></div>}</section>
        </div>
        <section className="card people-requests-card"><div className="people-card-heading"><span className="people-card-icon"><Mail size={17}/></span><div><h2>Requests</h2><p>Review incoming requests and see which ones are still waiting.</p></div></div>{incoming.length === 0 && outgoing.length === 0 ? <div className="people-empty compact"><span>No friend requests waiting.</span></div> : <div className="people-list">{incoming.map((request) => <div className="people-row request-row" key={request.id}><span className="user-avatar">{initials(request.requester_name)}</span><span><strong>{request.requester_name}</strong><small>Wants to connect · {new Date(request.created_at).toLocaleDateString()}</small></span><button className="btn btn-primary btn-small" disabled={busy === request.id} onClick={() => void respond(request, true)}><Check size={13}/> Accept</button><button className="icon-btn" aria-label={`Decline ${request.requester_name}`} disabled={busy === request.id} onClick={() => void respond(request, false)}><X size={15}/></button></div>)}{outgoing.map((request) => <div className="people-row" key={request.id}><span className="user-avatar">{initials(request.recipient_name)}</span><span><strong>{request.recipient_name}</strong><small>Request sent · waiting for them</small></span><span className="status-pill amber">Pending</span></div>)}</div>}</section>
        <footer className="workspace-footer"><span>SamePage · Shared plans, clearer decisions.</span><Link href="/dashboard">Workspace home</Link></footer>
      </main>
    </div>
  </div>;
}
