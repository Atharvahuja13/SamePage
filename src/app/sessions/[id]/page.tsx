"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronRight, CircleHelp, ClipboardCheck,
  Copy, FileText, GitBranch, Link2, LoaderCircle, LockKeyhole, MessageCircle, MessageCircleQuestion, PhoneCall, Plus, RefreshCw, ShieldCheck,
  Sparkles, Users, Video, X,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";
import { openWorkspaceGuide } from "@/components/workspace-guide";
import type { AgreementBody, BranchTestResult, NormalizedIntent, ParticipantPlan, SessionPhase, StructuredField } from "@/lib/types";

type DbSession = { id: string; owner_id: string; title: string; project_brief: string; phase: SessionPhase; kickoff_status: string; created_at: string; updated_at: string };
type Member = { user_id: string; display_name: string; role: string; joined_at: string };
type SessionInvite = { id: string; invited_name: string; status: string; created_at: string };
type SubmissionStatus = { user_id: string; display_name: string; has_submitted: boolean };
type Resolution = { id: string; finding_key: string; answer: string; state: "resolved" | "dismissed"; resolved_by: string; event_order: number };
type AgreementVersion = { id: string; version: number; body: AgreementBody; model: string; created_at: string };
type Approval = { user_id: string; approved: boolean; note: string; responded_at: string; event_order: number };
type AnalysisRow = { id: string; result: BranchTestResult; model: string; created_at: string };
type RecentCall = { id: string; status: "active" | "ended" | "failed"; created_at: string };

const blankPlan = { deliverable: "", approach: "", dependencies: "", assumptions: "", exclusions: "", acceptance_criteria: "", deadline: "" };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
const avatarClass = (index: number) => ["", "green", "coral", "gold", "slate", ""][index % 6];

