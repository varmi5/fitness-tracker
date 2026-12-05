import Link from "next/link";
import { ArrowDown, ArrowDownUp, ArrowRight, ArrowUpRight, Bot, Dumbbell, Utensils } from "lucide-react";
import {
  AppleHealthIcon,
  ChatGptBrandIcon,
  ClaudeBrandIcon,
  FitbitBrandIcon,
  GarminBrandIcon,
  GeminiBrandIcon,
  GoogleHealthBrandIcon,
  HevyBrandIcon,
  McpBrandMark,
  MetaMuseBrandIcon,
} from "../components/icons";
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
            <p>
              Log meals from a message or photo in ChatGPT, Claude, Gemini, or Meta Muse. Sync your Hevy workouts and wearable data alongside them, or just track food and phone steps.
            </p>
            <div className={styles.heroActions}>
              <Link href={signup ? "/setup" : "/sign-in"} className={styles.primary}>
                {signup ? "Create an account" : "Sign in"} <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <a href="#examples" className={styles.secondary}>See how it works <ArrowDown size={17} aria-hidden="true" /></a>
            </div>
          </div>

          <div
            className={styles.connectionMap}
            role="img"
            aria-label="Google Health, Fitbit, Apple Health or Garmin, and Hevy connect to FitnessTrackr. ChatGPT, Claude, Gemini, and Meta Muse can read data and log meals with your permission."
          >
            <div className={styles.mapSources} aria-hidden="true">
              <div>
                <span className={styles.iconPair}>
                  <GoogleHealthBrandIcon size={18} />
                  <FitbitBrandIcon size={18} />
                </span>
                <span>Google Health <small>Fitbit &amp; Android</small></span>
              </div>
              <div>
                <span className={styles.iconPair}>
                  <AppleHealthIcon size={18} />
                  <GarminBrandIcon size={18} />
                </span>
                <span>Apple Health / Garmin <small>Companion &amp; Sync</small></span>
              </div>
              <div>
                <HevyBrandIcon size={20} />
                <span>Hevy <small>Strength &amp; Muscle Map</small></span>
              </div>
            </div>
            <span className={styles.mapArrow} aria-hidden="true"><ArrowRight size={18} /></span>
            <div className={styles.mapDestinations} aria-hidden="true">
              <div className={styles.mapFitness}>
                <McpBrandMark size={20} /> FitnessTrackr
              </div>
              <ArrowDownUp size={17} className={styles.mapExchange} />
              <div className={styles.mapAiCard}>
                <span className={styles.mapAiTitle}><Bot size={14} /> AI Assistants</span>
                <div className={styles.mapAiPills}>
                  <span><ChatGptBrandIcon size={15} /> ChatGPT</span>
                  <span><ClaudeBrandIcon size={15} /> Claude</span>
                  <span><GeminiBrandIcon size={15} /> Gemini</span>
                  <span><MetaMuseBrandIcon size={15} /> Meta Muse</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="examples" className={styles.gallery} aria-labelledby="examples-title">
          <div className={styles.sectionHeading}>
            <span className={styles.sectionKicker}>Live chat previews</span>
            <h2 id="examples-title">See it in a real chat.</h2>
            <p className={styles.sectionLead}>Full-screen examples of logging meals, reviewing training with Hevy, and asking for adjustments.</p>
          </div>
          <ExampleGallery />
        </section>

        <section id="how-it-works" className={styles.workflow} aria-labelledby="workflow-title">
          <div className={styles.sectionHeading}>
            <span className={styles.sectionKicker}>Flexible setup</span>
            <h2 id="workflow-title">How it works.</h2>
          </div>
          <ol className={styles.steps}>
            <li>
              <Utensils aria-hidden="true" />
              <h3>Set up your diary</h3>
              <p>Set nutrition goals, log meals, and pick how you track: Fitbit, Apple Health, Garmin, phone steps, or food-only with no wearable needed.</p>
            </li>
            <li>
              <Dumbbell aria-hidden="true" />
              <h3>Sync your Hevy workouts</h3>
              <p>Open <strong>Settings → Hevy Strength Integration</strong> to link Hevy or import a CSV or JSON export, with your Muscle Map and load trends.</p>
            </li>
            <li>
              <Bot aria-hidden="true" />
              <h3>Connect your AI</h3>
              <p>Link ChatGPT, Claude, Gemini, or Meta Muse to log meals from messages or plate photos and review workouts, food, and recovery together.</p>
              <div className={styles.stepBrandRow} aria-hidden="true">
                <span className={styles.stepBrandBadge} title="ChatGPT"><ChatGptBrandIcon size={15} /></span>
                <span className={styles.stepBrandBadge} title="Claude"><ClaudeBrandIcon size={15} /></span>
                <span className={styles.stepBrandBadge} title="Gemini"><GeminiBrandIcon size={15} /></span>
                <span className={styles.stepBrandBadge} title="Meta Muse"><MetaMuseBrandIcon size={15} /></span>
              </div>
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
