"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Activity, ArrowRight, CalendarDays, Check, CheckCircle2, CircleHelp, Clock3, Copy, FolderOpen, Home, Layers3, LoaderCircle, LockKeyhole, LogOut, Plus, Search, ShieldCheck, Sparkles, UserRoundPlus, Users, Video, Zap } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";
import { AlignmentArtwork } from "@/components/alignment-artwork";
import { openWorkspaceGuide } from "@/components/workspace-guide";

type SessionRow = { id: string; title: string; phase: string; created_at: string; owner_id: string; role: string };
type FriendRow = { friend_id: string; friend_name: string };
type PendingInvite = { id: string; session_id: string; session_title: string; inviter_name: string; created_at: string };

function sessionCreateError(caught: unknown) {
  const message = caught && typeof caught === "object" && "message" in caught && typeof caught.message === "string"
    ? caught.message
    : caught instanceof Error ? caught.message : "";
  if (/^(Title must be|Project brief is too long|Display name must be|Authentication required)/.test(message)) return message;
  if (/row-level security/i.test(message)) return "Your sign-in could not create this session. Refresh the page and try again.";
  return "The session could not be created. Check your connection and try again.";
}

const phaseLabel: Record<string, string> = { collecting: "Collecting plans", analyzing: "Running Branch Test", resolving: "Clarifying", approving: "Reviewing receipt" };
const phaseStyle: Record<string, string> = { collecting: "purple", analyzing: "amber", resolving: "amber", approving: "green" };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

