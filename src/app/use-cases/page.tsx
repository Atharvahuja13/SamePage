import Link from "next/link";
import { ArrowRight, BookOpenCheck, FlaskConical, HandHeart, Users } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing-header";

const cases = [
  { icon: <BookOpenCheck size={21}/>, title: "School and university projects", text: "For example, agree whether a five-minute class presentation should use research slides or include a live demonstration before students split the work." },
  { icon: <FlaskConical size={21}/>, title: "Scientific research", text: "Compare how researchers plan to handle samples, run a protocol, or record results so method differences surface before data collection." },
  { icon: <HandHeart size={21}/>, title: "Community projects", text: "Make volunteer roles, event setup, and handoffs clear before people arrive to help." },
];

export default function UseCasesPage() {
  return <main className="marketing-page"><div className="marketing-page-container">
    <MarketingHeader active="use-cases" />
    <section className="marketing-page-title"><span className="eyebrow"><Users size={14}/> For groups about to work together</span><h1 className="display">A better beginning for work that depends on each other.</h1><p>When people interpret the same brief differently, SamePage helps them compare plans, ask the missing question, and agree who will do what. Start with a student group assignment, then explore research and community examples.</p></section>
    <section className="use-case-grid">{cases.map((item)=><article className="use-case-card" key={item.title}><span className="feature-icon">{item.icon}</span><h2>{item.title}</h2><p>{item.text}</p><span className="use-case-prompt">Start by asking: <strong>“What are we each planning to do?”</strong></span></article>)}</section>
    <section className="use-case-bottom"><div><span className="eyebrow"><span className="eyebrow-dot"/> Keep the conversation grounded</span><h2 className="display">The best use case is the decision your team is about to make.</h2><p>You don’t need a template or a perfect brief. Start with the shared goal, talk through the work, and let each person confirm their responsibilities. Use Branch Test when separate written plans need a closer comparison.</p></div><Link href="/auth?mode=signup" className="btn btn-primary btn-large">Start a team kickoff <ArrowRight size={16}/></Link></section>
    <MarketingFooter />
  </div></main>;
}
