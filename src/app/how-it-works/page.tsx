import Link from "next/link";
import { Activity, ArrowRight, Check, GitBranch, LockKeyhole, MessageCircleQuestion, ShieldCheck, Sparkles, Users, Video } from "lucide-react";
import { AlignmentArtwork } from "@/components/alignment-artwork";
import { MarketingFooter, MarketingHeader } from "@/components/marketing-header";

const kickoffStages = [
  { icon: <Users size={20} />, number: "01", title: "Choose your people", text: "Connect with teammates in People, then select who should join this kickoff. Tina is included in the room by default." },
  { icon: <Video size={20} />, number: "02", title: "Talk it through", text: "Meet on video and talk naturally. Call on Tina to read back what she heard or quiz the team on an unclear responsibility." },
  { icon: <MessageCircleQuestion size={20} />, number: "03", title: "Check the task draft", text: "After the call, Tina turns specific statements into draft tasks with evidence. Each person can confirm or correct their own work." },
  { icon: <Activity size={20} />, number: "04", title: "Keep the project moving", text: "The call becomes a persistent project. Share a daily check-in with Tina and she posts a grounded update for the team to see." },
];

const branchStages = [
  { icon: <LockKeyhole size={20} />, number: "01", title: "Write independently", text: "Each teammate records their own deliverables, approach, assumptions, dependencies, and success criteria. Plans stay private during collection." },
  { icon: <GitBranch size={20} />, number: "02", title: "See where plans differ", text: "Branch Test is SamePage’s written-plan comparison. Once everyone submits, it points to the exact words that may describe different actions, assumptions, or deadlines." },
  { icon: <MessageCircleQuestion size={20} />, number: "03", title: "Resolve the differences", text: "The team decides which differences matter, records its decision, and leaves open questions visible. AI cannot resolve a finding." },
  { icon: <ShieldCheck size={20} />, number: "04", title: "Approve the shared record", text: "The Agreement Receipt is the saved written record of the team’s decision. Each person approves or requests a change to that specific version." },
];

export default function HowItWorksPage() {
  return <main className="marketing-page"><div className="marketing-page-container">
    <MarketingHeader active="how-it-works" />
    <section className="marketing-page-hero">
      <div><span className="eyebrow"><span className="eyebrow-dot" /> From a real conversation to work the team recognizes</span><h1 className="display">Start the project in the same room.</h1><p>SamePage helps people spot when they heard the assignment differently. Talk it through with Tina, confirm the task draft as a team, and keep progress in one shared project.</p><Link href="/auth?mode=signup" className="btn btn-primary btn-large">Start a team kickoff <ArrowRight size={16}/></Link></div>
      <AlignmentArtwork />
    </section>
    <section className="marketing-page-section"><div className="landing-section-heading"><span className="eyebrow"><Users size={14}/> Your conversation becomes a shared project</span><h2 className="display">Tina organizes the work. People own the answer.</h2><p>Tina only listens while she is in a call. Her notes remain a draft until the people named on each task confirm or correct them.</p></div>
      <div className="landing-step-grid">{kickoffStages.map((stage)=><article className="landing-step" key={stage.number}><div className="landing-step-top"><span className="landing-step-icon">{stage.icon}</span><span>{stage.number}</span></div><h3>{stage.title}</h3><p>{stage.text}</p></article>)}</div>
    </section>
    <section className="marketing-page-section branch-how-section"><div className="landing-section-heading"><span className="eyebrow"><GitBranch size={14}/> Branch Test · compare written plans</span><h2 className="display">See where the plans split.</h2><p>Use this separate workflow when teammates have written their plans independently. SamePage compares what they said they will do and points to the source words behind a possible mismatch.</p></div>
      <div className="landing-step-grid">{branchStages.map((stage)=><article className="landing-step" key={stage.number}><div className="landing-step-top"><span className="landing-step-icon">{stage.icon}</span><span>{stage.number}</span></div><h3>{stage.title}</h3><p>{stage.text}</p></article>)}</div>
    </section>
    <section className="marketing-page-callout"><div><span className="eyebrow"><Sparkles size={14}/> The decision stays with your team</span><h2 className="display">Make the next step clear before everyone leaves the room.</h2></div><Link href="/auth?mode=signup" className="btn btn-primary btn-large">Start a kickoff <ArrowRight size={16}/></Link></section>
    <MarketingFooter />
  </div></main>;
}
