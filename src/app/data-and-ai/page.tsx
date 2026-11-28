import Link from "next/link";
import { ArrowLeft, Check, LockKeyhole, ShieldCheck, Sparkles, Video } from "lucide-react";
import { Brand } from "@/components/brand";

export default function DataAndAiPage() {
  return <main className="container data-page">
    <header className="topbar"><Brand href="/dashboard"/><Link href="/dashboard" className="btn btn-quiet btn-small"><ArrowLeft size={13}/> Home</Link></header>
    <article className="data-page-article">
      <span className="eyebrow"><span className="eyebrow-dot"/> Plain-language data notes</span>
      <h1 className="display data-page-title">Your words stay yours.<br/><span>Here’s where they go.</span></h1>
      <p className="muted data-page-intro">SamePage uses AI to organize what people plan to do. Branch Test is its written-plan comparison: it points out possible differences so the team can discuss them. AI does not decide what your team agreed to or approve a plan for anyone.</p>
      <div className="data-notes-grid">
        <section className="card card-pad data-note-card"><div className="card-title"><span className="card-title-icon"><LockKeyhole size={15}/></span> Before Branch Test</div><p className="muted small">Each intention is saved to the SamePage Supabase database. During collection, row-level security lets each participant read only their own plan. Teammates can see who has submitted, not what they wrote.</p></section>
        <section className="card card-pad data-note-card"><div className="card-title"><span className="card-title-icon"><Sparkles size={15}/></span> When the host runs Branch Test</div><p className="muted small">The shared project title and brief, participant names, and all submitted plan fields are sent from the server to the configured Google Gemini model for structured extraction and comparison. The result is checked for valid structure and exact source excerpts before it is saved and revealed to the team.</p></section>
        <section className="card card-pad data-note-card"><div className="card-title"><span className="card-title-icon"><Video size={15}/></span> In a call with Tina</div><p className="muted small">Your voice is streamed through LiveKit to teammates and to Google Gemini Live while Tina is in the room. SamePage does not save call audio or the full transcript. After the call, Gemini prepares a task summary with evidence; that draft is saved in Supabase until your team reviews it. Google’s current API pricing page says Gemini 3.8 Live requests on its Free Tier may be used to improve Google products. <a href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noreferrer">Review Google’s current data terms</a> before discussing sensitive information.</p></section>
        <section className="card card-pad data-note-card"><div className="card-title"><span className="card-title-icon"><ShieldCheck size={15}/></span> Agreement drafts and approvals</div><p className="muted small">The same project information, analyzed result, and recorded team clarifications are sent to Gemini when the host prepares an Agreement Receipt. The host may edit the draft. Each participant then records their own approval for a specific saved version.</p></section>
        <section className="notice notice-amber data-note-warning"><Check size={16}/><span><strong>AI is not a confidentiality boundary.</strong><br/>Plans and requested call audio are sent to Google Gemini for analysis. Google may use Free Tier data to improve its products. Do not submit confidential or regulated information on the Free Tier.</span></section>
        <section className="card card-pad data-note-card"><div className="card-title"><span className="card-title-icon"><LockKeyhole size={15}/></span> Credentials and retention</div><p className="muted small">The browser receives only Supabase’s publishable key. Gemini and the Supabase service-role key are server-only. Session and account deletion are not yet available in this version; avoid sensitive information until retention and deletion controls are implemented.</p></section>
      </div>
      <p className="helper data-page-footnote">This page explains the current product behavior. It is not a complete privacy policy or legal terms.</p>
    </article>
  </main>;
}

