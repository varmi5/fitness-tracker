"use client";

import { useState } from "react";
import type { googleAccessQueue } from "../../lib/google-early-access";

type Row = Awaited<ReturnType<typeof googleAccessQueue>>[number];
const route = "/api/integrations/google/access";
const displayDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" });
const staleInterval = 14 * 24 * 60 * 60 * 1000;

function needsReview(row: Row, now: number) {
  if (row.connection === "reconnect_required") return true;
  if (row.connection) return !row.lastSync || now - Date.parse(row.lastSync) > staleInterval;
  return row.status === "approved";
}

function activity(row: Row, now: number) {
  if (row.connection === "reconnect_required") return "Reconnect needed";
  if (row.connection && !row.lastSync) return "No successful sync yet";
  if (row.connection && needsReview(row, now)) return "No successful sync in 14 days";
  if (row.connection === "sync_failed") return "Last sync attempt failed";
  if (row.connection) return "Linked";
  return row.status === "revoked" ? "Closed" : row.status === "pending" ? "Pending" : "Approved · no active link";
}

export function GoogleAccessQueue({ initial, asOf, inviteOnly }: { initial: Row[]; asOf: number; inviteOnly: boolean }) {
  const [rows, setRows] = useState(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [view, setView] = useState<"pending" | "review" | "all">(inviteOnly ? "pending" : "all");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const pending = rows.filter((row) => row.status === "pending");
  const review = rows.filter((row) => needsReview(row, asOf));
  const visible = view === "pending" ? pending : view === "review" ? review : rows;

  function select(revisions: string[]) {
    setSelected(revisions);
    setNotice("");
    setError("");
  }

  async function copy(text: string, isBatch = false) {
    setError("");
    try {
      await navigator.clipboard.writeText(text);
      setNotice(isBatch ? "Emails copied. Add them in Google Cloud, then come back and mark them as added." : "Google email copied.");
    } catch {
      setError("Clipboard unavailable. Select and copy the displayed email addresses.");
    }
  }

  async function manage(input: { action: "approve"; revisions: string[] } | { action: "revoke"; revision: string }) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(route, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Could not update requests.");
      if (input.action === "approve") {
        setRows((all) => all.map((row) => row.revision && input.revisions.includes(row.revision) ? { ...row, status: "approved" } : row));
        setNotice(`${payload.approved} ${payload.approved === 1 ? "request marked" : "requests marked"} ready.`);
      } else {
        setRows((all) => all.map((row) => row.revision === input.revision ? { ...row, status: "revoked" } : row));
        setNotice("Request closed.");
      }
      setSelected([]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update requests.");
      const refreshed = await fetch(`${route}?queue=1`, { cache: "no-store" }).catch(() => null);
      if (refreshed?.ok) setRows((await refreshed.json()).requests);
      setSelected([]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="google-access" className="support-section" aria-labelledby="google-access-heading">
      <div className="support-intro">
        <h2 id="google-access-heading">{inviteOnly ? "Google Health early access" : "Google Health connections"}</h2>
        <p>{inviteOnly
          ? "Review requests, connected accounts and their last successful sync."
          : "Review connected Google accounts and their last successful sync."}</p>
      </div>
      <div className="support-actions" role="group" aria-label="Google access filters">
        {inviteOnly && <button type="button" className="secondary compact" aria-pressed={view === "pending"} onClick={() => setView("pending")}>Pending ({pending.length})</button>}
        <button type="button" className="secondary compact" aria-pressed={view === "review"} onClick={() => setView("review")}>Needs review ({review.length})</button>
        <button type="button" className="secondary compact" aria-pressed={view === "all"} onClick={() => setView("all")}>All ({rows.length})</button>
      </div>
      {view === "review" && <p className="search-hint">Review accounts that need reconnecting, have never synced, or haven’t synced in 14 days. Last sync measures the connection, even if the person hasn’t opened FitnessTrackr.</p>}
      <div className="support-actions">
        <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">Open Google Cloud Audience</a>
        {view === "pending" && pending.length > 0 && <>
          <button type="button" className="secondary compact" disabled={busy}
            onClick={() => select(pending.slice(0, 100).flatMap((row) => row.revision ?? []))}>Select pending</button>
          <button type="button" className="secondary compact" disabled={busy || !selected.length}
            onClick={() => void copy([...new Set(pending.filter((row) => row.revision && selected.includes(row.revision)).flatMap((row) => row.email ?? []))].join(", "), true)}>Copy selected emails</button>
          <button type="button" className="compact" disabled={busy || !selected.length}
            onClick={() => void manage({ action: "approve", revisions: selected })}>Mark added to Google</button>
        </>}
      </div>
      {view === "pending" && selected.length > 0 && <p className="search-hint">Save the selected emails in Google Cloud before marking them as added.</p>}
      {visible.length === 0 ? <p>No accounts in this view.</p> : (
        <ul className="support-list google-access-rows">
          {visible.map((row) => (
            <li key={row.id}>
              <div>
                {view === "pending" && row.status === "pending" && row.revision ? (
                  <label className="support-checkbox">
                    <input type="checkbox" checked={selected.includes(row.revision)} disabled={busy} onChange={(event) => {
                      const checked = event.target.checked;
                      if (checked && selected.length >= 100) return;
                      select(checked ? [...selected, row.revision!] : selected.filter((id) => id !== row.revision));
                    }} />
                    <strong>{row.email}</strong>
                  </label>
                ) : <strong>{row.email ?? "Google email unavailable"}</strong>}
                <p>{activity(row, asOf)}{row.lastSync ? ` · Last sync ${displayDate.format(new Date(row.lastSync))}` : ""}</p>
                {row.requestedAt && !row.connection && <p>Requested {displayDate.format(new Date(row.requestedAt))}</p>}
              </div>
              <div className="support-actions">
                {row.email && row.status !== "pending" && <button type="button" className="secondary compact" onClick={() => void copy(row.email!)}>Copy email</button>}
                {!row.connection && row.revision && row.status !== "revoked" && <button type="button" className="secondary compact" disabled={busy}
                  onClick={() => void manage({ action: "revoke", revision: row.revision! })}>Close request</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p className="support-error" role="alert">{error}</p>}
    </section>
  );
}
