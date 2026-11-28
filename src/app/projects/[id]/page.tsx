"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Activity, ArrowLeft, ArrowRight, Check, CheckCircle2, CircleHelp, Clock3, LoaderCircle, MessageCircle, Send, ShieldCheck, Sparkles, Users, Video } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";
import { openWorkspaceGuide } from "@/components/workspace-guide";

type Project = { id: string; source_session_id: string; title: string; objective: string; call_summary: string; open_questions: string[]; status: string; created_at: string; updated_at: string };
type ProjectTask = { id: string; owner_user_id: string | null; owner_name: string; task: string; due_text: string | null; evidence: string; certainty: string; review_state: string; status: "open" | "in_progress" | "blocked" | "done"; updated_at: string };
type ProgressUpdate = { id: string; author_id: string; author_name: string; original_text: string; tina_rewrite: string; progress_state: string; risk_note: string; created_at: string };
type ProjectMessage = { id: string; author_name: string; role: "user" | "tina"; content: string; created_at: string };
type TinaResponse = { reply: string; update: Omit<ProgressUpdate, "id" | "author_id" | "original_text"> | null };
const statusLabel: Record<string, string> = { open: "To do", in_progress: "In progress", blocked: "Blocked", done: "Done" };
const progressLabel: Record<string, string> = { on_track: "On track", at_risk: "At risk", blocked: "Blocked", complete: "Complete", unclear: "Needs a check-in" };
const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function authHeaders(token: string) { return { "Content-Type": "application/json", Authorization: `Bearer ${token}` }; }

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const client = getSupabaseBrowserClient();
  const [userId, setUserId] = useState("");
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [updates, setUpdates] = useState<ProgressUpdate[]>([]);
  const [messages, setMessages] = useState<ProjectMessage[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [taskBusy, setTaskBusy] = useState("");
  const [dockOpen, setDockOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (showLoading = false) => {
    if (!client || !id) { setLoading(false); return; }
    if (showLoading) setLoading(true);
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) { router.replace(`/auth?next=${encodeURIComponent(`/projects/${id}`)}`); return; }
    setUserId(auth.user.id);
    const { data: projectData, error: projectError } = await client.from("projects")
      .select("id,source_session_id,title,objective,call_summary,open_questions,status,created_at,updated_at")
      .eq("id", id).maybeSingle();
    if (projectError || !projectData) {
      setProject(null); setError("This project could not be found or isn’t shared with your account."); setLoading(false); return;
    }
    const { data: membership, error: membershipError } = await client.from("session_members")
      .select("user_id").eq("session_id", projectData.source_session_id).eq("user_id", auth.user.id).maybeSingle();
    if (membershipError || !membership) {
      setProject(null); setError("Your access to this project could not be verified."); setLoading(false); return;
    }
    const [{ data: taskRows, error: taskError }, { data: updateRows, error: updateError }, { data: messageRows, error: messageError }] = await Promise.all([
      client.from("project_tasks").select("id,owner_user_id,owner_name,task,due_text,evidence,certainty,review_state,status,updated_at").eq("project_id", projectData.id).order("created_at"),
      client.from("project_updates").select("id,author_id,author_name,original_text,tina_rewrite,progress_state,risk_note,created_at").eq("project_id", projectData.id).order("created_at", { ascending: false }).limit(40),
      client.from("project_messages").select("id,author_name,role,content,created_at").eq("project_id", projectData.id).order("created_at", { ascending: false }).limit(30),
    ]);
    setProject(projectData as Project); setError("");
    if (taskError || updateError || messageError) setError("Some project information could not refresh. Your saved work is still safe.");
    else {
      setTasks((taskRows ?? []) as ProjectTask[]);
      setUpdates((updateRows ?? []) as ProgressUpdate[]);
      setMessages(((messageRows ?? []) as ProjectMessage[]).reverse());
    }
    setLoading(false);
  }, [client, id, router]);

  useEffect(() => { void load(true); const timer = window.setInterval(() => void load(), 7000); return () => window.clearInterval(timer); }, [load]);

  const completedCount = useMemo(() => tasks.filter((task) => task.status === "done").length, [tasks]);
  const checkedInToday = updates.some((update) => update.author_id === userId && new Date(update.created_at).toDateString() === new Date().toDateString());
  const unconfirmed = tasks.filter((task) => task.review_state === "unconfirmed").length;

  async function sendTina(event: FormEvent) {
    event.preventDefault(); if (!client || !message.trim()) return;
    const text = message.trim(); setSending(true); setError(""); setNotice("");
    const { data: auth } = await client.auth.getSession();
    const token = auth.session?.access_token;
    if (!token) { setError("Your sign-in expired. Sign in again before messaging Tina."); setSending(false); return; }
    try {
      const response = await fetch(`/api/projects/${id}/tina`, { method: "POST", headers: authHeaders(token), body: JSON.stringify({ message: text }) });
      const result = await response.json() as TinaResponse & { error?: string };
      if (!response.ok) throw new Error(result.error || "Tina could not respond.");
      setMessage(""); await load();
      if (result.update) setNotice("Your progress has been shared with the project team.");
      setDockOpen(true);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Tina could not respond."); }
    finally { setSending(false); }
  }

  async function updateTask(task: ProjectTask, action: "confirm" | "claim" | "status", status?: ProjectTask["status"]) {
    if (!client) return;
    const { data: auth } = await client.auth.getSession();
    const token = auth.session?.access_token;
    if (!token) { setError("Your sign-in expired. Sign in again before updating tasks."); return; }
    setTaskBusy(task.id); setError("");
    try {
      const response = await fetch(`/api/projects/tasks/${task.id}`, { method: "PATCH", headers: authHeaders(token), body: JSON.stringify(action === "status" ? { action, status } : { action }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The task could not be updated.");
      setTasks((current) => current.map((item) => item.id === task.id ? result.task as ProjectTask : item));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The task could not be updated."); }
    finally { setTaskBusy(""); }
  }

  if (loading) return <main className="project-loading"><span className="call-loading-orb"><LoaderCircle className="spinner" size={22}/></span><p>Opening your shared project…</p></main>;
  if (!project) return <main className="project-loading"><Brand href="/dashboard"/><div className="inline-error" role="alert">{error || "This project isn’t available."}</div><Link href="/sessions" className="btn btn-quiet">Back to sessions <ArrowRight size={13}/></Link></main>;

  return <div className="project-shell">
    <header className="project-topbar"><Link className="project-back" href={`/sessions/${project.source_session_id}`}><ArrowLeft size={15}/> Session</Link><Brand href="/dashboard"/><span className="project-top-divider"/><span className="project-top-name">Project workspace</span><span className="project-top-spacer"/><button type="button" className="topbar-help" onClick={openWorkspaceGuide} aria-label="Open the SamePage guide"><CircleHelp size={18}/></button><span className="project-live-pill"><span/> Shared with your team</span></header>
    <main className="project-main">
      {error && <div className="inline-error" role="alert">{error}</div>}{notice && <div className="inline-success" role="status">{notice}</div>}
      <section className="project-hero"><div className="project-hero-copy"><span className="eyebrow"><span className="eyebrow-dot"/> From the kickoff call</span><h1 className="display">{project.title}</h1><p>{project.objective || "The team’s goals and next steps from its kickoff conversation."}</p><div className="project-hero-actions"><Link href={`/sessions/${project.source_session_id}`} className="btn btn-quiet"><ArrowLeft size={14}/> Session &amp; Branch Test</Link><Link href={`/sessions/${project.source_session_id}/call`} className="btn btn-quiet"><Video size={14}/> Call notes</Link></div></div><div className="project-progress-orb"><span className="project-progress-ring"><strong>{tasks.length ? Math.round(completedCount / tasks.length * 100) : 0}%</strong><small>complete</small></span><span>{completedCount} of {tasks.length} tasks done</span></div></section>

      {!checkedInToday && <section className="daily-checkin"><span className="daily-checkin-icon"><Activity size={17}/></span><div><strong>What moved forward today?</strong><p>A quick check-in gives Tina enough context to keep the team’s project picture current.</p></div><button className="btn btn-primary btn-small" onClick={() => { setDockOpen(true); window.setTimeout(() => document.getElementById("tina-message")?.focus(), 50); }}>Share today’s update <ArrowRight size={13}/></button></section>}

      <div className="project-grid">
        <section className="card project-tasks-panel"><div className="project-section-heading"><div><span className="eyebrow"><span className="eyebrow-dot"/> Shared responsibilities</span><h2 className="display">The work list</h2><p>Each task stays a draft until its owner confirms or corrects it.</p></div><span className="session-count"><CheckCircle2 size={14}/>{completedCount}/{tasks.length}</span></div>
          {tasks.length === 0 ? <div className="project-empty"><span className="empty-orb"><Sparkles size={20}/></span><strong>Tina is still preparing the task list</strong><span>Her notes will appear here after the call review is saved.</span><Link href={`/sessions/${project.source_session_id}/call`} className="btn btn-soft btn-small">View call review <ArrowRight size={12}/></Link></div> : <div className="project-task-list">{tasks.map((task) => <article className={`project-task ${task.status === "done" ? "is-done" : ""}`} key={task.id}><div className="project-task-top"><span className={`task-state-icon ${task.status}`}><Check size={15}/></span><div className="project-task-owner"><strong>{task.owner_name}</strong>{task.due_text && <span><Clock3 size={11}/>{task.due_text}</span>}</div><span className={`status-pill ${task.review_state === "unconfirmed" ? "amber" : task.status === "done" ? "green" : task.status === "blocked" ? "coral" : "purple"}`}>{task.review_state === "unconfirmed" ? "Needs confirmation" : statusLabel[task.status]}</span></div><p className="project-task-text">{task.task}</p>{task.evidence && <blockquote className="project-task-evidence">“{task.evidence}” <small>From the call · {task.certainty === "explicit" ? "said clearly" : task.certainty === "inferred" ? "Tina inferred" : "unclear"}</small></blockquote>}
              <div className="project-task-actions">{task.review_state === "unconfirmed" && <>{task.owner_user_id === userId && <button className="btn btn-primary btn-small" disabled={taskBusy === task.id} onClick={() => void updateTask(task, "confirm")}><Check size={13}/> Confirm this is mine</button>}{!task.owner_user_id && <button className="btn btn-primary btn-small" disabled={taskBusy === task.id} onClick={() => void updateTask(task, "claim")}><Check size={13}/> I’ll take this</button>}<Link className="btn btn-quiet btn-small" href={`/sessions/${project.source_session_id}/call`}>Correct in call review</Link></>}{task.review_state !== "unconfirmed" && <><span className="project-reviewed"><CheckCircle2 size={13}/> {task.review_state === "corrected" ? "Corrected by the team" : "Owner confirmed"}</span><label className="project-status-select"><span className="sr-only">Progress for {task.task}</span><select value={task.status} disabled={taskBusy === task.id} onChange={(event) => void updateTask(task, "status", event.target.value as ProjectTask["status"])}><option value="open">To do</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="done">Done</option></select></label></>}</div>
            </article>)}</div>}
          {unconfirmed > 0 && <div className="project-unconfirmed-note"><CircleHelp size={14}/>{unconfirmed} {unconfirmed === 1 ? "task still needs" : "tasks still need"} a human confirmation.</div>}
        </section>

        <aside className="project-side-column"><section className="card project-call-summary"><div className="project-mini-heading"><span className="project-mini-icon"><Sparkles size={15}/></span><span><strong>Tina’s call readback</strong><small>AI organized · team-owned</small></span></div><p>{project.call_summary || "The team finished its call. Tina is still preparing a grounded summary from what she heard."}</p>{project.open_questions?.length > 0 && <div className="project-open-questions"><strong>Worth clarifying</strong>{project.open_questions.slice(0, 4).map((question, index) => <span key={index}><CircleHelp size={12}/>{question}</span>)}</div>}</section>
          <section className="card project-activity-panel"><div className="project-section-heading compact-heading"><div><span className="eyebrow"><Activity size={13}/> Shared progress</span><h2 className="display">Team updates</h2></div><span className="session-count">{updates.length}</span></div>{updates.length ? <div className="project-update-list">{updates.slice(0, 12).map((update) => <article className={`project-update update-${update.progress_state}`} key={update.id}><div className="project-update-top"><strong>{update.author_name}</strong><span className={`status-pill ${update.progress_state === "blocked" || update.progress_state === "at_risk" ? "coral" : update.progress_state === "complete" ? "green" : "purple"}`}>{progressLabel[update.progress_state] ?? update.progress_state}</span></div><p>{update.tina_rewrite}</p>{update.risk_note && <small>{update.risk_note}</small>}<time>{dateLabel(update.created_at)}</time></article>)}</div> : <div className="project-empty compact"><Activity size={19}/><strong>No updates yet</strong><span>Share your first check-in with Tina.</span></div>}</section></aside>
      </div>
      <footer className="project-footer"><span><ShieldCheck size={14}/> Tina organizes what the team says. People confirm tasks and own the decisions.</span><Link href={`/sessions/${project.source_session_id}`}>Open original session <ArrowRight size={12}/></Link></footer>
    </main>

    {dockOpen && <aside className="tina-dock" aria-label={`Tina assistant for ${project.title}`}><header className="tina-dock-header"><span className="tina-dock-avatar"><Sparkles size={16}/></span><span><strong>Executive Assistant Tina</strong><small>Active project · {project.title}</small></span><button className="icon-btn" aria-label="Close Tina assistant" onClick={() => setDockOpen(false)}>×</button></header><div className="tina-dock-messages" aria-live="polite">{messages.length ? messages.slice(-16).map((item) => <div className={`tina-message ${item.role}`} key={item.id}><span>{item.role === "tina" ? "Tina" : item.author_name}</span><p>{item.content}</p></div>) : <div className="tina-dock-welcome"><span className="tina-welcome-orb"><Sparkles size={20}/></span><strong>What should I know about today?</strong><p>Tell me what changed, what’s stuck, or ask about this project. Tina uses this project’s shared details and your current message.</p></div>}</div><form className="tina-dock-form" onSubmit={sendTina}><label htmlFor="tina-message" className="sr-only">Message Tina or share project progress</label><textarea id="tina-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={1600} placeholder="Share progress or ask Tina…" disabled={sending}/><button className="btn btn-primary" aria-label="Send to Tina" disabled={sending || !message.trim()}>{sending ? <LoaderCircle size={15} className="spinner"/> : <Send size={15}/>}</button></form><div className="tina-dock-foot"><ShieldCheck size={12}/> Tina only shares an update when your message describes real progress.</div></aside>}
    {!dockOpen && <button className="tina-launcher" onClick={() => setDockOpen(true)} aria-label="Open Tina project assistant"><span className="tina-launcher-icon"><Sparkles size={18}/></span><span><strong>Tina</strong><small>Project assistant</small></span><MessageCircle size={17}/></button>}
  </div>;
}
