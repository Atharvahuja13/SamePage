"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CheckCircle2, LoaderCircle, Users } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";

export default function AcceptFriendInvitePage() {
  const { invite } = useParams<{ invite: string }>();
  const router = useRouter();
  const client = getSupabaseBrowserClient();
  const [state, setState] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Checking this friend link…");

  useEffect(() => {
    let live = true;
    async function accept() {
      if (!client || !invite) { setState("error"); setMessage("This friend link is unavailable."); return; }
      const { data: auth } = await client.auth.getUser();
      if (!auth.user) { router.replace(`/auth?next=${encodeURIComponent(`/friends/accept/${invite}`)}`); return; }
      const { data, error } = await client.rpc("accept_friend_invite", { p_token: invite });
      if (!live) return;
      if (error || !data) { setState("error"); setMessage(error?.message || "This friend link is invalid or expired."); }
      else { setState("success"); setMessage(`You and ${data} are now connected on SamePage.`); }
    }
    void accept();
    return () => { live = false; };
  }, [client, invite, router]);

  return <main className="friend-accept-page"><header className="friend-accept-header"><Brand href="/"/></header><section className="friend-accept-card"><span className={`friend-accept-icon ${state}`}>{state === "loading" ? <LoaderCircle className="spinner" size={23}/> : state === "success" ? <CheckCircle2 size={23}/> : <Users size={23}/>}</span><span className="eyebrow"><span className="eyebrow-dot"/> SamePage people</span><h1 className="display">{state === "success" ? "You’re connected." : state === "error" ? "This link needs attention." : "Connecting you…"}</h1><p>{message}</p>{state === "success" && <Link href="/people" className="btn btn-primary">See your people <ArrowRight size={14}/></Link>}{state === "error" && <Link href="/people" className="btn btn-quiet">Open People <ArrowRight size={14}/></Link>}</section></main>;
}
