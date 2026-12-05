"use client";

import { useEffect, useState, type FormEvent } from "react";
import { GoogleConnectLink } from "../components/google-connect-link";
import type { GoogleIntegrationStatus } from "./types";

export function canStartGoogleLink(google: GoogleIntegrationStatus) {
  return google.available && (google.connected || (google.access?.mode !== "disabled" &&
    (google.access?.mode === "public" || google.access?.status === "approved")));
}

export function GoogleAccessPanel({ google, connectHref }: { google: GoogleIntegrationStatus; connectHref: string }) {
  const mode = google.access?.mode ?? "invite-only";
  const serverStatus = google.access?.status ?? null;
  const serverEmail = google.access?.email ?? "";
  const [status, setStatus] = useState(serverStatus);
  const [email, setEmail] = useState(serverEmail);
  const [requestedEmail, setRequestedEmail] = useState(serverEmail);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setStatus(serverStatus);
    setEmail(serverEmail);
    setRequestedEmail(serverEmail);
    setEditing(false);
  }, [serverStatus, serverEmail]);

  async function requestAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/integrations/google/access", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "request", email }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Could not request access.");
      setStatus(result.status);
      setEmail(result.email ?? "");
      setRequestedEmail(result.email ?? "");
      setEditing(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not request access.");
    } finally {
      setBusy(false);
    }
  }

  if (!google.available || mode === "disabled") return <p className="ow-detail">New Google Health connections are currently unavailable.</p>;
  if (mode === "public") return <GoogleConnectLink className="unlock-btn" href={connectHref}>Connect Google Health</GoogleConnectLink>;

  return (
    <div className="google-access-panel">
      {status === null && <p className="ow-detail">Google Health is invite-only. Link your activity, sleep and recovery data once your request is approved.</p>}
      {status === "pending" && <p role="status" className="ow-detail">Request received for <strong>{requestedEmail}</strong>. Check here for approval.</p>}
      {status === "approved" && <p role="status" className="ow-detail">Your access is ready. Choose <strong>{requestedEmail}</strong> when Google opens.</p>}
      {status === "revoked" && <p role="status" className="ow-detail">This access request has closed.</p>}
      {status === "approved" && !editing && <GoogleConnectLink className="unlock-btn" href={connectHref}>Connect Google Health</GoogleConnectLink>}
      {(status === "approved" || status === "pending") && !editing && (
        <button type="button" className="secondary compact" onClick={() => setEditing(true)}>Change Google email</button>
      )}
      {(status === null || editing) && (
        <form onSubmit={requestAccess} className="google-access-panel">
          <label>
            Google account email
            <input type="email" name="email" autoComplete="email" value={email}
              onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
          </label>
          <p className="ow-detail">Use the account you signed into the Google Health app with. During testing, Google access may need renewing every seven days.</p>
          <div className="button-row">
            <button type="submit" className="compact" disabled={busy}>{busy ? "Submitting…" : editing ? "Save email and request access" : "Request early access"}</button>
            {editing && <button type="button" className="secondary compact" disabled={busy}
              onClick={() => { setEditing(false); setEmail(requestedEmail); setError(""); }}>Cancel</button>}
          </div>
        </form>
      )}
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
  );
}
