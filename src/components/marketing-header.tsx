"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Brand } from "@/components/brand";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

const items = [
  { id: "how-it-works", label: "How it works", href: "/how-it-works" },
  { id: "features", label: "Features", href: "/features" },
  { id: "use-cases", label: "Use cases", href: "/use-cases" },
] as const;

export function MarketingHeader({ active }: { active?: (typeof items)[number]["id"] }) {
  const router = useRouter();
  const client = getSupabaseBrowserClient();
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (!client) return;
    client.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => setSignedIn(Boolean(session)));
    return () => listener.subscription.unsubscribe();
  }, [client]);

  return (
    <header className="landing-nav">
      <Brand href={signedIn ? "/dashboard" : "/"} onClick={(event) => {
        event.preventDefault();
        if (!client) { router.push("/"); return; }
        void client.auth.getSession().then(({ data }) => router.push(data.session ? "/dashboard" : "/"));
      }}/>
      <nav className="landing-links" aria-label="Main navigation">
        {items.map((item) => <Link href={item.href} key={item.id} aria-current={active === item.id ? "page" : undefined}>{item.label}</Link>)}
      </nav>
      <div className="landing-actions">
        {signedIn ? <Link href="/dashboard" className="btn btn-primary">Open workspace <ArrowRight size={16} /></Link> : <><Link href="/auth" className="btn btn-quiet">Sign in</Link><Link href="/auth?mode=signup" className="btn btn-primary">Get started <ArrowRight size={16} /></Link></>}
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return <footer className="landing-footer"><Brand /><span>Make the plan mean the same thing.</span><Link href="/data-and-ai">Data and AI</Link></footer>;
}
