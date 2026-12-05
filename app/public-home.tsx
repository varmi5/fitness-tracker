import Link from "next/link";
import { ArrowDownUp, ArrowRight, ArrowUpRight, Bot, CheckCircle2, Code2, Dumbbell, Plug, Utensils } from "lucide-react";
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
            <span className={styles.heroBadge}>
              <Plug size={13} aria-hidden="true" /> Live AI Connector · ChatGPT, Claude, Gemini &amp; Meta Muse
            </span>
            <h1 id="welcome-title">Use your existing AI to track your food, training <span>and recovery.</span></h1>
            <div className={styles.heroMetaRow}>
              <span className={`${styles.heroMetaPill} ${styles.heroMetaFree}`}>
                <CheckCircle2 size={14} aria-hidden="true" /> Free to use
              </span>
              <a
                className={styles.heroMetaPill}
                href={process.env.NEXT_PUBLIC_REPO_URL?.trim() || "https://github.com/varmi5/fitness-tracker"}
                target="_blank"
                rel="noreferrer"
              >
                <Code2 size={14} aria-hidden="true" /> Open source · Self-hostable <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
            <p>
              Log meals from a message or photo in ChatGPT, Claude, Gemini, or Meta Muse. Sync your Hevy workouts and wearable data alongside them, or just track food and phone steps.
            </p>
            <div className={styles.heroActions}>
              <Link href={signup ? "/setup" : "/sign-in"} className={styles.primary}>
                {signup ? "Create an account" : "Sign in"} <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div
            className={styles.connectionMap}
            role="img"
            aria-label="Google Health, Fitbit, Apple Health or Garmin, and Hevy sync into FitnessTrackr, which acts as a 2-way MCP connector with ChatGPT, Claude, Gemini, and Meta Muse."
          >
            <div className={styles.mapSourcesBox} aria-hidden="true">
              <span className={styles.mapGroupLabel}>Your Health &amp; Workouts</span>
              <div className={styles.mapSources}>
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
            </div>

            <div className={styles.mapArrow} aria-hidden="true">
              <span className={styles.mapArrowPill}>
                <ArrowRight size={15} />
                <span className={styles.mapFlowLabel}>Syncs into</span>
              </span>
            </div>

            <div className={styles.mapDestinations} aria-hidden="true">
              <div className={styles.mapConnectorBox}>
                <div className={styles.mapFitness}>
                  <McpBrandMark size={20} /> FitnessTrackr
                </div>
                <div className={styles.mapConnectorBridge}>
                  <ArrowDownUp size={14} />
                  <span>2-way MCP Connector</span>
                </div>
                <div className={styles.mapAiCard}>
                  <span className={styles.mapAiTitle}><Bot size={14} /> Connected AI Assistants</span>
                  <div className={styles.mapAiPills}>
                    <span><ChatGptBrandIcon size={15} /> ChatGPT</span>
                    <span><ClaudeBrandIcon size={15} /> Claude</span>
                    <span><GeminiBrandIcon size={15} /> Gemini</span>
                    <span><MetaMuseBrandIcon size={15} /> Meta Muse</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="examples" className={styles.gallery} aria-labelledby="examples-title">
          <div className={styles.sectionHeading}>
            <span className={styles.sectionKicker}>AI Connector in action</span>
            <h2 id="examples-title">See it in a real chat.</h2>
            <p className={styles.sectionLead}>
              Connect FitnessTrackr inside ChatGPT, Claude, Gemini, or Meta Muse to log meals, check sleep, and review Hevy strength progress in one chat.
            </p>
          </div>
          <ExampleGallery />
        </section>

        <section id="how-it-works" className={styles.workflow} aria-labelledby="workflow-title">
          <div className={styles.sectionHeading}>
            <span className={styles.sectionKicker}>How the connector works</span>
            <h2 id="workflow-title">How it works.</h2>
          </div>
          <ol className={styles.steps}>
            <li>
              <div className={styles.stepHeader}>
                <span className={styles.stepNum}>1</span>
                <Utensils size={20} aria-hidden="true" />
              </div>
              <div className={styles.stepBody}>
                <h3>Set up your diary &amp; sources</h3>
                <p>Set nutrition goals, log meals, and pick how you track: Fitbit, Apple Health, Garmin, phone steps, or food-only with no wearable needed.</p>
              </div>
            </li>
            <li>
              <div className={styles.stepHeader}>
                <span className={styles.stepNum}>2</span>
                <Dumbbell size={20} aria-hidden="true" />
              </div>
              <div className={styles.stepBody}>
                <h3>Link Hevy workouts</h3>
                <p>Open <strong>Settings → Hevy Strength Integration</strong> to link Hevy or import a CSV or JSON export, adding your Muscle Map and strength history.</p>
              </div>
            </li>
            <li className={styles.stepHighlight}>
              <div className={styles.stepHeader}>
                <span className={styles.stepNum}>3</span>
                <Plug size={20} aria-hidden="true" />
              </div>
              <div className={styles.stepBody}>
                <h3>Plug into your AI (MCP Connector)</h3>
                <p>Connect FitnessTrackr inside <strong>ChatGPT, Claude, Gemini, or Meta Muse</strong> so your AI reads your diary, wearables, and workouts and logs meals in one chat.</p>
                <div className={styles.stepBrandRow} aria-hidden="true">
                  <span className={styles.stepBrandBadge} title="ChatGPT"><ChatGptBrandIcon size={15} /></span>
                  <span className={styles.stepBrandBadge} title="Claude"><ClaudeBrandIcon size={15} /></span>
                  <span className={styles.stepBrandBadge} title="Gemini"><GeminiBrandIcon size={15} /></span>
                  <span className={styles.stepBrandBadge} title="Meta Muse"><MetaMuseBrandIcon size={15} /></span>
                </div>
                <Link href="/connect">See setup steps <ArrowRight size={16} aria-hidden="true" /></Link>
              </div>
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
