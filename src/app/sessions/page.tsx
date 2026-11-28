"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CalendarDays, CircleHelp, FolderOpen, Home, Layers3, LoaderCircle, LogOut, MessageCircle, Search, ShieldCheck, Users } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";
import { openWorkspaceGuide } from "@/components/workspace-guide";

type SessionRow = { id: string; title: string; phase: string; created_at: string; owner_id: string; role: string };
const phaseLabel: Record<string, string> = { collecting: "Collecting plans", analyzing: "Running Branch Test", resolving: "Clarifying", approving: "Reviewing receipt" };
const phaseStyle: Record<string, string> = { collecting: "purple", analyzing: "amber", resolving: "amber", approving: "green" };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

export default function SessionsPage() {
  const router = useRouter();
  const client = getSupabaseBrowserClient();
  const [displayName, setDisplayName] = useState("");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const visibleSessions = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase();
    return query ? sessions.filter((session) => `${session.title} ${phaseLabel[session.phase] ?? session.phase} ${session.role}`.toLocaleLowerCase().includes(query)) : sessions;
  }, [searchTerm, sessions]);

  const loadSessions = useCallback(async () => {
    if (!client) { setLoading(false); return; }
    const { data: authData } = await client.auth.getUser();
    if (!authData.user) { router.replace("/auth?next=%2Fsessions"); return; }
    setDisplayName(String(authData.user.user_metadata?.display_name ?? authData.user.email?.split("@")[0] ?? ""));
    const { data, error: queryError } = await client.from("session_members")
      .select("session_id,role,sessions!inner(id,title,phase,created_at,owner_id)")
      .eq("user_id", authData.user.id).order("joined_at", { ascending: false });
    if (queryError) setError(queryError.message);
    else {
      const rows = (data ?? []).flatMap((item: any) => {
        const session = Array.isArray(item.sessions) ? item.sessions[0] : item.sessions;
        return session ? [{ ...session, id: item.session_id, role: item.role }] : [];
      });
      setSessions(rows);
    }
    setLoading(false);
  }, [client, router]);

  useEffect(() => { void loadSessions(); }, [loadSessions]);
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

  return <div className="workspace-shell">
    <aside className="workspace-sidebar">
      <Brand href="/dashboard" />
      <nav className="workspace-nav" aria-label="Workspace navigation">
        <Link className="workspace-nav-link" href="/dashboard"><Home size={18}/> Home</Link>
        <Link className="workspace-nav-link active" href="/sessions" aria-current="page"><FolderOpen size={18}/> Sessions <span className="nav-count">{sessions.length}</span></Link>
        <Link className="workspace-nav-link" href="/people"><Users size={18}/> People</Link>
        <Link className="workspace-nav-link" href="/data-and-ai"><ShieldCheck size={18}/> Data &amp; AI</Link>
      </nav>
      <div className="sidebar-privacy">
        <span className="sidebar-privacy-icon"><ShieldCheck size={17}/></span>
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
        <label className="workspace-search"><Search size={18}/><input ref={searchInputRef} value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} aria-label="Search your sessions" placeholder="Search sessions…"/><kbd>⌘ K</kbd></label>
        <div className="workspace-top-actions"><button type="button" onClick={openWorkspaceGuide} className="topbar-help" aria-label="Open the SamePage guide"><CircleHelp size={20}/></button><span className="user-avatar topbar-avatar">{initials(displayName || "S") || "S"}</span></div>
      </header>

      <main className="workspace-content sessions-route-content">
        {!client && <div className="inline-error" role="alert">This workspace is not connected to its database, so saved sessions cannot load.</div>}
        {error && <div className="inline-error" role="alert">Sessions could not be loaded. {error}</div>}
        <div className="sessions-route-heading">
          <div><span className="eyebrow"><span className="eyebrow-dot"/> Your workspace</span><h1 className="display">Sessions</h1><p>All the plans your team is working through, in one place.</p></div>
          <Link href="/dashboard#new-session" className="btn btn-primary">Create a session <ArrowRight size={15}/></Link>
        </div>

        <section className="card sessions-route-panel" aria-labelledby="sessions-list-heading">
          <div className="sessions-route-panel-heading"><div><h2 id="sessions-list-heading" className="display">All sessions</h2><p>{sessions.length} {sessions.length === 1 ? "saved session" : "saved sessions"}</p></div><span className="session-count"><FolderOpen size={15}/>{sessions.length}</span></div>
          {loading ? <div className="sessions-loading"><LoaderCircle className="spinner" size={17}/> Loading your sessions…</div> : sessions.length ? visibleSessions.length ? <div className="session-list">{visibleSessions.map((session) => <div key={session.id} className="session-row">
            <Link className="session-row-primary" href={`/sessions/${session.id}`}><span className="session-row-icon"><Layers3 size={18}/></span><span className="session-row-main"><strong>{session.title}</strong><small><CalendarDays size={12}/>{new Date(session.created_at).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}<i>·</i>{session.role === "owner" ? "Host" : "Member"}</small></span></Link>
            <span className={`status-pill ${phaseStyle[session.phase] ?? "purple"}`}>{phaseLabel[session.phase] ?? "In progress"}</span><Link className="session-row-chat" href={`/sessions/${session.id}/chat`} aria-label={`Open group chat for ${session.title}`}><MessageCircle size={14}/><span>Chat</span></Link><Link className="session-row-open" href={`/sessions/${session.id}`} aria-label={`Open ${session.title}`}><ArrowRight size={16}/></Link>
          </div>)}</div> : <div className="sessions-empty"><Search size={19}/><strong>No matching sessions</strong><span>Try a different project name or status.</span></div> : <div className="sessions-route-empty"><span className="empty-orb"><FolderOpen size={21}/></span><strong>No sessions yet</strong><span>Create a session on Home, then invite the teammates who will do the work.</span><Link className="btn btn-soft btn-small" href="/dashboard#new-session">Create your first session <ArrowRight size={13}/></Link></div>}
        </section>

        <footer className="workspace-footer"><span>SamePage · Shared plans, clearer decisions.</span><Link href="/data-and-ai">Data and AI</Link></footer>
      </main>
    </div>
  </div>;
}
