"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, LoaderCircle, LockKeyhole, Users } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";

export default function JoinPage() {
  const params = useParams<{ invite: string }>();
  const router = useRouter();
  const token = typeof params.invite === "string" ? params.invite : "";
  const client = getSupabaseBrowserClient();
  const [name, setName] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!client) { setReady(true); return; }
    client.auth.getUser().then(({ data }) => {
      if (!data.user) {
        const here = `/join/${encodeURIComponent(token)}`;
        router.replace(`/auth?next=${encodeURIComponent(here)}`);
        return;
      }
      setName(String(data.user.user_metadata?.display_name ?? data.user.email?.split("@")[0] ?? ""));
      setSignedIn(true); setReady(true);
    });
  }, [client, router, token]);

  async function join(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!client) { setError("This deployment is not connected to Supabase yet."); return; }
    setBusy(true);
    try {
      const { data, error: rpcError } = await client.rpc("join_session_by_invite", { p_invite_token: token, p_display_name: name.trim() });
      if (rpcError) throw rpcError;
      if (typeof data !== "string") throw new Error("The invitation could not be accepted. Try opening the link again.");
      router.replace(`/sessions/${data}`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not join this session."); }
    finally { setBusy(false); }
  }

  return <main className="auth-wrap" style={{gridTemplateColumns:"1fr"}}>
    <div className="auth-main" style={{minHeight:"100vh",background:"#f8f7f5"}}>
      <div className="auth-card card card-pad">
        <Brand href="/" className="join-brand" />
        {!ready ? <div className="loading-card"><LoaderCircle className="spinner" size={17}/> Checking your invitation…</div> : <>
          <div className="empty-orb"><Users size={21}/></div>
          <h2 className="display" style={{textAlign:"center"}}>Join your team</h2>
          <p style={{textAlign:"center"}}>Add the name teammates will see, then join the private session.</p>
          <div className="notice notice-purple" style={{marginBottom:18}}><LockKeyhole size={16}/><span>Your intention will stay private until the host runs Branch Test.</span></div>
          <form className="stack" onSubmit={join}>
            <div className="field"><label htmlFor="join-name">Display name</label><input id="join-name" className="input" required maxLength={48} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></div>
            {error && <div className="inline-error" role="alert">{error}</div>}
            <button className="btn btn-primary" disabled={busy || !signedIn}>{busy ? <><LoaderCircle size={15} className="spinner"/> Joining…</> : <>Join session <ArrowLeft size={14} style={{transform:"rotate(180deg)"}}/></>}</button>
          </form>
          {!client && <div className="inline-error" style={{marginTop:15}}>This deployment needs Supabase configuration before invitations work.</div>}
          <p className="auth-small" style={{textAlign:"center"}}>Joining requires a SamePage account so your plan and approval belong to you.</p>
        </>}
      </div>
    </div>
  </main>;
}

