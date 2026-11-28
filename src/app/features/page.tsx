import Link from "next/link";
import { Activity, ArrowRight, Check, FileCheck2, GitBranch, LockKeyhole, MessageCircleQuestion, Users, Video } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing-header";

const features = [
  { icon: <Users size={20}/>, title: "Invite the people you choose", label: "People network", text: "Connect with teammates once, then select who to invite into each new kickoff. Session access begins only after an invite is accepted." },
  { icon: <Video size={20}/>, title: "Kick off together with Tina", label: "Live team call", text: "Use a shared video room and call Tina when the team wants a readback or a clarification. She is clearly identified as an AI teammate." },
  { icon: <MessageCircleQuestion size={20}/>, title: "Review every task with its owner", label: "Human checked", text: "Tina proposes tasks with supporting call evidence. Teammates confirm or correct the draft before it becomes a shared responsibility." },
  { icon: <Activity size={20}/>, title: "Keep progress in one project", label: "After the call", text: "The kickoff creates a persistent workspace for tasks and team updates. Ask Tina questions or share progress in text whenever you return." },
  { icon: <GitBranch size={20}/>, title: "Compare separate plans", label: "Branch Test · written plan comparison", text: "Each person writes what they intend to do. Branch Test compares those plans and points to the words that may describe different work." },
  { icon: <FileCheck2 size={20}/>, title: "Keep one shared decision record", label: "Agreement Receipt", text: "The team writes down how it resolved open questions. Each person can approve or request a change to that exact saved version." },
];

export default function FeaturesPage() {
  return <main className="marketing-page"><div className="marketing-page-container">
    <MarketingHeader active="features" />
    <section className="marketing-page-title"><span className="eyebrow"><span className="eyebrow-dot" /> A kickoff that stays useful after the call</span><h1 className="display">Turn what the team said into work you can check.</h1><p>SamePage helps a team compare what each person thinks the work involves, clarify differences together, and keep the resulting tasks in one shared project.</p></section>
    <section className="feature-grid">{features.map((feature)=><article className="feature-card" key={feature.title}><span className="feature-icon">{feature.icon}</span><span className="section-label">{feature.label}</span><h2>{feature.title}</h2><p>{feature.text}</p></article>)}</section>
    <section className="feature-detail-row"><div><span className="eyebrow"><Users size={14}/> Built around the people doing the work</span><h2 className="display">Tina can organize and ask. Your team confirms.</h2><p>Call notes and AI responses are drafts grounded in the current project or the temporary call conversation. People correct task ownership, decide what counts as agreement, and share only real progress.</p><ul><li><Check size={15}/> No preloaded teammates, projects, or activity.</li><li><Check size={15}/> No automatic task approval or AI-made commitments.</li><li><Check size={15}/> Shared tasks and progress persist in the project.</li></ul></div><div className="feature-note"><span className="feature-icon"><LockKeyhole size={20}/></span><h3>Private where it should be.</h3><p>Only accepted session members can open the project. During Branch Test collection, each person’s plan remains private until the host reveals it.</p></div></section>
    <section className="marketing-page-callout"><div><span className="eyebrow"><span className="eyebrow-dot"/> Start with your actual team</span><h2 className="display">Bring the conversation and the next steps together.</h2></div><Link href="/auth?mode=signup" className="btn btn-primary btn-large">Create account <ArrowRight size={16}/></Link></section>
    <MarketingFooter />
  </div></main>;
}
