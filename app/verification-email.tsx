"use client";

import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "../lib/auth-client";

export function VerificationEmail({ email, onVerified }: { email: string; onVerified: () => void }) {
  const [code, setCode] = useState("");
  const [action, setAction] = useState<"verify" | "resend">();
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setWaiting(false), 60_000);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action || code.length !== 6) return;
    setAction("verify");
    setMessage("");
    try {
      const result = await authClient.emailOtp.verifyEmail({ email, otp: code });
      if (result.data?.status) {
        onVerified();
      } else if (result.error?.status === 429) {
        setMessage("Too many tries. Wait a minute and try again.");
      } else if (result.error?.code === "TOO_MANY_ATTEMPTS" || result.error?.code === "OTP_EXPIRED") {
        setMessage("This code can no longer be used. Request a new one.");
      } else {
        setMessage("This code didn’t match. Check your most recent email or request a new code.");
      }
    } catch {
      setMessage("Could not reach FitnessTrackr. Try again.");
    } finally {
      setAction(undefined);
    }
  }

  async function resend() {
    if (action || waiting) return;
    setAction("resend");
    setMessage("");
    try {
      const result = await authClient.sendVerificationEmail({ email });
      if (result.error?.status === 429) {
        setWaiting(true);
        setMessage("Please wait a minute before trying again.");
      } else if (result.error) {
        setMessage("Could not request a verification code. Try again shortly.");
      } else {
        setWaiting(true);
        setMessage("If this address still needs verification, look for the latest code in your inbox or spam folder.");
      }
    } catch {
      setMessage("Could not reach FitnessTrackr. Try again.");
    } finally {
      setAction(undefined);
    }
  }

  return <>
    <form method="post" onSubmit={verify}>
      <label>Six-digit code
        <input name="verification-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required
          value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))} />
      </label>
      <button disabled={Boolean(action) || code.length !== 6}>{action === "verify" ? "Verifying…" : "Verify email"}</button>
    </form>
    <button type="button" className="secondary wide" disabled={Boolean(action) || waiting} onClick={resend}>
      {action === "resend" ? "Requesting code…" : "Resend code"}
    </button>
    <p role="status" className={message ? undefined : "sr-only"}>{message}</p>
  </>;
}
