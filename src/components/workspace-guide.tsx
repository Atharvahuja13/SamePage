"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Activity, ArrowLeft, ArrowRight, Check, CheckCircle2, ClipboardCheck, FolderOpen, LockKeyhole, MessageCircle, RotateCcw, Sparkles, Users, Video, X } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import styles from "./workspace-guide.module.css";

type Step = {
  title: string;
  eyebrow: string;
  description: string;
  host: string;
  member: string;
  action: string;
  href?: string;
  icon: typeof Users;
};

const STEPS: Step[] = [
  {
    eyebrow: "The idea",
    title: "Get clear before the work splits.",
    description: "SamePage helps a team check that everyone means the same thing before they start. For example, a class assignment to give a five-minute presentation about plastic waste might sound like research slides to one student and a live demonstration to another. They agree on what to present before splitting up the work.",
    host: "Starts a shared kickoff and brings the right people in.",
    member: "Joins with their own understanding of the work.",
    action: "Continue",
    icon: Sparkles,
  },
  {
    eyebrow: "01 · People",
    title: "Bring your teammates in first.",
    description: "Connect with people using their SamePage email, or make a private one-person friend link. A connection does not give someone access to your sessions; you choose who to invite each time.",
    host: "Sends requests and chooses invitees for a kickoff.",
    member: "Accepts the request before appearing in your people list.",
    action: "Open People",
    href: "/people#people-actions",
    icon: Users,
  },
  {
    eyebrow: "02 · Kickoff",
    title: "Create one shared starting point.",
    description: "Name the assignment or project and add the goal, boundaries, or decisions you already know. Invite friends directly, then share the session’s private join link with anyone else who should take part.",
    host: "Creates the kickoff and can invite up to five friends.",
    member: "Accepts an invitation to become a session member.",
    action: "Open session setup",
    href: "/dashboard#new-session",
    icon: FolderOpen,
  },
  {
    eyebrow: "03 · Private plans",
    title: "Let everyone think independently.",
    description: "Each person writes what they think the team will do. While plans are being collected, teammates can see who has submitted, but not what anyone wrote. That gives the comparison a fair starting point.",
    host: "Waits for every participant to submit.",
    member: "Writes and submits their own plan privately.",
    action: "View your sessions",
    href: "/sessions",
    icon: LockKeyhole,
  },
  {
    eyebrow: "04 · Branch Test",
    title: "Find the mismatch while it is small.",
    description: "Once everyone has submitted, the host can run Branch Test. Tina compares the submitted plans with the session brief and points to the words behind a possible difference. The team discusses what is still unclear; the AI does not decide for them.",
    host: "Runs the comparison after all plans arrive.",
    member: "Reviews the evidence and helps resolve the question.",
    action: "View your sessions",
    href: "/sessions",
    icon: Activity,
  },
  {
    eyebrow: "05 · Talk it through",
    title: "Use chat or bring the team on a call.",
    description: "Open a session’s group chat to discuss the work. Ask Tina about a specific saved message for a text response, or start a video call and invite her into the room. If her AI provider is unavailable, SamePage reports that; it never presents a made-up reply as live AI output.",
    host: "Starts a call; only the host can end it for everyone.",
    member: "Can join the call, chat, and ask Tina for clarification.",
    action: "View your sessions",
    href: "/sessions",
    icon: Video,
  },
  {
    eyebrow: "06 · Human agreement",
    title: "The team confirms what it will do.",
    description: "The host prepares an agreement draft from the team’s decisions. Teammates can clarify it, and each person approves or requests a change to a specific saved version. A call task stays a draft until its owner reviews it.",
    host: "Prepares the draft and saves the version to review.",
    member: "Approves that version or asks for a correction.",
    action: "View your sessions",
    href: "/sessions",
    icon: CheckCircle2,
  },
  {
    eyebrow: "07 · Keep moving",
    title: "Carry confirmed work into the project.",
    description: "After the kickoff, review Tina’s task draft, correct anything she misheard, and confirm each responsibility with the people involved. The project then gives the team one place to share progress and ask Tina for help in its project context.",
    host: "Reviews the post-call draft and resolves unclear items.",
    member: "Confirms their own tasks and shares progress with the team.",
    action: "View your sessions",
    href: "/sessions",
    icon: ClipboardCheck,
  },
  {
    eyebrow: "Your turn",
    title: "Start with a real team and a real question.",
    description: "No sample project is added to your account. Choose an assignment, experiment, event, or build your team is actually about to start, then invite the people doing the work.",
    host: "Creates a kickoff when the team is ready.",
    member: "Can start by accepting an invitation on Home.",
    action: "Create a session",
    href: "/dashboard#new-session",
    icon: MessageCircle,
  },
];

type SavedGuide = { step: number; complete: boolean };
const guideKey = (id: string) => `samepage:workspace-guide:v1:${id}`;

function readGuide(id: string): SavedGuide | null {
  try {
    const raw = window.localStorage.getItem(guideKey(id));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SavedGuide>;
    if (typeof value.step !== "number" || typeof value.complete !== "boolean") return null;
    return { step: Math.min(STEPS.length - 1, Math.max(0, Math.floor(value.step))), complete: value.complete };
  } catch {
    return null;
  }
}

function saveGuide(id: string, state: SavedGuide) {
  try { window.localStorage.setItem(guideKey(id), JSON.stringify(state)); } catch { /* Storage can be disabled; the guide still works for this visit. */ }
}

export function openWorkspaceGuide() {
  window.dispatchEvent(new Event("samepage:open-workspace-guide"));
}

