import Link from "next/link";
import { McpBrandMark } from "../../components/icons";
import { getSetupStatus, hasValidSetupCode, SETUP_NOT_CONFIGURED, SIGNUP_CLOSED } from "../../lib/owner-setup";
import { publicHomeEnabled } from "../../lib/instance-config";
import { authConfigured, getAuthConfig, getDatabase } from "../../lib/runtime";
import { OpenSignup } from "./open-signup";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const config = getAuthConfig();
  const ready = authConfigured();
  const status = ready && config.mode === "closed" && hasValidSetupCode(config)
    ? await getSetupStatus(getDatabase(), config) : "unconfigured";
  const signInHref = publicHomeEnabled() ? "/sign-in" : "/";

  return (
    <div className="auth-shell">
      <main className="auth-card">
        <div className="brand-lockup">
          <span className="brand-badge"><McpBrandMark size={22} /></span>
          <span>FitnessTrackr</span>
        </div>

        {ready && config.mode !== "closed" ? (
          <OpenSignup siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!} invite={config.mode === "invite"} signInHref={signInHref} />
        ) : (
          <>
            <div className="auth-header">
              <h1>FitnessTrackr setup</h1>
              <p className="auth-subtitle">Initialize your FitnessTrackr owner account.</p>
            </div>
            {status === "available" ? <SetupForm /> : (
              <p className="auth-status is-error">{status === "unconfigured" ? SETUP_NOT_CONFIGURED : SIGNUP_CLOSED}</p>
            )}
            <div className="auth-footer">
              <span>Already have an account?</span>
              <Link href={signInHref}>Sign in</Link>
            </div>
          </>
        )}
      </main>

      <nav aria-label="Legal and help" className="auth-legal">
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/support">Support</Link>
      </nav>
    </div>
  );
}
