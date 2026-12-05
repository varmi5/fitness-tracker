"use client";

import { OTPInput, REGEXP_ONLY_DIGITS } from "input-otp";
import { useEffect, useId, useState, type FormEvent } from "react";
import { authClient } from "../lib/auth-client";

export function VerificationEmail({ email, onVerified }: { email: string; onVerified: (signedIn: boolean) => void }) {
  const codeFieldId = useId();
  const codeHintId = useId();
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
        onVerified(Boolean(result.data.token));
      } else if (result.error?.status === 429) {
        setMessage("Too many tries. Wait a minute and try again.");
      } else if (result.error?.code === "EMAIL_ALREADY_VERIFIED") {
        setMessage("This email is already verified. Sign in to continue.");
      } else if (result.error?.code === "TOO_MANY_ATTEMPTS" || result.error?.code === "OTP_EXPIRED") {
        setMessage("This code can no longer be used. Request a new one.");
      } else if (result.error?.status && result.error.status >= 500) {
        setMessage("Could not check your code. Try again shortly.");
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
        setMessage("Look for the latest code in your inbox or spam. You can request another in a minute.");
      }
    } catch {
      setMessage("Could not reach FitnessTrackr. Try again.");
    } finally {
      setAction(undefined);
    }
  }

  return <>
    <form className="verification-code-form" method="post" onSubmit={verify}>
      <div className="verification-code-field">
        <label htmlFor={codeFieldId}>Six-digit code</label>
        <OTPInput
          id={codeFieldId}
          name="verification-code"
          value={code}
          onChange={setCode}
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          autoComplete="one-time-code"
          inputMode="numeric"
          aria-describedby={codeHintId}
          pasteTransformer={(text) => text.replace(/[^0-9]/g, "")}
          nonce={typeof document === "undefined" ? undefined : document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce}
          noScriptCSSFallback={null}
          containerClassName="verification-code-input"
          required
          render={({ slots }) => <div className="verification-code-grid" aria-hidden="true">
            {slots.map(({ char, isActive, hasFakeCaret }, index) => (
              <span className="verification-code-slot" key={index} data-active={isActive || undefined}>
                {char ?? (hasFakeCaret && <span className="verification-code-caret" />)}
              </span>
            ))}
          </div>}
        />
      </div>
      <p className="verification-note" id={codeHintId}>The code expires in 10 minutes.</p>
      <button disabled={Boolean(action) || code.length !== 6}>{action === "verify" ? "Verifying…" : "Verify email"}</button>
    </form>
    <p role="status" className={message ? undefined : "sr-only"}>{message}</p>
    <div className="verification-actions">
      <span>Didn’t get a code?</span>
      <button type="button" className="verification-text-button" disabled={Boolean(action) || waiting} onClick={resend}>
        {action === "resend" ? "Requesting code…" : waiting ? "Resend in a minute" : "Resend code"}
      </button>
    </div>
  </>;
}