function authHeaders(accessToken: string) { return { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` }; }
function textList(value: string) { return value.split("\n").map((line) => line.trim()).filter(Boolean); }
function agreementText(body: AgreementBody) {
  const section = (title: string, values: string[]) => values.length ? `\n## ${title}\n${values.map((value) => `- ${value}`).join("\n")}\n` : "";
  return `# Shared agreement\n\n${body.objective}\n\n## Primary deliverable\n${body.primaryDeliverable}\n${section("Requirements", body.requirements)}${section("Exclusions", body.exclusions)}${section("Responsibilities", body.responsibilities)}${section("Dependencies", body.dependencies)}${section("Deadlines", body.deadlines)}${section("Acceptance criteria", body.acceptanceCriteria)}${section("Open questions", body.openQuestions)}`;
}

export default function SessionPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const sessionId = typeof params.id === "string" ? params.id : "";
  const client = getSupabaseBrowserClient();
  const [userId, setUserId] = useState("");
  const [session, setSession] = useState<DbSession | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [pendingMembers, setPendingMembers] = useState<SessionInvite[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionStatus[]>([]);
  const [plan, setPlan] = useState({ ...blankPlan });
  const [submitted, setSubmitted] = useState(false);
  const [plans, setPlans] = useState<ParticipantPlan[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisRow | null>(null);
  const [resolutions, setResolutions] = useState<Resolution[]>([]);
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});
  const [agreement, setAgreement] = useState<AgreementVersion | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [recentCall, setRecentCall] = useState<RecentCall | null>(null);
  const [projectId, setProjectId] = useState("");
  const [approvalNote, setApprovalNote] = useState("");
  const [editAgreement, setEditAgreement] = useState(false);
  const [agreementDraft, setAgreementDraft] = useState<AgreementBody | null>(null);
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const isHost = Boolean(session && userId && session.owner_id === userId);
  const currentResolution = useMemo(() => new Map(resolutions.map((item) => [item.finding_key, item])), [resolutions]);
  const latestApprovals = useMemo(() => new Map(approvals.map((item) => [item.user_id, item])), [approvals]);
  const actionableFindings = useMemo(() => (analysis?.result.findings ?? []).filter((finding) => finding.classification === "confirmed_contradiction" || finding.classification === "potential_conflict"), [analysis]);
  const unresolvedCount = actionableFindings.filter((finding) => !currentResolution.has(finding.id)).length;
  const currentApproval = latestApprovals.get(userId);
  const approvedCount = [...latestApprovals.values()].filter((approval) => approval.approved).length;
  const everyoneApproved = Boolean(agreement && members.length > 0 && members.every((member) => latestApprovals.get(member.user_id)?.approved));
  const anyoneRequestedChanges = [...latestApprovals.values()].some((approval) => !approval.approved);

  const load = useCallback(async (showLoading = false) => {
    if (!client || !sessionId) { setLoading(false); return; }
    if (showLoading) setLoading(true);
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) { router.replace(`/auth?next=${encodeURIComponent(`/sessions/${sessionId}`)}`); return; }
    setUserId(auth.user.id);
    const { data: sessionData, error: sessionError } = await client.from("sessions").select("id,owner_id,title,project_brief,phase,kickoff_status,created_at,updated_at").eq("id", sessionId).maybeSingle();
    if (sessionError || !sessionData) {
      setError(sessionError?.message ?? "This session was not found or you do not have access."); setLoading(false); return;
    }
    setSession(sessionData as DbSession);
    const [memberResult, statusResult, ownPlanResult, callResult, inviteResult, projectResult] = await Promise.all([
      client.from("session_members").select("user_id,display_name,role,joined_at").eq("session_id", sessionId).order("joined_at"),
      client.rpc("submission_status", { p_session_id: sessionId }),
      client.from("intentions").select("deliverable,approach,dependencies,assumptions,exclusions,acceptance_criteria,deadline").eq("session_id", sessionId).eq("user_id", auth.user.id).maybeSingle(),
      client.from("call_sessions").select("id,status,created_at").eq("session_id", sessionId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      client.from("session_invites").select("id,invited_name,status,created_at").eq("session_id", sessionId).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("projects").select("id").eq("source_session_id", sessionId).maybeSingle(),
    ]);
    if (memberResult.error) setError(memberResult.error.message); else setMembers((memberResult.data ?? []) as Member[]);
    if (statusResult.error) setError(statusResult.error.message); else setSubmissions((statusResult.data ?? []) as SubmissionStatus[]);
    if (ownPlanResult.error) setError(ownPlanResult.error.message);
    if (callResult.error) setError(callResult.error.message); else setRecentCall((callResult.data as RecentCall | null) ?? null);
    if (!inviteResult.error) setPendingMembers((inviteResult.data ?? []) as SessionInvite[]);
    if (!projectResult.error && projectResult.data?.id) setProjectId(projectResult.data.id);
    if (ownPlanResult.data) {
      setPlan({ ...blankPlan, ...ownPlanResult.data }); setSubmitted(true);
    }

    if (sessionData.phase !== "collecting") {
      const [analysisResult, planResult, resolutionResult, agreementResult] = await Promise.all([
        client.from("analysis_runs").select("id,result,model,created_at").eq("session_id", sessionId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        client.from("intentions").select("user_id,deliverable,approach,dependencies,assumptions,exclusions,acceptance_criteria,deadline").eq("session_id", sessionId),
        client.from("conflict_resolutions").select("id,finding_key,answer,state,resolved_by,event_order").eq("session_id", sessionId).order("event_order"),
        client.from("agreement_versions").select("id,version,body,model,created_at").eq("session_id", sessionId).order("version", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (analysisResult.error) setError(analysisResult.error.message); else setAnalysis((analysisResult.data as AnalysisRow | null) ?? null);
      if (resolutionResult.error) setError(resolutionResult.error.message); else setResolutions((resolutionResult.data ?? []) as Resolution[]);
      if (planResult.error) setError(planResult.error.message);
      else setPlans((planResult.data ?? []).map((row) => ({
        userId: row.user_id,
        displayName: (memberResult.data ?? []).find((member) => member.user_id === row.user_id)?.display_name ?? "Teammate",
        deliverable: row.deliverable,
        approach: row.approach,
        dependencies: row.dependencies,
        assumptions: row.assumptions,
        exclusions: row.exclusions,
        acceptanceCriteria: row.acceptance_criteria,
        deadline: row.deadline,
      })));
      if (agreementResult.error) setError(agreementResult.error.message);
      const currentAgreement = (agreementResult.data as AgreementVersion | null) ?? null;
      setAgreement(currentAgreement);
      if (currentAgreement) {
        const { data: approvalData, error: approvalError } = await client.from("agreement_approvals").select("user_id,approved,note,responded_at,event_order").eq("agreement_version_id", currentAgreement.id).order("event_order");
        if (approvalError) setError(approvalError.message); else setApprovals((approvalData ?? []) as Approval[]);
        setAgreementDraft((previous) => previous && editAgreement ? previous : currentAgreement.body);
      } else { setApprovals([]); setAgreementDraft(null); }
    } else {
      setAnalysis(null); setPlans([]); setResolutions([]); setAgreement(null); setApprovals([]);
    }
    setLoading(false);
  }, [client, sessionId, router, editAgreement]);

  useEffect(() => { void load(true); }, [load]);
  useEffect(() => {
    if (!client || !sessionId) return;
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 8000);
    const onFocus = () => { void load(); };
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", onFocus); };
  }, [client, sessionId, load]);

  async function savePlan(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    if (!client) return;
    if (plan.deliverable.trim().length < 8) { setError("Add a little more detail about what you plan to deliver."); return; }
    setBusy("plan");
    const { data: auth } = await client.auth.getSession();
    const { error: saveError } = await client.from("intentions").upsert({
      session_id: sessionId, user_id: userId,
      deliverable: plan.deliverable.trim(), approach: plan.approach.trim(), dependencies: plan.dependencies.trim(),
      assumptions: plan.assumptions.trim(), exclusions: plan.exclusions.trim(), acceptance_criteria: plan.acceptance_criteria.trim(), deadline: plan.deadline.trim(),
    }, { onConflict: "session_id,user_id" });
    if (saveError) setError(`Your plan was not submitted: ${saveError.message}`);
    else { setSubmitted(true); setNotice("Your intention is saved privately. Teammates can’t read it until Branch Test starts."); await load(); }
    setBusy("");
    void auth;
  }

  async function runBranchTest() {
    setError(""); setNotice(""); setBusy("analysis");
    const { data: auth } = await client!.auth.getSession();
    const token = auth.session?.access_token;
    if (!token) { setError("Your sign-in expired. Sign in again before running Branch Test."); setBusy(""); return; }
    try {
      const response = await fetch("/api/branch-test", { method: "POST", headers: authHeaders(token), body: JSON.stringify({ sessionId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Branch Test could not be completed.");
      setNotice("Branch Test is saved. The team can now review the compared plans.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Branch Test failed. Your submitted plans are preserved."); }
    finally { setBusy(""); await load(true); }
  }

  async function openTeamCall(forceNew = false) {
    if (!client) return;
    setError(""); setNotice(""); setBusy("call");
    const { data: authState } = await client.auth.getSession();
    const token = authState.session?.access_token;
    if (!token) { setError("Your sign-in expired. Sign in again before joining the call."); setBusy(""); return; }
    try {
      let callId = recentCall?.id;
      if (forceNew || (recentCall?.status !== "active" && recentCall?.status !== "ended")) {
        const response = await fetch("/api/calls", { method: "POST", headers: authHeaders(token), body: JSON.stringify({ sessionId }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "The team call could not be started.");
        callId = result.callId;
      }
      if (!callId) throw new Error("The team call could not be found.");
      router.push(`/sessions/${sessionId}/call?callId=${encodeURIComponent(callId)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The team call could not be opened.");
      setBusy("");
    }
  }

  async function recoverStalledAnalysis() {
    if (!client || !window.confirm("Return this session to plan collection? Submitted plans will stay saved; only the current analysis lock will be cleared.")) return;
    setBusy("recover"); setError(""); setNotice("");
    const { error: rpcError } = await client.rpc("abort_branch_test", { p_session_id: sessionId });
    if (rpcError) setError(`Could not recover Branch Test: ${rpcError.message}`);
    else { setNotice("The analysis lock was cleared. Everyone’s submitted plans are still saved."); await load(true); }
    setBusy("");
  }

  async function rotateInvite() {
    if (!client) return;
    setError(""); setBusy("invite");
    const { data, error: rpcError } = await client.rpc("rotate_session_invite", { p_session_id: sessionId });
    if (rpcError || typeof data !== "string") setError(rpcError?.message ?? "An invitation could not be created.");
    else setInviteUrl(`${window.location.origin}/join/${data}`);
    setBusy("");
  }

  async function copyInvite() {
    try { await navigator.clipboard.writeText(inviteUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setError("Copy was blocked by the browser. Select the invitation link and copy it manually."); }
  }

  async function recordResolution(findingId: string, state: "resolved" | "dismissed") {
    if (!client || !analysis) return;
    setError(""); setNotice("");
    const answer = (resolutionDrafts[findingId] ?? currentResolution.get(findingId)?.answer ?? "").trim();
    if (answer.length < 8) { setError(state === "dismissed" ? "Add a short reason before dismissing a finding." : "Write the decision the team reached before marking this resolved."); return; }
    setBusy(`resolve-${findingId}`);
    const { error: saveError } = await client.from("conflict_resolutions").insert({
      session_id: sessionId, analysis_run_id: analysis.id, finding_key: findingId, answer, state, resolved_by: userId,
    });
    if (saveError) setError(`The clarification was not saved: ${saveError.message}`);
    else { setNotice(state === "resolved" ? "The team’s decision is recorded." : "The finding is dismissed with a reason."); await load(); }
    setBusy("");
  }

  async function createAgreement() {
    if (!client) return;
    setError(""); setNotice(""); setBusy("agreement");
    const { data: auth } = await client.auth.getSession();
    const token = auth.session?.access_token;
    if (!token) { setError("Your sign-in expired. Sign in again."); setBusy(""); return; }
    try {
      const response = await fetch("/api/agreement", { method: "POST", headers: authHeaders(token), body: JSON.stringify({ sessionId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The agreement could not be prepared.");
      setNotice("Agreement version 1 is saved and ready for individual review.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The agreement could not be prepared."); }
    finally { setBusy(""); await load(true); }
  }

  async function saveAgreementRevision() {
    if (!client || !agreementDraft) return;
    setError(""); setNotice(""); setBusy("agreement-save");
    const { data: auth } = await client.auth.getSession();
    const token = auth.session?.access_token;
    if (!token) { setError("Your sign-in expired. Sign in again."); setBusy(""); return; }
    try {
      const response = await fetch("/api/agreement/revise", { method: "PATCH", headers: authHeaders(token), body: JSON.stringify({ sessionId, body: agreementDraft }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The new version could not be saved.");
      setEditAgreement(false); setNotice(`Version ${result.agreement.version} is saved. Everyone needs to review this exact version.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The revision was not saved."); }
    finally { setBusy(""); await load(true); }
  }

  async function recordApproval(approved: boolean) {
    if (!client || !agreement) return;
    setError(""); setNotice(""); setBusy("approval");
    const note = approvalNote.trim();
    if (!approved && note.length < 8) { setError("Explain what should change before requesting edits."); setBusy(""); return; }
    const { error: saveError } = await client.from("agreement_approvals").insert({
      agreement_version_id: agreement.id, user_id: userId, approved, note,
    });
    if (saveError) setError(`Your response was not saved: ${saveError.message}`);
    else { setApprovalNote(""); setNotice(approved ? "Your approval is recorded for this exact version." : "Your change request is recorded. The host can reopen clarification."); await load(); }
    setBusy("");
  }

  async function reopenClarification() {
    if (!client) return;
    setBusy("reopen"); setError("");
    const { error: rpcError } = await client.rpc("reopen_resolution", { p_session_id: sessionId });
    if (rpcError) setError(rpcError.message); else { setNotice("Clarification is open again. Prepare a new agreement version after the change is resolved."); await load(); }
    setBusy("");
  }

  async function copyReceipt() {
    if (!agreement) return;
    try { await navigator.clipboard.writeText(`${agreementText(agreement.body)}\n\nVersion ${agreement.version} · ${everyoneApproved ? "Approved by every participant" : "Approval pending"}`); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setError("Copy was blocked by the browser. Try selecting the agreement text."); }
  }

  if (loading) return <div className="app-shell"><div className="loading-card"><LoaderCircle size={18} className="spinner"/> Loading your team session…</div></div>;
  if (!session) return <div className="app-shell"><main className="app-main"><Link href="/dashboard" className="breadcrumb"><ArrowLeft size={13}/> Dashboard</Link><div className="inline-error" role="alert">{error || "This session is not available to your account."}</div></main></div>;
  const submittedCount = submissions.filter((item) => item.has_submitted).length;
  const memberCount = members.length;
  const canRun = isHost && session.phase === "collecting" && submittedCount === memberCount && memberCount >= 2;
  const resolutionsComplete = unresolvedCount === 0;

  return <div className="app-shell">
    <header className="app-header"><div className="app-header-inner"><Brand href="/dashboard"/><div className="row"><button type="button" className="topbar-help" onClick={openWorkspaceGuide} aria-label="Open the SamePage guide"><CircleHelp size={18}/></button><span className="status-pill purple">{session.phase === "collecting" ? "Plan collection" : session.phase === "analyzing" ? "Branch Test running" : session.phase === "resolving" ? "Clarification" : "Agreement review"}</span><Link className="btn btn-quiet btn-small" href="/dashboard">Dashboard</Link></div></div></header>
    <main className="app-main">
      <div className="breadcrumb"><Link href="/dashboard" className="row" style={{gap:6}}><ArrowLeft size={13}/> Your sessions</Link><ChevronRight size={13}/><span>{session.title}</span></div>
      {error && <div className="inline-error" role="alert" style={{marginBottom:15}}>{error}</div>}
      {notice && <div className="inline-success" role="status" style={{marginBottom:15}}>{notice}</div>}
      {projectId && <div className="session-project-link"><span className="project-mini-icon"><Sparkles size={15}/></span><div><strong>This kickoff is now a project</strong><small>Review the task list and keep the team’s progress together.</small></div><Link href={`/projects/${projectId}`} className="btn btn-primary btn-small">Open project <ArrowRight size={13}/></Link></div>}
      <div className="app-title-row"><div><span className="eyebrow"><span className="eyebrow-dot"/> Team session</span><h1 className="page-title display" style={{marginTop:10}}>{session.title}</h1><p className="page-subtitle">{session.project_brief || "No shared brief was added. The team can still compare its individual plans."}</p></div><span className={`status-pill ${session.phase === "approving" && everyoneApproved ? "green" : session.phase === "resolving" ? "amber" : "purple"}`}>{session.phase === "approving" && everyoneApproved ? "Receipt approved" : session.phase}</span></div>

      <div className="row" style={{justifyContent:"flex-end",marginTop:-10,marginBottom:16}}>
        <Link className="btn btn-primary btn-small" href={"/sessions/" + sessionId + "/chat"}><MessageCircle size={14}/> Open group chat <ArrowRight size={13}/></Link>
      </div>
      <div className="agreement-grid" style={{gridTemplateColumns:".8fr 1fr",marginBottom:20}}>
        <section className="card card-pad">
          <div className="row between"><div className="card-title"><span className="card-title-icon"><Users size={15}/></span> The team</div><span className="status-pill">{memberCount} / 6</span></div>
          <div className="member-list" style={{marginTop:10}}>{members.map((member,index) => <div className="member-row" key={member.user_id}><span className={`avatar ${avatarClass(index)}`}>{initials(member.display_name)}</span><span style={{flex:1}}><strong style={{fontSize:12}}>{member.display_name}{member.user_id === userId ? " · you" : ""}</strong><span className="muted micro" style={{display:"block",marginTop:3}}>{member.role === "owner" ? "Session host" : "Teammate"}</span></span>{session.phase === "collecting" && <span className={`status-pill ${submissions.find((item) => item.user_id === member.user_id)?.has_submitted ? "green" : ""}`}>{submissions.find((item) => item.user_id === member.user_id)?.has_submitted ? "Submitted" : "Writing"}</span>}</div>)}</div>
          {pendingMembers.length > 0 && <div className="session-invited-list"><strong>Invitations sent</strong>{pendingMembers.map((invite) => <div key={invite.id}><span className="session-invite-avatar">{initials(invite.invited_name)}</span><span>{invite.invited_name}<small>Waiting to accept</small></span><span className="status-pill amber">Invited</span></div>)}</div>}
          {isHost && session.phase === "collecting" && <div style={{marginTop:19}}>
            {inviteUrl ? <><div className="section-label" style={{marginBottom:8}}>Private invitation link</div><div className="copy-row"><input className="input" readOnly aria-label="Invitation link" value={inviteUrl}/><button className="btn btn-quiet btn-small" onClick={copyInvite}>{copied ? <Check size={13}/> : <Copy size={13}/>} {copied ? "Copied" : "Copy"}</button></div><div className="helper" style={{marginTop:7}}>Creating another link invalidates this one. Share it only with your team.</div></> : <button className="btn btn-quiet btn-small" onClick={rotateInvite} disabled={busy === "invite"}>{busy === "invite" ? <LoaderCircle className="spinner" size={13}/> : <Plus size={13}/>} Create invitation link</button>}
          </div>}
        </section>
        <section className="card card-pad">
          <div className="card-title"><span className="card-title-icon"><LockKeyhole size={15}/></span> Independent intentions</div>
          <p className="muted small" style={{lineHeight:1.65,margin:"10px 0 14px 41px"}}>Every teammate writes their own plan. No one can read another person’s submission until Branch Test is run.</p>
          <div className="row between"><span className="small muted">Plans submitted</span><strong style={{fontSize:13}}>{submittedCount} of {memberCount}</strong></div>
          <div className="progress-track" style={{marginTop:10}}><div className="progress-fill" style={{width:memberCount ? `${Math.min(100, submittedCount / memberCount * 100)}%` : "0%"}}/></div>
          {session.phase === "collecting" && <div className="notice notice-purple" style={{marginTop:16}}><ShieldCheck size={15}/><span>Your private answer is hidden from teammates until the host runs Branch Test. At that point, the submitted plans and project brief are sent to Google Gemini to structure and compare them; the evidence-backed result is then shared with the team.</span></div>}
        </section>
      </div>

      <section className="call-launch-card" aria-label="Team video call">
        <div className="call-launch-icon"><Video size={19}/></div>
        <div className="call-launch-copy">
          <div className="row" style={{gap:8,flexWrap:"wrap"}}><h2>Talk it through with Tina</h2>{recentCall?.status === "active" && <span className="status-pill green"><span className="call-live-dot"/> Live now</span>}</div>
          <p>Open a private team video room. Executive Assistant Tina can answer when called, check unclear ownership, and prepare a draft your team reviews afterward.</p>
          <span className="call-launch-privacy"><ShieldCheck size={13}/> No call recording or saved transcript. Task notes stay unconfirmed until reviewed.</span>
        </div>
        <div className="call-launch-actions">
        <button className="btn btn-primary call-launch-button" onClick={() => void openTeamCall()} disabled={busy === "call" || members.length < 2}>
          {busy === "call" ? <LoaderCircle size={15} className="spinner"/> : recentCall?.status === "active" ? <PhoneCall size={15}/> : recentCall?.status === "ended" ? <FileText size={15}/> : <Video size={15}/>}
          {busy === "call" ? "Opening…" : recentCall?.status === "active" ? "Join live call" : recentCall?.status === "ended" ? "Review Tina’s notes" : "Start a team call"}
          {busy !== "call" && <ArrowRight size={14}/>}
        </button>
        {recentCall?.status === "ended" && <button className="btn btn-quiet btn-small call-next-button" onClick={() => void openTeamCall(true)} disabled={busy === "call" || members.length < 2}>{busy === "call" ? <LoaderCircle size={13} className="spinner"/> : <Video size={13}/>} Start another call</button>}
        </div>
        {members.length < 2 && <div className="call-launch-foot">Your teammate cards become call participants after they accept. Connect with people in <Link href="/people">People</Link> if they don’t have an invite yet.</div>}
      </section>

      {session.phase === "collecting" && <section className="card card-pad" style={{marginBottom:20}}>
        <div className="row between" style={{alignItems:"flex-start"}}><div><div className="card-title"><span className="card-title-icon"><FileText size={15}/></span>Your intention</div><p className="muted small" style={{margin:"8px 0 0 41px",lineHeight:1.6}}>Write what you personally plan to make and what you expect from the project.</p></div>{submitted && <span className="status-pill green"><Check size={12}/> Private plan submitted</span>}</div>
        <form className="stack" onSubmit={savePlan} style={{marginTop:20}}>
          <div className="form-grid">
            <div className="field full"><label htmlFor="deliverable">What are you going to deliver? <span>required</span></label><textarea id="deliverable" className="textarea" required minLength={8} maxLength={2000} placeholder="Describe the thing you expect to create or accomplish." value={plan.deliverable} onChange={(e) => setPlan({...plan,deliverable:e.target.value})}/></div>
            <div className="field full"><label htmlFor="approach">How do you expect it to work?</label><textarea id="approach" className="textarea" maxLength={3000} placeholder="Technical approach, key behavior, or how a user will interact with it." value={plan.approach} onChange={(e) => setPlan({...plan,approach:e.target.value})}/></div>
            <div className="field"><label htmlFor="dependencies">What do you need from a teammate?</label><textarea id="dependencies" className="textarea" maxLength={1500} placeholder="An API, design, review, data, or nothing yet." value={plan.dependencies} onChange={(e) => setPlan({...plan,dependencies:e.target.value})}/></div>
            <div className="field"><label htmlFor="assumptions">What are you assuming?</label><textarea id="assumptions" className="textarea" maxLength={1500} placeholder="Important choices you think are already settled." value={plan.assumptions} onChange={(e) => setPlan({...plan,assumptions:e.target.value})}/></div>
            <div className="field"><label htmlFor="exclusions">What should it not include?</label><textarea id="exclusions" className="textarea" maxLength={1500} placeholder="Explicit exclusions or must-not-have items." value={plan.exclusions} onChange={(e) => setPlan({...plan,exclusions:e.target.value})}/></div>
            <div className="field"><label htmlFor="criteria">How will you know it is finished?</label><textarea id="criteria" className="textarea" maxLength={1500} placeholder="Expected outputs or acceptance criteria." value={plan.acceptance_criteria} onChange={(e) => setPlan({...plan,acceptance_criteria:e.target.value})}/></div>
            <div className="field full"><label htmlFor="deadline">Deadline or milestone <span>optional</span></label><input id="deadline" className="input" maxLength={200} placeholder="e.g. ready before the review meeting" value={plan.deadline} onChange={(e) => setPlan({...plan,deadline:e.target.value})}/></div>
          </div>
          <div className="row between" style={{flexWrap:"wrap"}}><span className="helper">Your plan is saved to your account and stays private during collection. You can submit an update before Branch Test starts.</span><button className="btn btn-primary" disabled={busy === "plan" || session.phase !== "collecting"}>{busy === "plan" ? <><LoaderCircle className="spinner" size={14}/> Saving…</> : <>{submitted ? "Update private plan" : "Submit private plan"} <ArrowRight size={14}/></>}</button></div>
        </form>
      </section>}

      {session.phase === "collecting" && <section className="card card-pad">
        <div className="row between" style={{flexWrap:"wrap",gap:15}}><div><div className="card-title"><span className="card-title-icon"><GitBranch size={15}/></span> Run Branch Test</div><p className="muted small" style={{margin:"8px 0 0 41px",lineHeight:1.6}}>The host reveals all submitted plans and runs evidence-linked AI analysis. This cannot be undone.</p></div><button className="btn btn-primary" onClick={runBranchTest} disabled={!canRun || busy === "analysis"}>{busy === "analysis" ? <><LoaderCircle size={15} className="spinner"/> Comparing plans…</> : <>Run Branch Test <ArrowRight size={14}/></>}</button></div>
        {memberCount < 2 && <div className="inline-error" style={{marginTop:16}}>Invite at least one teammate before starting. A Branch Test needs 2–6 participants.</div>}
        {memberCount >= 2 && submittedCount !== memberCount && <div className="helper" style={{margin:"13px 0 0 41px"}}>Waiting on {memberCount - submittedCount} {memberCount - submittedCount === 1 ? "plan" : "plans"}. The test becomes available when every teammate submits.</div>}
      </section>}

      {session.phase === "analyzing" && <div className="card loading-card"><Sparkles size={20} className="spinner" style={{color:"var(--purple)"}}/><h3 style={{color:"var(--ink)",margin:"13px 0 7px"}}>Comparing the team’s plans</h3><p style={{margin:0}}>{Date.now() - Date.parse(session.updated_at) > 90_000 ? "This analysis has stopped responding. Your plans are still saved; the host can clear the stalled run and try again." : "Your submitted plans are saved. SamePage is structuring intentions and checking evidence."}</p><div className="row" style={{justifyContent:"center",marginTop:17,flexWrap:"wrap"}}><button className="btn btn-quiet btn-small" onClick={() => void load(true)}><RefreshCw size={13}/> Refresh status</button>{isHost && <button className="btn btn-danger btn-small" onClick={recoverStalledAnalysis} disabled={busy==="recover"}>{busy==="recover"?<LoaderCircle size={13} className="spinner"/>:<X size={13}/>} Reset if analysis failed</button>}</div></div>}

      {session.phase !== "collecting" && session.phase !== "analyzing" && analysis && <>
        <section className="question-card" style={{marginBottom:19}}>
          <span className="section-label">The first question to answer</span>
          <h2>{analysis.result.priorityQuestion}</h2>
          <p>{analysis.result.otherOpenQuestions > 0 ? `This question targets the highest-priority finding. ${analysis.result.otherOpenQuestions} other ${analysis.result.otherOpenQuestions === 1 ? "finding still needs" : "findings still need"} its own decision.` : "Selected from evidence-supported findings using severity, foundational scope, and downstream dependency rules."}</p>
        </section>
        <div className="app-title-row" style={{marginBottom:16}}><div><span className="eyebrow"><span className="eyebrow-dot"/> The branch test</span><h2 className="display" style={{fontSize:26,margin:"9px 0 0"}}>Where execution paths diverge</h2></div><span className="status-pill purple">{analysis.result.model} · {analysis.result.method === "gemini+deterministic-validation" ? "Gemini + rules" : analysis.result.method}</span></div>
        <div className="notice notice-amber" style={{marginBottom:18}}><CircleHelp size={15}/><span>These are plausible paths from what people wrote, not a prediction. A human decides whether each difference matters.</span></div>

        <div className="stack" style={{marginBottom:23}}>
          {analysis.result.findings.map((finding) => {
            const resolution = currentResolution.get(finding.id);
            const kind = finding.classification;
            const actionable = kind === "confirmed_contradiction" || kind === "potential_conflict";
            return <article key={finding.id} className={`finding ${kind === "compatible" ? "compatible" : ""}`}>
              <div className="finding-top"><span className="finding-icon">{kind === "compatible" ? <CheckCircle2 size={16}/> : kind === "insufficient_information" ? <CircleHelp size={16}/> : <AlertCircle size={16}/>}</span><div style={{flex:1}}><div className="row between" style={{alignItems:"flex-start",gap:8}}><div><h3 className="finding-title">{finding.title}</h3><div className="finding-description">{finding.whyItMatters}</div></div><span className={`status-pill ${kind === "confirmed_contradiction" ? "coral" : kind === "potential_conflict" ? "amber" : kind === "compatible" ? "green" : ""}`}>{kind === "confirmed_contradiction" ? "Confirmed contradiction" : kind === "potential_conflict" ? "Potential conflict" : kind === "compatible" ? "Compatible" : "Insufficient information"}</span></div></div></div>
              <div className="evidence-grid">{finding.evidence.map((item,index) => <blockquote className="evidence-quote" key={`${finding.id}-${index}`}>“{item.excerpt}”<span className="evidence-by">{members.find((member) => member.user_id === item.userId)?.display_name ?? "Participant"}</span></blockquote>)}</div>
              {actionable && <div className="finding-bottom">
                {resolution ? <div className={`notice ${resolution.state === "resolved" ? "notice-green" : "notice-amber"}`}><CheckCircle2 size={15}/><span><strong>{resolution.state === "resolved" ? "Team decision recorded" : "Dismissed with reason"}</strong><br/>{resolution.answer}</span></div> : <>
                  <div className="row" style={{marginBottom:8}}><MessageCircleQuestion size={14} color="var(--purple)"/><strong style={{fontSize:11}}>Clarify: {finding.clarification}</strong></div>
                  {isHost ? <><textarea className="textarea" rows={2} placeholder="Record the decision the team made, or explain why this is not a conflict." value={resolutionDrafts[finding.id] ?? ""} onChange={(event) => setResolutionDrafts({...resolutionDrafts,[finding.id]:event.target.value})}/><div className="row" style={{marginTop:9,flexWrap:"wrap"}}><button className="btn btn-primary btn-small" onClick={() => void recordResolution(finding.id,"resolved")} disabled={busy === `resolve-${finding.id}`}><Check size={13}/> Record decision</button><button className="btn btn-quiet btn-small" onClick={() => void recordResolution(finding.id,"dismissed")} disabled={busy === `resolve-${finding.id}`}><X size={13}/> Not a conflict</button></div></> : <p className="helper" style={{margin:0}}>The host is recording the team’s clarification. Nothing is marked resolved until they save the decision.</p>}
                </>}
              </div>}
            </article>;
          })}
        </div>

        <section className="card card-pad" style={{marginBottom:20}}>
          <div className="row between"><div><div className="card-title"><span className="card-title-icon"><Sparkles size={15}/></span> Action Twins</div><p className="muted small" style={{margin:"7px 0 0 41px",lineHeight:1.6}}>Gemini’s structured reading of each intention. Inferred and unknown fields are labeled; none becomes an agreed requirement automatically.</p></div><span className="status-pill purple">AI interpretation</span></div>
          <div className="plan-grid" style={{marginTop:17}}>{analysis.result.intents.map((intent,index)=><IntentCard key={intent.userId} intent={intent} name={members.find((member)=>member.user_id===intent.userId)?.display_name??"Participant"} index={index}/>)}</div>
        </section>

        <section className="card card-pad" style={{marginBottom:20}}>
          <div className="row between"><div><div className="card-title"><span className="card-title-icon"><Users size={15}/></span> Submitted plans</div><p className="muted small" style={{margin:"7px 0 0 41px"}}>Original participant statements remain attached to the comparison.</p></div><span className="status-pill">{plans.length} participants</span></div>
          <div className="plan-grid" style={{marginTop:17}}>
            {plans.map((participant, index) => (
              <article className="plan-card" key={participant.userId}>
                <div className="row">
                  <span className={`avatar ${avatarClass(index)}`}>{initials(participant.displayName)}</span>
                  <div><span className="section-label">Private plan · now shared</span><h3>{participant.displayName}</h3></div>
                </div>
                <p>{participant.deliverable}</p>
                {participant.approach && <><div className="plan-label">Approach</div><p>{participant.approach}</p></>}
                {participant.dependencies && <><div className="plan-label">Needs</div><p>{participant.dependencies}</p></>}
                {participant.assumptions && <><div className="plan-label">Assumptions</div><p>{participant.assumptions}</p></>}
                {participant.exclusions && <><div className="plan-label">Exclusions</div><p>{participant.exclusions}</p></>}
                {participant.acceptanceCriteria && <><div className="plan-label">Finished means</div><p>{participant.acceptanceCriteria}</p></>}
                {participant.deadline && <><div className="plan-label">Deadline</div><p>{participant.deadline}</p></>}
              </article>
            ))}
          </div>
        </section>

        {isHost && session.phase === "resolving" && !agreement && <section className="card card-pad" style={{marginBottom:20}}>
          <div className="row between" style={{flexWrap:"wrap",gap:12}}><div><div className="card-title"><span className="card-title-icon"><ClipboardCheck size={15}/></span> Create the Agreement Receipt</div><p className="muted small" style={{margin:"8px 0 0 41px",lineHeight:1.6}}>{unresolvedCount ? `${unresolvedCount} actionable ${unresolvedCount === 1 ? "finding needs" : "findings need"} an explicit decision first.` : "All actionable findings have a human-recorded resolution or dismissal. Draft the shared version for everyone to review."}</p></div><button className="btn btn-primary" onClick={createAgreement} disabled={!resolutionsComplete || busy === "agreement"}>{busy === "agreement" ? <><LoaderCircle size={14} className="spinner"/> Drafting…</> : <>Prepare receipt <ArrowRight size={14}/></>}</button></div>
          <div className="helper" style={{margin:"13px 0 0 41px"}}>The AI organizes the submitted plans and recorded decisions. The host can edit the draft before it goes to the team.</div>
        </section>}

        {agreement && <section className="agreement-grid" style={{marginBottom:22}}>
          <article className="card receipt">
            <div className="receipt-heading"><span className="brand-mark"><Link2 size={16}/></span><h2 className="display">Agreement Receipt</h2><p>{session.title} · version {agreement.version} · {agreement.model === "human-edited" ? "Human-edited" : agreement.model}</p></div>
            {!editAgreement || !agreementDraft ? <>
              <div className="receipt-section"><h3>Agreed objective</h3><p>{agreement.body.objective}</p></div>
              <div className="receipt-section"><h3>Primary deliverable</h3><p>{agreement.body.primaryDeliverable}</p></div>
              {(["requirements","exclusions","responsibilities","dependencies","deadlines","acceptanceCriteria","openQuestions"] as const).map((key) => {
                const labels = {requirements:"Essential requirements",exclusions:"Explicit exclusions",responsibilities:"Responsibilities",dependencies:"Major dependencies",deadlines:"Agreed deadlines",acceptanceCriteria:"Acceptance criteria",openQuestions:"Open questions"};
                const list = agreement.body[key];
                return list.length ? <div className="receipt-section" key={key}><h3>{labels[key]}</h3><ul>{list.map((value,index) => <li className={key === "openQuestions" ? "receipt-open" : ""} key={`${key}-${index}`}>{value}</li>)}</ul></div> : null;
              })}
              <div className="row" style={{marginTop:20,flexWrap:"wrap"}}><button className="btn btn-quiet btn-small" onClick={copyReceipt}>{copied ? <Check size={13}/> : <Copy size={13}/>} {copied ? "Copied" : "Copy Markdown"}</button>{isHost && <button className="btn btn-soft btn-small" onClick={() => {setAgreementDraft(agreement.body);setEditAgreement(true);}}><FileText size={13}/> Edit and create a new version</button>}</div>
            </> : <div className="stack" style={{marginTop:22}}>
              <div className="notice notice-amber"><AlertCircle size={14}/><span>Saving creates a new immutable version. Every participant must approve that exact version again.</span></div>
              <AgreementEditor value={agreementDraft} onChange={setAgreementDraft}/>
              <div className="row"><button className="btn btn-primary btn-small" onClick={saveAgreementRevision} disabled={busy === "agreement-save"}>{busy === "agreement-save" ? <LoaderCircle size={13} className="spinner"/> : <Check size={13}/>} Save new version</button><button className="btn btn-quiet btn-small" onClick={() => setEditAgreement(false)}>Cancel</button></div>
            </div>}
          </article>
          <aside className="stack">
            <section className="card card-pad">
              <div className="row between"><div className="card-title"><span className="card-title-icon"><ShieldCheck size={15}/></span> Individual review</div><span className={`status-pill ${everyoneApproved ? "green" : "amber"}`}>{approvedCount} / {memberCount} approved</span></div>
              <p className="muted small" style={{lineHeight:1.6,margin:"9px 0 14px 41px"}}>Approvals apply to version {agreement.version} only.</p>
              <div className="member-list">{members.map((member,index) => {const response=latestApprovals.get(member.user_id);return <div className="member-row" key={member.user_id}><span className={`avatar ${avatarClass(index)}`}>{initials(member.display_name)}</span><span style={{flex:1}}><strong style={{fontSize:11}}>{member.display_name}{member.user_id===userId?" · you":""}</strong>{response?.note && <span className="muted micro" style={{display:"block",marginTop:4,lineHeight:1.4}}>{response.note}</span>}</span><span className={`status-pill ${response?.approved ? "green" : response ? "coral" : ""}`}>{response?.approved ? "Approved" : response ? "Changes requested" : "Reviewing"}</span></div>;})}</div>
              {session.phase === "approving" && !currentApproval && <div className="stack" style={{marginTop:17}}><div className="field"><label htmlFor="approval-note">Anything the host should know? <span>required if requesting edits</span></label><textarea id="approval-note" className="textarea" rows={2} maxLength={1000} placeholder="A note is optional when approving." value={approvalNote} onChange={(e)=>setApprovalNote(e.target.value)}/></div><div className="row" style={{flexWrap:"wrap"}}><button className="btn btn-primary btn-small" disabled={busy==="approval"} onClick={()=>void recordApproval(true)}><Check size={13}/> Approve version {agreement.version}</button><button className="btn btn-quiet btn-small" disabled={busy==="approval"} onClick={()=>void recordApproval(false)}><X size={13}/> Request edits</button></div></div>}
              {session.phase === "approving" && currentApproval && <div className={`notice ${currentApproval.approved ? "notice-green" : "notice-coral"}`} style={{marginTop:16}}>{currentApproval.approved ? <CheckCircle2 size={15}/> : <AlertCircle size={15}/>}<span>{currentApproval.approved ? "Your approval is saved for this version." : "Your change request is saved for this version."} You can update your response below if needed.</span></div>}
              {session.phase === "approving" && currentApproval && <div className="stack" style={{marginTop:12}}><textarea className="textarea" rows={2} maxLength={1000} aria-label="Approval note" placeholder="Optional note, or explain requested edits." value={approvalNote} onChange={(e)=>setApprovalNote(e.target.value)}/><div className="row"><button className="btn btn-primary btn-small" onClick={()=>void recordApproval(true)}><Check size={13}/> Approve</button><button className="btn btn-quiet btn-small" onClick={()=>void recordApproval(false)}><X size={13}/> Request edits</button></div></div>}
              {everyoneApproved && <div className="notice notice-green" style={{marginTop:16}}><CheckCircle2 size={16}/><span><strong>Everyone approved version {agreement.version}.</strong><br/>This status comes from an individual approval record for each current participant.</span></div>}
              {isHost && anyoneRequestedChanges && session.phase === "approving" && <button className="btn btn-danger btn-small" style={{marginTop:15}} onClick={reopenClarification} disabled={busy==="reopen"}>{busy==="reopen"?<LoaderCircle size={13} className="spinner"/>:<RefreshCw size={13}/>} Reopen clarification</button>}
            </section>
            <section className="card card-pad"><div className="card-title"><span className="card-title-icon"><Sparkles size={15}/></span> How to read this receipt</div><p className="muted small" style={{lineHeight:1.7,margin:"11px 0 0 41px"}}>The receipt captures what people wrote and what the team decided. Open questions stay visible. SamePage does not turn an inference into a commitment or approve on someone’s behalf.</p></section>
          </aside>
        </section>}
      </>}
      <div className="helper" style={{textAlign:"center",marginTop:28}}>Plans, decisions, and approvals are stored in the team session. Refreshing or reconnecting does not turn an unsaved action into a saved one.</div>
    </main>
  </div>;
}

function AgreementEditor({ value, onChange }: { value: AgreementBody; onChange: (next: AgreementBody) => void }) {
  const fields: { key: keyof AgreementBody; label: string; isList: boolean }[] = [
    {key:"objective",label:"Agreed objective",isList:false},
    {key:"primaryDeliverable",label:"Primary deliverable",isList:false},
    {key:"requirements",label:"Essential requirements",isList:true},
    {key:"exclusions",label:"Explicit exclusions",isList:true},
    {key:"responsibilities",label:"Responsibilities",isList:true},
    {key:"dependencies",label:"Major dependencies",isList:true},
    {key:"deadlines",label:"Agreed deadlines",isList:true},
    {key:"acceptanceCriteria",label:"Acceptance criteria",isList:true},
    {key:"openQuestions",label:"Open questions",isList:true},
  ];
  return <div className="stack">{fields.map((field) => <div className="field" key={field.key}><label htmlFor={`agreement-${field.key}`}>{field.label}{field.isList && <span> · one item per line</span>}</label><textarea id={`agreement-${field.key}`} className="textarea" rows={field.isList?3:2} value={field.isList?(value[field.key] as string[]).join("\n"):value[field.key] as string} onChange={(event)=>onChange({...value,[field.key]:field.isList?textList(event.target.value):event.target.value})}/></div>)}</div>;
}

function IntentCard({ intent, name, index }: { intent: NormalizedIntent; name: string; index: number }) {
  const fields: [string, StructuredField][] = [
    ["Deliverable", intent.deliverable], ["Owner", intent.owner], ["Platform", intent.platform],
    ["Approach", intent.approach], ["Deadline", intent.deadline],
  ];
  const lists: [string, StructuredField[]][] = [
    ["Must have", intent.mustHave], ["Must not have", intent.mustNotHave],
    ["Dependencies", intent.dependencies], ["Completion criteria", intent.completionCriteria],
    ["Assumptions", intent.assumptions],
  ];
  return <article className="plan-card">
    <div className="row"><span className={`avatar ${avatarClass(index)}`}>{initials(name)}</span><div><span className="section-label">Action Twin</span><h3>{name}</h3></div></div>
    <div className="stack" style={{gap:9,marginTop:15}}>{fields.map(([label,field])=><IntentField key={label} label={label} field={field}/>)}</div>
    {lists.map(([label,items])=>items.length>0&&<div key={label} style={{marginTop:14}}><div className="plan-label">{label}</div><div className="stack" style={{gap:7,marginTop:7}}>{items.map((field,itemIndex)=><IntentField key={`${label}-${itemIndex}`} label="" field={field}/>)}</div></div>)}
    {intent.uncertainties.length>0&&<div className="notice notice-amber" style={{marginTop:13}}><CircleHelp size={13}/><span>{intent.uncertainties.join(" · ")}</span></div>}
  </article>;
}

function IntentField({ label, field }: { label: string; field: StructuredField }) {
  const statusClass = field.status === "confirmed" ? "purple" : field.status === "inferred" ? "amber" : field.status === "disputed" ? "coral" : "";
  return <div style={{padding:"9px 10px",background:"#faf9f8",borderRadius:10}}>
    <div className="row between" style={{gap:7}}><span className="section-label" style={{letterSpacing:".08em"}}>{label || "Item"}</span><span className={`status-pill ${statusClass}`} style={{padding:"4px 7px",fontSize:8}}>{field.status}</span></div>
    <div style={{fontSize:11,lineHeight:1.5,marginTop:5,color:field.value?"var(--ink)":"var(--faint)"}}>{field.value || "Not stated"}</div>
    {field.sourceExcerpt&&<div className="helper" style={{marginTop:5}}>From: “{field.sourceExcerpt}”</div>}
  </div>;
}