export default function DashboardPage() {
  const router = useRouter();
  const client = getSupabaseBrowserClient();
  const [userId, setUserId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [created, setCreated] = useState<{ id: string; invite: string } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const visibleSessions = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase();
    return query ? sessions.filter((session) => {
      const roleLabel = session.role === "owner" ? "Host" : "Member";
      return `${session.title} ${phaseLabel[session.phase] ?? session.phase} ${roleLabel}`.toLocaleLowerCase().includes(query);
    }) : sessions;
  }, [searchTerm, sessions]);

  const load = useCallback(async () => {
    if (!client) { setLoading(false); return; }
    const { data: authData } = await client.auth.getUser();
    if (!authData.user) { router.replace("/auth?next=%2Fdashboard"); return; }
    setUserId(authData.user.id);
    setDisplayName(String(authData.user.user_metadata?.display_name ?? authData.user.email?.split("@")[0] ?? ""));
    const [{ data, error: queryError }, { data: friendRows }, { data: inviteRows }] = await Promise.all([
      client.from("session_members")
      .select("session_id,role,sessions!inner(id,title,phase,created_at,owner_id)")
      .eq("user_id", authData.user.id).order("joined_at", { ascending: false }),
      client.from("friendships").select("friend_id,friend_name").eq("user_id", authData.user.id).order("friend_name"),
      client.from("session_invites").select("id,session_id,session_title,inviter_name,created_at").eq("invited_user_id", authData.user.id).eq("status", "pending").order("created_at", { ascending: false }),
    ]);
    setFriends((friendRows ?? []) as FriendRow[]);
    setPendingInvites((inviteRows ?? []) as PendingInvite[]);
    if (queryError) setError(queryError.message);
    else {
      const rows = (data ?? []).flatMap((item: any) => {
        const session = Array.isArray(item.sessions) ? item.sessions[0] : item.sessions;
        return session ? [{ ...session, session_id: item.session_id, role: item.role }] : [];
      });
      setSessions(rows);
    }
    setLoading(false);
  }, [client, router]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    function focusSessionSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSessionSearch);
    return () => window.removeEventListener("keydown", focusSessionSearch);
  }, []);

  async function signOut() {
    if (client) await client.auth.signOut();
    router.replace("/");
  }

  async function createSession(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy("create"); setCreated(null);
    if (!client) { setError("Supabase is not configured for this deployment."); setBusy(""); return; }
    try {
      const { data, error: rpcError } = await client.rpc("create_session_with_invites", {
        p_title: title.trim(), p_project_brief: brief.trim(), p_display_name: displayName.trim(), p_invited_user_ids: selectedFriendIds,
      });
      if (rpcError) throw rpcError;
      const createdSession = Array.isArray(data) ? data[0] : data;
      if (!createdSession?.session_id || !createdSession?.invite_token) throw new Error("The session was not created. No invitation was generated.");
      const invitation = `${window.location.origin}/join/${createdSession.invite_token}`;
      setCreated({ id: createdSession.session_id, invite: invitation });
      setTitle(""); setBrief(""); setSelectedFriendIds([]);
      await load();
    } catch (caught) { setError(sessionCreateError(caught)); }
    finally { setBusy(""); }
  }

  async function copyInvite() {
    if (!created) return;
    try { await navigator.clipboard.writeText(created.invite); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch { setError("Copy was blocked by the browser. Select and copy the invitation link."); }
  }

  async function acceptInvite(invite: PendingInvite) {
    if (!client) return;
    setError(""); setBusy(`invite-${invite.id}`);
    const { data, error: acceptError } = await client.rpc("accept_session_invite", { p_invite_id: invite.id, p_display_name: displayName.trim() || "Teammate" });
    if (acceptError || !data) setError(acceptError?.message || "This invitation could not be accepted.");
    else { await load(); router.push(`/sessions/${data}`); }
    setBusy("");
  }

  return <div className="workspace-shell">
    <aside className="workspace-sidebar">
      <Brand href="/dashboard" />
      <nav className="workspace-nav" aria-label="Workspace navigation">
        <a className="workspace-nav-link active" href="#home"><Home size={18}/> Home</a>
        <Link className="workspace-nav-link" href="/sessions"><FolderOpen size={18}/> Sessions <span className="nav-count">{sessions.length}</span></Link>
        <Link className="workspace-nav-link" href="/people"><Users size={18}/> People</Link>
        <Link className="workspace-nav-link" href="/data-and-ai"><ShieldCheck size={18}/> Data &amp; AI</Link>
      </nav>
      <div className="sidebar-privacy">
        <span className="sidebar-privacy-icon"><LockKeyhole size={17}/></span>
        <strong>Private by design</strong>
        <p>Plans stay separate until everyone has submitted and the host runs Branch Test.</p>
        <Link href="/data-and-ai">How your data works <ArrowRight size={13}/></Link>
      </div>
      <div className="sidebar-account">
        <span className="user-avatar">{initials(displayName || "S") || "S"}</span>
        <span className="sidebar-account-name"><strong>{displayName || "Your account"}</strong><small>Signed in</small></span>
        <button className="icon-btn" aria-label="Sign out" onClick={signOut}><LogOut size={16}/></button>
      </div>
    </aside>

    <div className="workspace-main">
      <header className="workspace-topbar">
        <label className="workspace-search"><Search size={18}/><input ref={searchInputRef} value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} aria-label="Search your sessions" placeholder="Search sessions…" /><kbd>⌘ K</kbd></label>
        <div className="workspace-top-actions"><button type="button" onClick={openWorkspaceGuide} className="topbar-help" aria-label="Open the SamePage guide"><CircleHelp size={20}/></button><span className="user-avatar topbar-avatar">{initials(displayName || "S") || "S"}</span></div>
      </header>

      <main className="workspace-content" id="home">
        {!client && <div className="inline-error" style={{marginBottom:18}}>This deployment is not connected to Supabase. Configure the project URL and publishable key to use accounts and persistent sessions.</div>}
        {error && <div className="inline-error" role="alert" style={{marginBottom:18}}>{error}</div>}
        {created && <div className="created-invite card"><div className="created-invite-heading"><span className="avatar green"><Check size={16}/></span><div><strong>Your kickoff is ready</strong><p>Selected friends have an invitation in SamePage. Share this link with anyone else.</p></div><span className="spacer"/><Link href={`/sessions/${created.id}`} className="btn btn-soft btn-small">Open kickoff <ArrowRight size={13}/></Link></div><div className="copy-row"><input className="input" readOnly value={created.invite} aria-label="Invitation link"/><button className="btn btn-quiet btn-small" onClick={copyInvite}>{copied ? <Check size={13}/> : <Copy size={13}/>} {copied ? "Copied" : "Copy link"}</button></div></div>}

        {pendingInvites.length > 0 && <section className="pending-kickoffs card"><div className="sessions-panel-heading"><div><span className="eyebrow"><span className="eyebrow-dot"/> You’re invited</span><h2 className="display">Team kickoffs</h2></div><span className="session-count"><Users size={14}/>{pendingInvites.length}</span></div><div className="pending-kickoff-list">{pendingInvites.map((invite) => <article className="pending-kickoff-row" key={invite.id}><span className="session-row-icon"><Video size={17}/></span><span className="session-row-main"><strong>{invite.session_title}</strong><small>{invite.inviter_name} invited you to plan together</small></span><button className="btn btn-primary btn-small" disabled={Boolean(busy)} onClick={() => void acceptInvite(invite)}>{busy === `invite-${invite.id}` ? <LoaderCircle className="spinner" size={13}/> : <Check size={13}/>} Accept</button></article>)}</div></section>}

        <section className="dashboard-hero">
          <div className="dashboard-hero-copy">
            <span className="eyebrow"><span className="eyebrow-dot"/> A pre-work check for shared intent</span>
            <h1 className="display">Get the team in the room. Leave with clear work.</h1>
            <p>Kick off on video with Executive Assistant Tina. She turns what teammates actually say into tasks each person can confirm, correct, and carry into a shared project.</p>
            <div className="dashboard-hero-actions"><a href="#new-session" className="btn btn-primary">Start a team kickoff <ArrowRight size={15}/></a><Link href="/how-it-works" className="btn btn-quiet"><Sparkles size={15}/> See how it works</Link></div>
          </div>
          <AlignmentArtwork compact />
        </section>

        <section className="workflow-strip" aria-label="SamePage kickoff workflow">
          <div className="workflow-step"><span><Users size={17}/></span><strong>Choose your team</strong><small>Invite your people</small></div><ArrowRight className="workflow-arrow" size={17}/>
          <div className="workflow-step"><span><Video size={17}/></span><strong>Talk with Tina</strong><small>Kick off together</small></div><ArrowRight className="workflow-arrow" size={17}/>
          <div className="workflow-step"><span><CheckCircle2 size={17}/></span><strong>Confirm the work</strong><small>Each owner checks</small></div><ArrowRight className="workflow-arrow" size={17}/>
          <div className="workflow-step"><span><Activity size={17}/></span><strong>Keep moving</strong><small>Share progress</small></div>
        </section>

        <div className="dashboard-grid">
          <section className="create-session-panel" id="new-session">
            <div className="create-panel-heading"><span className="create-panel-mark"><Plus size={21}/></span><span className="create-panel-kicker">Start with the people doing the work</span><h2 className="display">Plan it together</h2><p>Choose your teammates, bring Tina into the kickoff, and turn the conversation into a project everyone can review.</p></div>
            <form className="create-session-form" onSubmit={createSession}>
              <div className="field"><label htmlFor="title">What are you kicking off?</label><input id="title" className="input" required maxLength={100} minLength={2} placeholder="e.g. Study planner" value={title} onChange={(event) => setTitle(event.target.value)}/></div>
              <div className="field"><label htmlFor="brief">What do you know so far? <span>optional</span></label><textarea id="brief" className="textarea" maxLength={4000} placeholder="The goal, any boundaries, or what still needs a decision." value={brief} onChange={(event) => setBrief(event.target.value)}/><span className="helper">Tina will use this as context, then ask the team to confirm what she heard.</span></div>
              <div className="kickoff-invite-picker"><div className="kickoff-picker-heading"><span><UserRoundPlus size={15}/> Who should join?</span><Link href="/people">Manage people <ArrowRight size={12}/></Link></div>
                <div className="kickoff-person-card tina-person-card"><span className="tina-person-avatar"><Sparkles size={17}/></span><span><strong>Executive Assistant Tina</strong><small>Listens in the call · asks when invited</small></span><span className="kickoff-checked"><Check size={13}/></span></div>
                {friends.length ? <div className="kickoff-friend-list">{friends.map((friend) => { const selected = selectedFriendIds.includes(friend.friend_id); return <label className={`kickoff-person-card ${selected ? "selected" : ""}`} key={friend.friend_id}><input className="kickoff-person-checkbox" type="checkbox" checked={selected} onChange={() => setSelectedFriendIds((previous) => selected ? previous.filter((id) => id !== friend.friend_id) : previous.length < 5 ? [...previous, friend.friend_id] : previous)} /><span className="kickoff-person-avatar">{initials(friend.friend_name)}</span><span><strong>{friend.friend_name}</strong><small>SamePage friend</small></span><span className="kickoff-checkmark">{selected && <Check size={13}/>}</span></label>; })}</div> : <div className="kickoff-no-friends"><Users size={16}/><span>Add teammates in People first, or create this kickoff and share its private join link.</span><Link href="/people">Add people <ArrowRight size={12}/></Link></div>}
                {friends.length > 5 && <span className="helper">Choose up to five teammates for a kickoff.</span>}
              </div>
              <button className="btn btn-primary create-session-submit" disabled={Boolean(busy) || !client}>{busy === "create" ? <><LoaderCircle size={15} className="spinner"/> Creating kickoff…</> : <>Choose teammates &amp; continue <ArrowRight size={15}/></>}</button>
            </form>
          </section>

          <div className="dashboard-right-stack">
            <section className="sessions-panel card" id="sessions">
              <div className="sessions-panel-heading"><div><span className="eyebrow"><span className="eyebrow-dot"/> Your workspace</span><h2 className="display">Recent sessions</h2><p>Pick up where your team left off.</p></div><span className="session-count"><FolderOpen size={15}/>{sessions.length}</span></div>
              {loading ? <div className="sessions-loading"><LoaderCircle className="spinner" size={17}/> Loading your sessions…</div> : sessions.length ? visibleSessions.length ? <div className="session-list">{visibleSessions.map((session) => <Link key={session.id} className="session-row" href={`/sessions/${session.id}`}>
                <span className="session-row-icon"><Layers3 size={18}/></span><span className="session-row-main"><strong>{session.title}</strong><small><CalendarDays size={12}/>{new Date(session.created_at).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})} <i>·</i> {session.role === "owner" ? "Host" : "Member"}</small></span>
                <span className={`status-pill ${phaseStyle[session.phase] ?? "purple"}`}>{phaseLabel[session.phase] ?? "In progress"}</span><ArrowRight className="session-row-arrow" size={16}/>
              </Link>)}</div> : <div className="sessions-empty"><Search size={19}/><strong>No matching sessions</strong><span>Try another project name or session status.</span></div> : <div className="sessions-empty sessions-first-empty"><span className="empty-orb"><FolderOpen size={21}/></span><strong>No sessions yet</strong><span>Create a session, then invite the teammates who will do the work.</span><a className="btn btn-soft btn-small" href="#new-session">Create your first session <ArrowRight size={13}/></a></div>}
              <div className="sessions-panel-foot"><span><Clock3 size={13}/> Your real team sessions appear here.</span><span>{sessions.length ? `${sessions.length} saved` : "Nothing preloaded"}</span></div>
            </section>
            <section className="branch-test-note card" aria-labelledby="branch-test-note-title">
              <span className="eyebrow"><Sparkles size={14}/> A second way to align</span>
              <h2 id="branch-test-note-title" className="display">Need to compare written plans?</h2>
              <p>Branch Test lets teammates write independently, then points to exact plan excerpts where scope, ownership, assumptions, or dependencies may diverge. Your team resolves the question and approves its own agreement.</p>
              <div className="branch-test-note-foot"><ShieldCheck size={15}/> AI surfaces the difference. Your team decides.</div>
            </section>
          </div>
        </div>

        <div className="dashboard-privacy-note"><ShieldCheck size={16}/><span>Plans stay private during collection. The host can run Branch Test only after every participant submits.</span></div>
        <footer className="workspace-footer"><span>SamePage · Shared plans, clearer decisions.</span><Link href="/data-and-ai">Data and AI</Link></footer>
      </main>
    </div>
  </div>;
}

