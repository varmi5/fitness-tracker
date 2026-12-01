import Link from "next/link";
import { ArrowDown, ArrowDownUp, ArrowRight, ArrowUpRight, Dumbbell, HeartPulse, MessageCircle, Smartphone, Utensils } from "lucide-react";
import { McpBrandMark } from "../components/icons";
import { ExampleGallery } from "./example-gallery";
import styles from "./public-home.module.css";

export function PublicHome({ signup }: { signup: boolean }) {
  return (
    <div className={styles.site}>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark}><McpBrandMark size={36} />FitnessTrackr</Link>
        <nav aria-label="Main navigation" className={styles.nav}>
          <a href="#examples">Examples</a>
          <a href="#how-it-works">How it works</a>
          <Link href="/sign-in" className={styles.signIn}>Sign in <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </nav>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="welcome-title">
          <div className={styles.heroCopy}>
            <h1 id="welcome-title">Track your food, training <span>and recovery.</span></h1>
            <p>Log what you ate in ChatGPT. Pull in your Hevy workouts and see your wearable data alongside them.</p>
            <div className={styles.heroActions}>
              <Link href={signup ? "/setup" : "/sign-in"} className={styles.primary}>
                {signup ? "Create an account" : "Sign in"} <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <a href="#examples" className={styles.secondary}>See how it works <ArrowDown size={17} aria-hidden="true" /></a>
            </div>
          </div>
          <div className={styles.connectionMap} role="img" aria-label="Google Health, Apple Health via the iPhone companion beta, and Hevy send data to FitnessTrackr. ChatGPT can read data and log meals with your permission.">
            <div className={styles.mapSources} aria-hidden="true">
              <div><HeartPulse size={17} />Google Health</div>
              <div><Smartphone size={17} /><span>Apple Health <small>Companion beta</small></span></div>
              <div><Dumbbell size={17} />Hevy</div>
            </div>
            <span className={styles.mapArrow} aria-hidden="true"><ArrowRight size={18} /></span>
            <div className={styles.mapDestinations} aria-hidden="true">
              <div className={styles.mapFitness}>FitnessTrackr</div>
              <ArrowDownUp size={17} className={styles.mapExchange} />
              <div className={styles.mapChat}><MessageCircle size={17} />ChatGPT</div>
            </div>
          </div>
        </section>

        <section id="examples" className={styles.gallery} aria-labelledby="examples-title">
          <div className={styles.sectionHeading}>
            <h2 id="examples-title">See it in a real chat.</h2>
          </div>
          <ExampleGallery />
        </section>

        <section id="how-it-works" className={styles.workflow} aria-labelledby="workflow-title">
          <div className={styles.sectionHeading}>
            <h2 id="workflow-title">How it works.</h2>
          </div>
          <ol className={styles.steps}>
            <li>
              <Utensils aria-hidden="true" />
              <h3>Set up your diary</h3>
              <p>Set your nutrition goals and log your meals. Connect a wearable if you want to see sleep and activity too.</p>
            </li>
            <li>
              <Dumbbell aria-hidden="true" />
              <h3>Sync your Hevy workouts</h3>
              <p>Open <strong>Settings → Hevy Strength Integration</strong> to connect Hevy or import a CSV or JSON export.</p>
            </li>
            <li>
              <MessageCircle aria-hidden="true" />
              <h3>Connect ChatGPT</h3>
              <p>Add FitnessTrackr if your ChatGPT account supports custom connectors. Turn on Hevy in the same chat to ask about both.</p>
              <Link href="/connect">See setup steps <ArrowRight size={16} aria-hidden="true" /></Link>
            </li>
          </ol>
        </section>
      </main>

      <footer className={styles.footer}>
        <Link href="/" className={styles.wordmark}><McpBrandMark size={32} />FitnessTrackr</Link>
        <nav aria-label="Footer navigation">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/support">Support</Link>
        </nav>
      </footer>
    </div>
  );
}
