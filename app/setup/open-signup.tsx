"use client";

import Script from "next/script";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { VerificationEmail } from "../verification-email";

interface Turnstile {
  render(element: HTMLElement, options: {
    sitekey: string;
    action: string;
    callback: (token: string) => void;
    "expired-callback": () => void;
    "error-callback": () => void;
  }): string;
  reset(id: string): void;
  remove(id: string): void;
}

export function OpenSignup({ siteKey, invite, signInHref }: { siteKey: string; invite: boolean; signInHref: string }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [verified, setVerified] = useState(false);
  const turnstile = () => (window as Window & { turnstile?: Turnstile }).turnstile;

  useEffect(() => {
    const api = turnstile();
    if (!ready || submittedEmail || !box.current || !api) return;
    const id = api.render(box.current, {
      sitekey: siteKey,
      action: "signup",
      callback: setToken,
      "expired-callback": () => setToken(""),
      "error-callback": () => {
        setToken("");
        setMessage("Verification failed. Reload and try again.");
      },
    });
    widget.current = id;
    return () => { api.remove(id); widget.current = undefined; };
  }, [ready, siteKey, submittedEmail]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email")).trim();
    const id = widget.current;
    if (!token) { setMessage("Complete the verification challenge first."); return; }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Turnstile-Response": token, "X-Invite-Code": String(fields.get("invite") ?? "") },
        body: JSON.stringify({ name: fields.get("name"), email, password: fields.get("password") }),
      });
      if (!response.ok) setMessage((await response.json()).message ?? "Signup failed.");
      else setSubmittedEmail(email);
    } catch { setMessage("Could not complete signup. Try again."); }
    finally {
      setToken("");
      if (id) turnstile()?.reset(id);
      setBusy(false);
    }
  }

  if (verified) return <>
    <h1>Email verified</h1>
    <p role="status">Your account is ready.</p>
    <Link href={signInHref}>Continue to sign in</Link>
  </>;

  if (submittedEmail) return <>
    <h1>Check your email</h1>
    <p>Look for a verification code or sign-in instructions at <strong className="wrap-anywhere">{submittedEmail}</strong>.</p>
    <VerificationEmail email={submittedEmail} onVerified={(signedIn) => {
      if (signedIn) location.replace("/");
      else setVerified(true);
    }} />
    <div className="verification-actions">
      <span>Already verified?</span>
      <Link href={signInHref}>Sign in</Link>
    </div>
    <button type="button" className="verification-text-button" onClick={() => setSubmittedEmail("")}>Use a different email</button>
  </>;

  return <>
    <h1>Create your FitnessTrackr account</h1>
    <p>Already have an account? <Link href={signInHref}>Sign in</Link></p>
    {invite && <p>Enter the invite code you received, then verify your email to sign in.</p>}
    <form onSubmit={submit} method="post">
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={() => setReady(true)}
        onError={() => setMessage("Could not load the verification challenge.")} />
      <label>Name<input name="name" autoComplete="name" required /></label>
      <label>Email<input name="email" type="email" autoComplete="email" required /></label>
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
      {invite && <label>Invite code<input name="invite" type="password" autoComplete="off" required /></label>}
      <div ref={box} />
      <button disabled={busy || !token}>Create account</button>
    </form>
    <p role="status" className={message ? undefined : "sr-only"}>{message}</p>
  </>;
}
