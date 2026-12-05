"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { CopyButton } from "../components/copy-button";
import type { OpenWearablesIntegrationStatus } from "./types";

type DataSource = "apple" | "android" | "cloud";

const sources: Record<DataSource, string> = {
  apple: "Apple Health",
  android: "Health Connect or Samsung Health",
  cloud: "Garmin, Oura, WHOOP or Strava",
};

const steps = ["Prepare", "Install", "Get code", "Sync"];

export interface OpenWearablesInvitePayload {
  code: string;
  expiresAt: string | null;
  apiUrl: string | null;
}

interface OpenWearablesGuideProps {
  openWearables?: OpenWearablesIntegrationStatus;
  invite: OpenWearablesInvitePayload | null;
  busy?: boolean;
  initialPlatform?: DataSource;
  hideSourcePicker?: boolean;
  onGenerateInvite?: (reset?: boolean) => Promise<void>;
  onMessage: (msg: string) => void;
  formatExpiry?: (iso: string | null) => string;
}

export function OpenWearablesGuide({
  openWearables,
  invite,
  busy = false,
  initialPlatform = "apple",
  hideSourcePicker = false,
  onGenerateInvite,
  onMessage,
  formatExpiry,
}: OpenWearablesGuideProps) {
  const [source, setSource] = useState<DataSource>(initialPlatform);
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const focusStep = useRef(false);
  const hostUrl = invite?.apiUrl || openWearables?.apiUrl;
  const apple = source === "apple";
  const canGenerate = onGenerateInvite && openWearables?.available !== false;

  useEffect(() => {
    setSource(initialPlatform);
    setStep(0);
    setCompleted(0);
  }, [initialPlatform]);

  useEffect(() => {
    if (focusStep.current) {
      panel.current?.focus();
      focusStep.current = false;
    }
  }, [step]);

  function advanceTo(nextStep: number) {
    focusStep.current = true;
    setStep(nextStep);
    setCompleted((previous) => Math.max(previous, nextStep));
  }

  function chooseSource(nextSource: DataSource) {
    setSource(nextSource);
    setStep(0);
    setCompleted(0);
  }

  if (openWearables?.connected) return null;

  return (
    <div className="ow-guide-box">
      <div className="ow-guide-heading">
        <strong>Open Wearables</strong>
        <span className="pill amber-soft">Beta</span>
      </div>

      <a href="https://openwearables.io/docs/app/introduction#see-it-in-action" target="_blank" rel="noreferrer">Open Wearables setup guide</a>

      {hideSourcePicker ? (
        <p className="ow-detail">{sources[source]}</p>
      ) : (
        <label className="ow-source-picker">
          <span>Data source</span>
          <select value={source} onChange={(event) => chooseSource(event.target.value as DataSource)}>
            {Object.entries(sources).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      )}

      {source === "cloud" ? (
        <div className="ow-step-panel">
          <strong>Choose how to connect</strong>
          <p className="ow-detail">Enable sharing in your watch app to Apple Health / Health Connect first.</p>
          <div className="button-row">
            <button type="button" className="secondary compact" onClick={() => chooseSource("apple")}>Use Apple Health</button>
            <button type="button" className="secondary compact" onClick={() => chooseSource("android")}>Use Health Connect</button>
          </div>
          {hostUrl && (
            <a href={hostUrl} target="_blank" rel="noreferrer">
              Open Wearables web portal <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      ) : (
        <>
          <ol className="ow-progress" aria-label="Open Wearables setup progress">
            {steps.map((label, index) => (
              <li
                key={label}
                className={index < completed ? "is-complete" : undefined}
                aria-label={index < completed ? `${label} complete` : label}
                aria-current={step === index ? "step" : undefined}
              >
                <span className="ow-progress-segment" aria-hidden="true" />
              </li>
            ))}
          </ol>
          <div
            className="ow-step-panel"
            ref={panel}
            tabIndex={-1}
            aria-label={step < steps.length ? `Step ${step + 1} of ${steps.length}` : "Setup complete"}
          >
            {step < steps.length && <p className="ow-detail">Step {step + 1} of {steps.length}</p>}
            {step === 0 && (
              <>
                <strong>{apple ? "Install TestFlight first" : "Prepare Health Connect"}</strong>
                <p className="ow-detail">{apple ? "Install TestFlight on your iPhone first to join the Open Wearables beta." : "Make sure Health Connect is installed on your Android phone first."}</p>
                <a className="ow-install-link" href={apple ? "https://apps.apple.com/app/testflight/id899247664" : "https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata"} target="_blank" rel="noreferrer">
                  {apple ? "Download TestFlight" : "Get Health Connect"} <ExternalLink size={13} aria-hidden="true" />
                </a>
                <button type="button" className="unlock-btn" onClick={() => advanceTo(1)}>{apple ? "I have TestFlight" : "Continue to Open Wearables"}</button>
              </>
            )}
            {step === 1 && (
              <>
                <strong>Install Open Wearables</strong>
                <p className="ow-detail">{apple ? "Open the link below on your iPhone and install via TestFlight." : "Open the Firebase link below on Android to install the beta."}</p>
                <a
                  className="ow-install-link"
                  href={apple ? "https://testflight.apple.com/join/h2Pv8Dbe" : "https://appdistribution.firebase.dev/i/004703f73822edf9"}
                  target="_blank"
                  rel="noreferrer"
                >
                  {apple ? "Open TestFlight invite" : "Get Android beta"} <ExternalLink size={13} aria-hidden="true" />
                </a>
                <button type="button" className="unlock-btn" onClick={() => advanceTo(2)}>
                  I have the app
                </button>
              </>
            )}
            {step === 2 && (
              <>
                <strong>Get your pairing code</strong>
                <p className="ow-detail">Paste this one-time code and Host URL into Open Wearables (resetting invalidates the old code).</p>
                {canGenerate && !invite && (
                  <button
                    type="button"
                    className="unlock-btn"
                    disabled={busy}
                    onClick={() => void onGenerateInvite?.()}
                  >
                    {busy ? "Getting code…" : "Get link code"}
                  </button>
                )}
                {invite && (
                  <div className="ow-invite-card" role="group" aria-label="Pairing details" aria-live="polite">
                    <span className="ow-detail">
                      Pairing code{invite.expiresAt ? ` · Expires ${formatExpiry ? formatExpiry(invite.expiresAt) : new Date(invite.expiresAt).toLocaleString()}` : ""}
                    </span>
                    <div className="ow-code-row">
                      <code className="ow-code-pill">{invite.code}</code>
                      <CopyButton
                        text={invite.code}
                        label="Copy"
                        copiedLabel="Copied ✓"
                        onCopied={() => onMessage("Code copied.")}
                        onError={() => onMessage("Select and copy the code manually.")}
                      />
                    </div>
                    {hostUrl && (
                      <>
                        <span className="ow-detail">Host URL</span>
                        <div className="ow-url-row">
                          <code className="ow-url-text">{hostUrl}</code>
                          <CopyButton
                            text={hostUrl}
                            label="Copy"
                            copiedLabel="Copied ✓"
                            onCopied={() => onMessage("Host URL copied.")}
                            onError={() => onMessage("Select and copy the host URL manually.")}
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}
                {invite && (
                  <button type="button" className="unlock-btn" onClick={() => advanceTo(3)}>Next · Sync</button>
                )}
                {canGenerate && (invite || openWearables?.owUserId) && (
                  <button type="button" className="secondary compact ow-regenerate" disabled={busy} onClick={() => { if (window.confirm("Reset pairing code? Your previous unused code will stop working. Your account and health data will be kept.")) void onGenerateInvite(true); }}>
                    {busy ? "Getting code…" : "Reset pairing code"}
                  </button>
                )}
                <button type="button" className="secondary compact ow-regenerate" onClick={() => advanceTo(1)}>Back to install</button>
              </>
            )}
            {step === 3 && (
              <>
                <strong>Connect and sync</strong>
                <ol className="ow-steps-list">
                  <li>In Open Wearables, paste your Host URL and code, then tap <strong>Connect</strong>.</li>
                  {apple ? <>
                    <li>In the Apple Health permission screen, tap <strong>Allow All</strong> and confirm if prompted.</li>
                    <li>Back in Open Wearables, tap <strong>Sync Data</strong>.</li>
                  </> : <li>Allow access to Health Connect or Samsung Health and tap <strong>Start Sync</strong>.</li>}
                  <li>Return to FitnessTrackr and refresh to check your data.</li>
                </ol>
                {apple && <p className="ow-detail">Fitbit Air syncs separately through Google Health.</p>}
                <button type="button" className="unlock-btn" onClick={() => advanceTo(steps.length)}>{apple ? "I tapped Sync Data" : "I started sync"}</button>
                <button type="button" className="secondary compact ow-regenerate" onClick={() => advanceTo(2)}>Back to pairing code</button>
              </>
            )}
            {step === steps.length && (
              <>
                <strong>Setup complete</strong>
                <p className="ow-detail">Check FitnessTrackr for your data after the first sync.</p>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
