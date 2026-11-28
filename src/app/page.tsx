import { CinematicExperience } from "@/components/cinematic-experience";
import { MarketingFooter, MarketingHeader } from "@/components/marketing-header";
import styles from "@/components/cinematic-experience.module.css";

export default function HomePage() {
  return (
    <main className={`landing-page ${styles.landingPage}`}>
      <div className="landing-container">
        <MarketingHeader />
        <CinematicExperience />
        <MarketingFooter />
      </div>
    </main>
  );
}
