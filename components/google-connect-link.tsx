"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, ShieldCheck, X } from "lucide-react";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

const SKIP_KEY = "fitnesstrackr:skipGoogleWarningNotice";
const DEFAULT_REPO_URL = "https://github.com/varmi5/fitness-tracker";

interface GoogleConnectLinkProps {
  href: string;
  className?: string;
  children: ReactNode;
}

export function GoogleConnectLink({ href, className, children }: GoogleConnectLinkProps) {
  const [open, setOpen] = useState(false);
  const [skipNext, setSkipNext] = useState(false);
  const [hostLabel, setHostLabel] = useState("this site");
  const repoUrl = process.env.NEXT_PUBLIC_GITHUB_REPO_URL?.trim() || DEFAULT_REPO_URL;

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hostname) {
      setHostLabel(window.location.hostname);
    }
  }, []);

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    try {
      if (window.localStorage.getItem(SKIP_KEY) === "1") {
        return;
      }
    } catch {
      /* ignore storage errors */
    }
    event.preventDefault();
    setOpen(true);
  }

  function proceed() {
    if (skipNext) {
      try {
        window.localStorage.setItem(SKIP_KEY, "1");
      } catch {
        /* ignore storage errors */
      }
    }
    setOpen(false);
    window.location.assign(href);
  }

  return (
    <>
      <a href={href} className={className} onClick={handleClick}>
        {children}
      </a>

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="quick-sheet-overlay" />
          <Dialog.Content
            className="quick-sheet quick-sheet-launcher"
            style={{ maxHeight: "88dvh" }}
            aria-describedby="google-connect-notice-desc"
          >
            <div className="quick-sheet-header">
              <div className="sheet-grabber" aria-hidden="true" />
              <div className="split-row">
                <div style={{ display: "inline-flex", alignItems: "center", gap: ".45rem" }}>
                  <ShieldCheck size={18} style={{ color: "var(--accent)" }} aria-hidden="true" />
                  <Dialog.Title style={{ margin: 0 }}>Before Google opens</Dialog.Title>
                </div>
                <button
                  type="button"
                  className="secondary icon-btn"
                  aria-label="Close notice"
                  onClick={() => setOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div
              id="google-connect-notice-desc"
              style={{
                overflowY: "auto",
                padding: ".25rem 1rem 1rem",
                display: "grid",
                gap: ".72rem",
                fontSize: ".84rem",
                lineHeight: 1.45,
              }}
            >
              <p style={{ margin: 0, color: "var(--muted)" }}>
                Google will show an &ldquo;unverified app&rdquo; warning. Here is why:
              </p>

              <ul style={{ margin: 0, paddingLeft: "1.1rem", display: "grid", gap: ".42rem" }}>
                <li>
                  <strong>Solo student developer:</strong> Free, ad-free project. Your health data is{" "}
                  <strong>never sold or shared</strong>.
                </li>
                <li>
                  <strong>Why Google says &ldquo;unsafe&rdquo;:</strong> Google requires a paid annual{" "}
                  <strong>CASA security audit ($500 to $4,500/year)</strong> to remove this warning on Google Health
                  apps, which isn&apos;t feasible for a free student project.
                </li>
                <li>
                  <strong>Limited to 100 users:</strong> Unverified Google Health connectors are capped by Google at{" "}
                  <strong>100 users total</strong>.
                </li>
                <li>
                  <strong>Google Health access only:</strong> Requests only{" "}
                  <strong>Activity, Sleep, and Health Metrics</strong> and your email label.{" "}
                  <strong>2-way sync</strong>, if enabled, means we can write your logged{" "}
                  <strong>weight and nutrition</strong> back to your Google Health account so you can store your data
                  there. <strong>Zero access to Gmail, Drive, Photos, Calendar, or Contacts.</strong>
                </li>
                <li>
                  <strong>Full control &amp; security:</strong> Tokens are <strong>encrypted per user</strong>, you can{" "}
                  <strong>disconnect and wipe all synced Google data in 1 click</strong>, or revoke access anytime in
                  your Google Account.
                </li>
                <li>
                  <strong>Open source &amp; self-hostable:</strong> Inspect the code or store your own data by hosting
                  it yourself on{" "}
                  <a
                    href={repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: "inline-flex", alignItems: "center", gap: ".2rem", fontWeight: 600 }}
                  >
                    GitHub <ExternalLink size={12} aria-hidden="true" />
                  </a>
                  .
                </li>
              </ul>

              <div
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: ".7rem",
                  padding: ".65rem .8rem",
                  background: "var(--surface-soft)",
                  display: "grid",
                  gap: ".35rem",
                }}
              >
                <strong style={{ fontSize: ".82rem" }}>How to continue on Google&apos;s screen:</strong>
                <ol style={{ margin: 0, paddingLeft: "1.15rem", display: "grid", gap: ".25rem", fontSize: ".8rem" }}>
                  <li>Pick your Google account.</li>
                  <li>
                    Click <strong>Advanced</strong> (bottom-left of the warning screen).
                  </li>
                  <li>
                    Click <strong>Go to {hostLabel} (unsafe)</strong>, tick the health permissions, and click{" "}
                    <strong>Continue</strong>.
                  </li>
                </ol>
              </div>

              <label className="check-row" style={{ margin: 0, minHeight: "34px", fontSize: ".8rem" }}>
                <input
                  type="checkbox"
                  checked={skipNext}
                  onChange={(e) => setSkipNext(e.target.checked)}
                />
                <span>Skip this notice next time on this device</span>
              </label>

              <div className="button-row" style={{ justifyContent: "flex-end", gap: ".5rem" }}>
                <button type="button" className="secondary" onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <button type="button" onClick={proceed}>
                  I understand and continue
                </button>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
