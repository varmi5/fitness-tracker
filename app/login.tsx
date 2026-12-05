"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff, Fingerprint } from "lucide-react";
import { McpBrandMark } from "../components/icons";
import { authClient } from "../lib/auth-client";
import { VerificationEmail } from "./verification-email";

export function Login({ signup, oauth = false, fromPublicHome = false, returnToPasskeys = false }: {
  signup: boolean; oauth?: boolean; fromPublicHome?: boolean; returnToPasskeys?: boolean;
}) {
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"error" | "success">("error");
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [verificationAddress, setVerificationAddress] = useState("");

  function finishSignIn() {
    if (returnToPasskeys) location.replace("/?tab=Settings&security=passkeys");
    else if (fromPublicHome) location.replace("/");
    else location.reload();
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    setVerificationAddress("");
    setMessage("");
    setBusy(true);
    try {
      if (reset) {
        const result = await authClient.requestPasswordReset({
          email, redirectTo: `${window.location.origin}/reset-password`,
        });
        if (result.error) {
          setMessageTone("error");
          setMessage("Could not request a password reset.");
        } else {
          setMessageTone("success");
          setMessage("If the account exists, you’ll receive a reset email.");
        }
        return;
      }
      if (oauth) {
        const response = await fetch("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            email,
            password: String(form.get("password")),
            oauth_query: location.search.slice(1),
          }),
        });
        const data = await response.json().catch(() => null);
        if (response.ok && data?.url) {
          const next = new URL(data.url, location.origin);
          if (["https:", "http:"].includes(next.protocol)) {
            location.assign(next);
            return;
          }
        }
        if (data?.code === "EMAIL_NOT_VERIFIED") {
          setVerificationAddress(email);
        } else {
          setMessageTone("error");
          setMessage("Could not connect FitnessTrackr. Check your credentials and restart the connection if needed.");
        }
        return;
      }
      const result = await authClient.signIn.email({
        email, password: String(form.get("password")),
      });
      if (result.error?.code === "EMAIL_NOT_VERIFIED") {
        setVerificationAddress(email);
      } else if (result.error) {
        setMessageTone("error");
        setMessage("Could not sign in. Check your email and password.");
      } else {
        finishSignIn();
      }
    } catch {
      setMessageTone("error");
      setMessage("Could not reach FitnessTrackr. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      {!verificationAddress && fromPublicHome && (
        <div className="auth-topbar">
          <Link href="/" className="auth-back-pill">
            <ArrowLeft size={14} aria-hidden="true" /> Back to home
          </Link>
        </div>
      )}

      <main className="auth-card">
        <div className="brand-lockup">
          <span className="brand-badge"><McpBrandMark size={22} /></span>
          <span>FitnessTrackr</span>
        </div>

        <div className="auth-header">
          <h1>{verificationAddress ? "Verify your email" : reset ? "Reset password" : oauth ? "Sign in" : "Welcome back"}</h1>
          {verificationAddress ? (
            <p className="auth-subtitle">
              Enter the code sent to <strong className="wrap-anywhere">{verificationAddress}</strong> before you sign in.
            </p>
          ) : (
            <p className="auth-subtitle">
              {reset
                ? "Enter your email and we’ll send you a reset link."
                : oauth
                  ? "Sign in to authorize your AI assistant connection."
                  : returnToPasskeys
                    ? "Sign in again to add a passkey to your account."
                    : "Sign in to track your nutrition, workouts, and recovery."}
            </p>
          )}
        </div>

        <div hidden={Boolean(verificationAddress)}>
          <form onSubmit={signIn} method="post">
            <label>
              Email
              <input type="email" name="email" placeholder="you@example.com" autoComplete="username webauthn" required disabled={busy} />
            </label>

            {!reset && (
              <div style={{ display: "grid", gap: ".42rem" }}>
                <div className="auth-field-row">
                  <label htmlFor="login-password">Password</label>
                  {!oauth && signup && (
                    <button
                      type="button"
                      className="auth-text-link"
                      onClick={() => {
                        setReset(true);
                        setVerificationAddress("");
                        setMessage("");
                      }}
                    >
                      Forgot password?
                    </button>
                  )}
                  {oauth && signup && (
                    <Link href="/reset-password" className="auth-text-link">Forgot password?</Link>
                  )}
                </div>
                <div className="auth-input-wrap">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>
            )}

            <button className="auth-primary-btn" disabled={busy}>
              {busy ? "Please wait..." : reset ? "Send reset link" : "Sign in"}
            </button>
          </form>
        </div>

        <p aria-live="polite" className={message ? `auth-status ${messageTone === "success" ? "is-success" : "is-error"}` : "sr-only"}>
          {message}
        </p>

        {verificationAddress && (
          <>
            <VerificationEmail email={verificationAddress} onVerified={(signedIn) => {
              if (signedIn && !oauth) {
                finishSignIn();
                return;
              }
              setVerificationAddress("");
              setMessageTone("success");
              setMessage("Email verified. Sign in to continue.");
            }} />
            <div className="auth-footer">
              <button
                type="button"
                className="auth-text-link"
                onClick={() => setVerificationAddress("")}
              >
                Back to sign in
              </button>
            </div>
          </>
        )}

        {!verificationAddress && !oauth && !reset && (
          <>
            <div className="auth-divider"><span>or</span></div>
            <button
              type="button"
              className="auth-passkey-btn"
              onClick={async () => {
                setMessage("");
                try {
                  const result = await authClient.signIn.passkey();
                  if (result.error) {
                    setMessageTone("error");
                    setMessage("Could not sign in with a passkey.");
                  } else if (result.data) {
                    finishSignIn();
                  }
                } catch {
                  setMessageTone("error");
                  setMessage("Passkey sign-in is unavailable.");
                }
              }}
            >
              <Fingerprint size={18} /> Continue with passkey
            </button>
          </>
        )}

        {!verificationAddress && reset ? (
          <div className="auth-footer">
            <span>Remembered your password?</span>
            <button
              type="button"
              className="auth-text-link"
              onClick={() => {
                setReset(false);
                setVerificationAddress("");
                setMessage("");
              }}
            >
              Back to sign in
            </button>
          </div>
        ) : !verificationAddress && !oauth && (
          <div className="auth-footer">
            <span>{signup ? "New to FitnessTrackr?" : "First time setting up?"}</span>
            <Link href="/setup">{signup ? "Create an account" : "Owner setup"}</Link>
          </div>
        )}
      </main>

      {!oauth && (
        <nav aria-label="Legal and help" className="auth-legal">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/support">Support</Link>
        </nav>
      )}
    </div>
  );
}
