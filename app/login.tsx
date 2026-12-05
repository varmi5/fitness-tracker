"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Fingerprint } from "lucide-react";
import { McpBrandMark } from "../components/icons";
import { authClient } from "../lib/auth-client";
import { VerificationEmail } from "./verification-email";

export function Login({ signup, oauth = false, fromPublicHome = false, returnToPasskeys = false }: {
  signup: boolean; oauth?: boolean; fromPublicHome?: boolean; returnToPasskeys?: boolean;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);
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
        setMessage(result.error ? "Could not request a password reset." : "If the account exists, you’ll receive a reset email.");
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
        } else setMessage("Could not connect FitnessTrackr. Check your credentials and restart the connection if needed.");
        return;
      }
      const result = await authClient.signIn.email({
        email, password: String(form.get("password")),
      });
      if (result.error?.code === "EMAIL_NOT_VERIFIED") {
        setVerificationAddress(email);
      } else if (result.error) setMessage("Could not sign in. Check your email and password.");
      else finishSignIn();
    } catch {
      setMessage("Could not reach FitnessTrackr. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-card">
    <div className="brand-lockup">
      <span className="brand-badge"><McpBrandMark size={24} /></span>
      <span>FitnessTrackr</span>
    </div>
    <h1>{verificationAddress ? "Verify your email" : reset ? "Reset password" : oauth ? "Sign in" : "Welcome back"}</h1>
    {verificationAddress ? (
      <p>Enter the code sent to <strong className="wrap-anywhere">{verificationAddress}</strong> before you sign in.</p>
    ) : (
      <p>{reset ? "Enter your email address and we’ll send you a password reset link." : oauth ? "Sign in to connect your FitnessTrackr account." : returnToPasskeys ? "Sign in again to add a passkey to your account." : "Sign in to your nutrition, energy balance, and measurement tracker."}</p>
    )}
    <div hidden={Boolean(verificationAddress)}>
      <form onSubmit={signIn} method="post">
        <label>Email<input type="email" name="email" autoComplete="username webauthn" required disabled={busy} /></label>
        {!reset && <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>}
        <button disabled={busy}>{reset ? "Send reset link" : "Sign in"}</button>
      </form>
    </div>
    <p aria-live="polite" className={message ? undefined : "sr-only"}>{message}</p>
    {verificationAddress && <>
      <VerificationEmail email={verificationAddress} onVerified={(signedIn) => {
        if (signedIn && !oauth) {
          finishSignIn();
          return;
        }
        setVerificationAddress("");
        setMessage("Email verified. Sign in to continue.");
      }} />
      <button type="button" className="verification-text-button" onClick={() => setVerificationAddress("")}>Back to sign in</button>
    </>}
    {!verificationAddress && !oauth && <button className="secondary wide" onClick={async () => {
      try {
        const result = await authClient.signIn.passkey();
        if (result.error) setMessage("Could not sign in with a passkey.");
        else if (result.data) finishSignIn();
      } catch { setMessage("Passkey sign-in is unavailable."); }
    }}><Fingerprint size={19} /> Use a passkey</button>}
    {!verificationAddress && !oauth && signup && <button type="button" className="secondary wide" onClick={() => {
      setReset(!reset);
      setVerificationAddress("");
      setMessage("");
    }}>{reset ? "Back to sign in" : "Forgot password?"}</button>}
    {!verificationAddress && oauth && signup && <Link href="/reset-password">Forgot password?</Link>}
    {!verificationAddress && !oauth && <Link href="/setup">{signup ? "Create an account" : "Owner setup"}</Link>}
    {!verificationAddress && fromPublicHome && <Link href="/">Back to home</Link>}
  </main>;
}
