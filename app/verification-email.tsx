"use client";

import { useEffect, useState } from "react";
import { authClient } from "../lib/auth-client";

export function VerificationEmail({ email }: { email: string }) {
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setWaiting(false), 60_000);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  async function resend() {
    if (busy || waiting) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await authClient.sendVerificationEmail({ email });
      if (result.error?.status === 429) {
        setWaiting(true);
        setMessage("Please wait a minute before trying again.");
      } else if (result.error) {
        setMessage("Could not request a verification email. Try again shortly.");
      } else {
        setWaiting(true);
        setMessage("If this address still needs verification, check your inbox or spam folder. You can try again in a minute.");
      }
    } catch {
      setMessage("Could not reach FitnessTrackr. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="secondary wide" disabled={busy || waiting} onClick={resend}>
      {busy ? "Requesting email…" : "Resend verification email"}
    </button>
    <p role="status" className={message ? undefined : "sr-only"}>{message}</p>
  </>;
}