export function WorkspaceGuide() {
  const pathname = usePathname();
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const activeUserRef = useRef("");
  const [userId, setUserId] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const step = STEPS[stepIndex];
  const Icon = step.icon;
  const activeSessionId = pathname.match(/^\/sessions\/([^/]+)/)?.[1];
  const activeProjectId = pathname.match(/^\/projects\/([^/]+)/)?.[1];
  const featureHref = step.href === "/sessions"
    ? activeSessionId ? `/sessions/${activeSessionId}` : step.eyebrow === "07 · Keep moving" && activeProjectId ? `/projects/${activeProjectId}` : step.href
    : step.href;
  const progress = useMemo(() => `${((stepIndex + 1) / STEPS.length) * 100}%`, [stepIndex]);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    let active = true;
    const updateUser = (id: string) => {
      if (!active) return;
      if (activeUserRef.current !== id) {
        activeUserRef.current = id;
        setOpen(false);
        const saved = id ? readGuide(id) : null;
        setStepIndex(saved?.step ?? 0);
      }
      setUserId(id);
    };
    void client.auth.getUser().then(({ data }) => updateUser(data.user?.id ?? ""));
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => updateUser(session?.user.id ?? ""));
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!userId || pathname !== "/dashboard") return;
    if (readGuide(userId)) return;
    const timer = window.setTimeout(() => {
      setStepIndex(0);
      setOpen(true);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [pathname, userId]);

  useEffect(() => {
    const launch = () => {
      if (!userId) return;
      const saved = readGuide(userId);
      setStepIndex(saved && !saved.complete ? saved.step : 0);
      setOpen(true);
    };
    window.addEventListener("samepage:open-workspace-guide", launch);
    return () => window.removeEventListener("samepage:open-workspace-guide", launch);
  }, [userId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (open && userId) saveGuide(userId, { step: stepIndex, complete: false });
  }, [open, stepIndex, userId]);

  const close = useCallback(() => {
    if (userId) saveGuide(userId, { step: stepIndex, complete: false });
    setOpen(false);
  }, [stepIndex, userId]);

  function restart() {
    setStepIndex(0);
    if (userId) saveGuide(userId, { step: 0, complete: false });
    setOpen(true);
  }

  function next() {
    if (stepIndex >= STEPS.length - 1) {
      if (userId) saveGuide(userId, { step: 0, complete: true });
      setOpen(false);
      setStepIndex(0);
      return;
    }
    const nextIndex = stepIndex + 1;
    setStepIndex(nextIndex);
    if (userId) saveGuide(userId, { step: nextIndex, complete: false });
  }

  function openFeature() {
    if (!featureHref) { next(); return; }
    if (userId) saveGuide(userId, { step: stepIndex, complete: false });
    setOpen(false);
    router.push(featureHref);
  }

  if (!userId) return null;

  return <dialog
    ref={dialogRef}
    className={styles.dialog}
    aria-labelledby="workspace-guide-title"
    aria-describedby="workspace-guide-description"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}
  >
    <div className={styles.window}>
      <aside className={styles.rail}>
        <div className={styles.railTop}><span className={styles.brandMark}><span/><span/></span><span>SamePage guide</span></div>
        <div className={styles.orbit} aria-hidden="true"><span className={styles.orbitCore}><Icon size={25}/></span><i/><i/><i/></div>
        <div className={styles.railCopy}><span>YOUR TEAM’S PATH</span><strong>From different ideas to work everyone understands.</strong></div>
        <div className={styles.progressTrack} aria-hidden="true"><span style={{ width: progress }}/></div>
        <div className={styles.railFoot}><span>Step {String(stepIndex + 1).padStart(2, "0")}</span><span>{String(STEPS.length).padStart(2, "0")}</span></div>
      </aside>

      <section className={styles.content}>
        <div className={styles.topline}><div><span className={styles.eyebrow}><span/> FIRST VISIT · ABOUT 3 MINUTES</span><span className={styles.stepCount}>Step {stepIndex + 1} of {STEPS.length}</span></div><button className={styles.close} onClick={close} aria-label="Pause walkthrough"><X size={19}/></button></div>
        <div className={styles.copy} key={stepIndex}>
          <p className={styles.section}>{step.eyebrow}</p>
          <h1 id="workspace-guide-title">{step.title}</h1>
          <p id="workspace-guide-description" className={styles.description}>{step.description}</p>
          <div className={styles.roles}>
            <article><span className={styles.roleIcon}><Users size={15}/></span><div><strong>Host</strong><p>{step.host}</p></div></article>
            <article><span className={`${styles.roleIcon} ${styles.memberIcon}`}><Check size={15}/></span><div><strong>Member</strong><p>{step.member}</p></div></article>
          </div>
        </div>
        <div className={styles.footer}>
          <div className={styles.footerLinks}>
            <button className={styles.textButton} onClick={close}>Pause · resume later</button>
            <button className={styles.textButton} onClick={restart}><RotateCcw size={13}/> Restart</button>
          </div>
          <div className={styles.actions}>
            {stepIndex > 0 && <button className={styles.back} onClick={() => setStepIndex((value) => Math.max(0, value - 1))}><ArrowLeft size={15}/> Back</button>}
            {featureHref && <button className={styles.explore} onClick={openFeature}>{step.action} <ArrowRight size={15}/></button>}
            <button className={styles.next} onClick={next}>{stepIndex === STEPS.length - 1 ? <>Finish guide <Check size={15}/></> : <>Next <ArrowRight size={15}/></>}</button>
          </div>
        </div>
        <span className={styles.screenReader} aria-live="polite">{`Step ${stepIndex + 1} of ${STEPS.length}: ${step.title}`}</span>
      </section>
    </div>
  </dialog>;
}
