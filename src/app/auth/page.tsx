"use client";

import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";

function AuthForm() {
  const router = useRouter();
  const search = useSearchParams();
  const nextPath = useMemo(() => {
    const next = search.get("next") ?? "/dashboard";
    return next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  }, [search]);
  const [mode, setMode] = useState<"signin" | "signup">(search.get("mode") === "signup" ? "signup" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const client = getSupabaseBrowserClient();

  useEffect(() => {
    if (!client) return;
    client.auth.getSession().then(({ data }) => {
      if (data.session) router.replace(nextPath);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (session) router.replace(nextPath);
    });
    return () => listener.subscription.unsubscribe();
  }, [client, nextPath, router]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(""); setMessage("");
    if (!client) { setError("Authentication is not configured. Set the Supabase URL and publishable key for this deployment."); return; }
    if (mode === "signup" && name.trim().length < 1) { setError("Add the name your teammates will recognize."); return; }
    if (password.length < 12) { setError("Use a password with at least 12 characters."); return; }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error: authError } = await client.auth.signUp({
          email: email.trim(), password,
          options: { data: { display_name: name.trim() }, emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL || window.location.origin}/auth?next=${encodeURIComponent(nextPath)}` },
        });
        if (authError) throw authError;
        if (data.session) router.replace(nextPath);
        else setMessage("Check your email to confirm your account. Once confirmed, this page will finish signing you in.");
      } else {
        const { error: authError } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Sign-in failed. Please try again.");
    } finally { setBusy(false); }
  }

  return <div className="auth-wrap">
    <aside className="auth-aside">
      <Brand href="/" className="auth-logo" />
      <div className="auth-aside-copy"><h1 className="display">Make the kickoff count after the call.</h1><p>Bring your teammates and Tina together, review the work she heard, then keep the confirmed tasks and progress in one shared project.</p></div>
      <div className="auth-aside-foot">Tina drafts. Teammates confirm. The team decides.</div>
    </aside>
    <main className="auth-main">
      <div className="auth-card">
        <div className="breadcrumb"><Link href="/" className="row" style={{gap:6}}><ArrowLeft size={13}/> Home</Link></div>
        <h2 className="display">{mode === "signup" ? "Create your account" : "Welcome back"}</h2>
        <p>{mode === "signup" ? "Create an account, connect with your teammates, and start a kickoff with Tina." : "Sign in to return to your kickoffs and shared project work."}</p>
        <div className="auth-tabs" role="tablist" aria-label="Account actions">
          <button className={`auth-tab ${mode === "signin" ? "active" : ""}`} role="tab" aria-selected={mode === "signin"} onClick={() => { setMode("signin"); setError(""); setMessage(""); }}>Sign in</button>
          <button className={`auth-tab ${mode === "signup" ? "active" : ""}`} role="tab" aria-selected={mode === "signup"} onClick={() => { setMode("signup"); setError(""); setMessage(""); }}>Create account</button>
        </div>
        <form className="stack" onSubmit={handleSubmit}>
          {mode === "signup" && <div className="field"><label htmlFor="name">Your name</label><input id="name" className="input" autoComplete="name" required maxLength={48} value={name} onChange={(e) => setName(e.target.value)} placeholder="What teammates call you" /></div>}
          <div className="field"><label htmlFor="email">Email</label><input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" className="input" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={12} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 12 characters" /></div>
          {error && <div className="inline-error" role="alert">{error}</div>}
          {message && <div className="inline-success" role="status">{message}</div>}
          <button className="btn btn-primary" disabled={busy} style={{width:"100%",marginTop:2}}>{busy ? <><LoaderCircle className="spinner" size={15}/> Please wait</> : mode === "signup" ? "Create account" : "Sign in"}</button>
        </form>
        <div className="auth-small"><ShieldCheck size={13} style={{display:"inline",verticalAlign:"-2px",marginRight:5}}/> Your account and team plans are stored in the configured Supabase project. SamePage never uses a shared demo account.</div>
        {!client && <div className="inline-error" style={{marginTop:16}}>This deployment needs Supabase configuration before account actions can work.</div>}
      </div>
    </main>
  </div>;
}

export default function AuthPage() {
  return <Suspense fallback={<div className="loading-card">Loading sign in…</div>}><AuthForm /></Suspense>;
}

