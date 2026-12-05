"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "fitnesstrackr:installBannerDismissed";

export function InstallAppBanner() {
  const [visible, setVisible] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [platform, setPlatform] = useState<"ios-safari" | "ios-other" | "android">("ios-safari");
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === "1") return;
    } catch { /* ignore storage errors */ }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (standalone) return;

    const ua = window.navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/i.test(ua) || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    if (!isIos && !isAndroid) return;

    if (isIos) {
      const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
      setPlatform(isSafari ? "ios-safari" : "ios-other");
    } else {
      setPlatform("android");
    }
    setVisible(true);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setPlatform("android");
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
      setGuideOpen(false);
      setDeferredPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    setVisible(false);
    setGuideOpen(false);
    try { window.localStorage.setItem(DISMISS_KEY, "1"); } catch { /* ignore */ }
  }

  async function handleInstallClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => ({ outcome: "dismissed" as const }));
      if (choice.outcome === "accepted") dismiss();
      else setDeferredPrompt(null);
      return;
    }
    setGuideOpen(true);
  }

  if (!visible) return null;

  return (
    <>
      <div className="install-banner" role="region" aria-label="Install app">
        <div className="install-banner-lead">
          <span className="settings-row-icon tone-accent" aria-hidden="true">
            <Smartphone size={15} />
          </span>
          <div style={{ minWidth: 0 }}>
            <strong>Add to Home Screen</strong>
            <span>Full-screen app + push reminders</span>
          </div>
        </div>
        <div className="install-banner-actions">
          <button type="button" className="compact" style={{ minHeight: "32px", fontSize: ".76rem" }} onClick={() => void handleInstallClick()}>
            <Download size={13} aria-hidden="true" /> Install
          </button>
          <button
            type="button"
            className="secondary icon-btn"
            style={{ width: "32px", height: "32px", minHeight: "32px", padding: 0 }}
            aria-label="Dismiss install prompt"
            onClick={dismiss}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <Dialog.Root open={guideOpen} onOpenChange={setGuideOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="quick-sheet-overlay" />
          <Dialog.Content className="quick-sheet quick-sheet-launcher" aria-describedby="install-sheet-desc">
            <div className="quick-sheet-header">
              <div className="sheet-grabber" aria-hidden="true" />
              <div className="split-row">
                <Dialog.Title>Install FitnessTrackr</Dialog.Title>
                <button type="button" className="secondary icon-btn" aria-label="Close install guide" onClick={() => setGuideOpen(false)}>
                  <X size={18} />
                </button>
              </div>
              <Dialog.Description id="install-sheet-desc" className="ow-detail">
                Add to your Home Screen for full-screen mode &amp; alerts.
              </Dialog.Description>
            </div>
            <div className="quick-sheet-body" style={{ display: "grid", gap: ".85rem" }}>
              {platform === "ios-other" ? (
                <ol className="install-steps">
                  <li>Open this page in <strong>Safari</strong> (iOS only installs Home Screen apps from Safari).</li>
                  <li>Tap <Share size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> <strong>Share</strong> at the bottom of Safari.</li>
                  <li>Tap <PlusSquare size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> <strong>Add to Home Screen</strong> → <strong>Add</strong>.</li>
                </ol>
              ) : platform === "ios-safari" ? (
                <ol className="install-steps">
                  <li>Tap the <Share size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> <strong>Share</strong> icon at the bottom of Safari.</li>
                  <li>Scroll down and tap <PlusSquare size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> <strong>Add to Home Screen</strong>.</li>
                  <li>Tap <strong>Add</strong> in the top-right corner, then open from your Home Screen.</li>
                </ol>
              ) : (
                <ol className="install-steps">
                  <li>Tap your browser menu (<strong>⋮</strong>) in the top right.</li>
                  <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                  <li>Confirm <strong>Install</strong> to launch in app mode.</li>
                </ol>
              )}
              <div className="split-row" style={{ gap: ".5rem" }}>
                <button type="button" className="secondary wide" onClick={dismiss}>Don’t show again</button>
                <button type="button" className="wide" onClick={() => setGuideOpen(false)}>Got it</button>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
