"use client";
import { useEffect, useState } from "react";
interface Settings {
  enabled: boolean; times: string[]; timezone: string; deviceCount: number; available: boolean; publicKey: string | null;
  streakEnabled: boolean; streakTime: string;
}
export function ReminderSettings() {
  const [settings, setSettings] = useState<Settings | null>(null); const [times, setTimes] = useState("18:30");
  const [streakTime, setStreakTime] = useState("18:30");
  const [streakMessage, setStreakMessage] = useState("");
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "PushManager" in window && "Notification" in window && "serviceWorker" in navigator;
  useEffect(() => {
    let active = true;
    const load = () => {
      fetch("/api/reminders", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((v) => { if (active && v) { setSettings(v); setTimes(v.times.join(", ")); setStreakTime(v.streakTime ?? "18:30"); } })
        .catch(() => { if (active) setMessage("Could not load reminders. Reopen Settings to retry."); });
    };
    load();
    window.addEventListener("fitnesstrackr:sync", load);
    return () => { active = false; window.removeEventListener("fitnesstrackr:sync", load); };
  }, []);
  async function post(value: unknown): Promise<Settings> {
    const response = await fetch("/api/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
    const result = await response.json(); if (!response.ok) throw new Error(result.message ?? "Could not update reminders."); return result;
  }
  async function subscribeOnDevice(publicKey: string) {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Notifications are not allowed. You can enable them in your phone’s app settings.");
    const registration = await navigator.serviceWorker.ready;
    const old = await registration.pushManager.getSubscription();
    const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
    const subscription = old ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    return post({ action: "subscribe", subscription: subscription.toJSON() });
  }

  async function enablePhone() {
    if (!settings?.publicKey) return;
    setBusy(true); setMessage("");
    try {
      await subscribeOnDevice(settings.publicKey);
      setSettings(await post({ action: "settings", data: { enabled: true, times: times.split(",").map((v) => v.trim()).filter(Boolean) } }));
      setMessage("Phone reminders enabled for your account on this device.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not enable phone reminders."); }
    finally { setBusy(false); }
  }

  async function saveStreak(enabled: boolean, register = false) {
    if (!settings) return;
    setBusy(true);
    setStreakMessage("");
    try {
      if (register) {
        if (!settings.publicKey) throw new Error("Phone notifications are not configured.");
        await subscribeOnDevice(settings.publicKey);
      }
      setSettings(await post({ action: "streak-settings", data: { enabled, time: streakTime } }));
      setStreakMessage(enabled ? "Daily streak notification saved." : "Daily streak notifications paused.");
    } catch (error) {
      setStreakMessage(error instanceof Error ? error.message : "Could not save streak notifications.");
    } finally {
      setBusy(false);
    }
  }
  async function save(enabled: boolean) {
    setBusy(true); setMessage("");
    try { setSettings(await post({ action: "settings", data: { enabled, times: times.split(",").map((v) => v.trim()).filter(Boolean) } })); setMessage(enabled ? "Your reminder schedule is saved." : "Your reminders are paused."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not save reminders."); } finally { setBusy(false); }
  }
  async function removeDevice() {
    setBusy(true); setMessage("");
    try { const registration = await navigator.serviceWorker.ready; const subscription = await registration.pushManager.getSubscription(); if (subscription) { setSettings(await post({ action: "unsubscribe", endpoint: subscription.endpoint })); await subscription.unsubscribe(); } setMessage("Notifications removed from this device."); }
    catch { setMessage("Could not remove this device. Please try again."); } finally { setBusy(false); }
  }
  return <><section className="card"><h2>Meal reminders</h2><p className="search-hint">Opt-in meal reminders use your account’s time zone and display a generic message.</p>
    <p className="search-hint">On iPhone, add FitnessTrackr to your Home Screen in Safari, open the installed app, then enable notifications here.</p>
    {settings && <><label>Reminder times ({settings.timezone})<input value={times} onChange={(e) => setTimes(e.target.value)} placeholder="09:00, 13:00, 18:30" /></label>
      <p className="search-hint">Up to four times, separated by commas. {settings.deviceCount} device(s) connected · {settings.enabled ? "Reminders on" : "Reminders paused"}</p>
      {!settings.available && <p>Phone notifications are not configured on this server yet.</p>}
      {!supported && <p>This browser does not support phone push here. On iPhone, open the installed Home Screen app.</p>}
      <div className="button-row"><button type="button" disabled={busy || !supported || !settings.available} onClick={() => void enablePhone()}>Enable on this phone</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void save(true)}>Save schedule</button>
        <button type="button" className="secondary" disabled={busy || !settings.enabled} onClick={() => void save(false)}>Pause reminders</button>
        <button type="button" className="secondary" disabled={busy || !supported} onClick={() => void removeDevice()}>Remove this device</button></div>
    </>}{message && <p role="status">{message}</p>}
  </section>
    <section className="streak-notification-settings" aria-label="Daily streak notifications">
      <h2>Daily streak notification</h2>
      <p className="search-hint">Choose one daily time. Your food-logging and alcohol-free streak counts can appear on your lock screen.</p>
      {settings && <>
        <label>Streak notification time ({settings.timezone})<input type="time" value={streakTime} onChange={(event) => setStreakTime(event.target.value)} /></label>
        <div className="button-row">
          <button type="button" disabled={busy || !settings.available || !streakTime || (!supported && !settings.deviceCount)}
            onClick={() => void saveStreak(true, supported)}>{settings.streakEnabled ? "Save streak time" : "Enable daily streaks"}</button>
          {settings.streakEnabled && <button type="button" className="secondary" disabled={busy} onClick={() => void saveStreak(false)}>Pause streak notifications</button>}
        </div>
      </>}
      {streakMessage && <p role="status">{streakMessage}</p>}
    </section>
  </>;
}
