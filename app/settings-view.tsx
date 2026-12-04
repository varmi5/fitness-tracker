"use client";

import { clearBrowserCache } from "../lib/browser-cache";

import { DataSourcesView } from "./data-sources-view";
import { GoogleAccessPanel } from "./google-access-panel";
import type { DailyNutritionView } from "../lib/nutrition-data";
import type { PulseInsightsView } from "./types";
import { ReminderSettings } from "./reminder-settings";
import { MacroTargetEditor } from "./macro-target-editor";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type Ref } from "react";
import { AlertTriangle, ArrowDownToLine, Bug, ChevronDown, ChevronRight, Copy, Fingerprint, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import { TwoWaySyncIcon } from "../components/icons";
import { Button } from "../components/ui/button";
import { authClient } from "../lib/auth-client";
import { STEP_GOAL_TOLERANCE_PERCENT } from "../lib/consistency-calendar";
import { displayUnit, displayValue, metrics, type Reading } from "../lib/metrics";
import { type EnergySource, type TrackingMode } from "../lib/nutrition-model";
import { buildMuseSetupPrompt, LLM_MCP_INSTRUCTIONS } from "../lib/onboarding";
import { formatSourceLabel } from "../lib/source-priority";
import { OpenWearablesGuide } from "./open-wearables-guide";
import {
  fmtRelativeSync,
  type AuditEntry,
  type GoogleIntegrationStatus,
  type HevyIntegrationStatus,
  type NutritionSettings,
  type OpenWearablesIntegrationStatus,
  type StrainSettings,
  type TrackerSnapshot,
} from "./types";

interface SettingsViewProps {
  openNotifications?: boolean;
  openGoogle?: boolean;
  openPasskeys?: boolean;
  openStepGoal?: boolean;
  today: string;
  day?: DailyNutritionView;
  pulse?: PulseInsightsView | null;
  dataSourcesOpen: boolean;
  setDataSourcesOpen: (open: boolean) => void;
  userName?: string | null;
  isOwner?: boolean;
  garminPersonalAvailable?: boolean;
  tracker: TrackerSnapshot;
  settings: NutritionSettings;
  google: GoogleIntegrationStatus;
  openWearables?: OpenWearablesIntegrationStatus;
  hevy?: HevyIntegrationStatus;
  strainSettings?: StrainSettings;
  audit: AuditEntry[];
  mcpEnabled: boolean;
  mcpUrl?: string;
  emailResetEnabled?: boolean;
  busy: boolean;
  googleSyncPct?: number | null;
  onSaveTracker: (action: object, successMessage: string) => Promise<void>;
  onNutritionAction: (action: object, successMessage: string) => Promise<boolean>;
  onSaveStrainSettings?: (data: Partial<StrainSettings>) => Promise<boolean>;
  onImportHevy?: (rawText: string) => Promise<boolean>;
  onSyncHevy?: () => Promise<void>;
  onDisconnectHevy?: () => Promise<void>;
  onSyncGoogle: (days?: number) => Promise<void>;
  onPushGoogle: (days?: number) => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  onCreateOpenWearablesInvite?: (reset?: boolean) => Promise<{ code: string; expiresAt: string | null; apiUrl: string | null } | null>;
  onSyncOpenWearables?: (days?: number) => Promise<void>;
  onDisconnectOpenWearables?: () => Promise<void>;
  onOpenOnboarding?: () => void;
  onMessage: (msg: string) => void;
}

export function SettingsView({
  openNotifications,
  openGoogle,
  openPasskeys,
  openStepGoal,
  today,
  day,
  pulse,
  dataSourcesOpen,
  setDataSourcesOpen,
  userName,
  isOwner = false,
  garminPersonalAvailable = false,
  tracker,
  settings,
  google,
  openWearables,
  hevy,
  strainSettings,
  audit,
  mcpEnabled,
  mcpUrl: configuredMcpUrl,
  emailResetEnabled = false,
  busy,
  googleSyncPct = null,
  onSaveTracker,
  onNutritionAction,
  onSaveStrainSettings,
  onImportHevy,
  onSyncHevy,
  onDisconnectHevy,
  onSyncGoogle,
  onPushGoogle,
  onDisconnectGoogle,
  onCreateOpenWearablesInvite,
  onSyncOpenWearables,
  onDisconnectOpenWearables,
  onOpenOnboarding,
  onMessage,
}: SettingsViewProps) {
  const notifications = useRef<HTMLDetailsElement>(null);
  const googlePanel = useRef<HTMLDetailsElement>(null);
  const stepGoalInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (openNotifications) notifications.current?.scrollIntoView({ block: "start" });
  }, [openNotifications]);
  useEffect(() => {
    if (openGoogle) googlePanel.current?.scrollIntoView({ block: "start" });
  }, [openGoogle]);
  useEffect(() => {
    if (openStepGoal) stepGoalInput.current?.scrollIntoView({ block: "center" });
  }, [openStepGoal]);
  const resolvedInitialMode: TrackingMode =
    settings.trackingMode ?? (settings.preferredEnergySource === "google" ? "fitbit" : "manual");
  const [targetCalories, setTargetCalories] = useState(String(settings.targetToday));
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [sleepGoalHours, setSleepGoalHours] = useState(String((settings.sleepGoalMinutes ?? 480) / 60));
  const [sleepGoalFrom, setSleepGoalFrom] = useState(today);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>(resolvedInitialMode);
  const [preferredSource, setPreferredSource] = useState<EnergySource>(
    resolvedInitialMode === "fitbit" ? "google" : "manual",
  );
  const [twoWaySync, setTwoWaySync] = useState(Boolean(settings.googleTwoWaySync));
  const [bulkMode, setBulkMode] = useState(Boolean(settings.bulkMode));
  const [primaryRecoverySource, setPrimaryRecoverySource] = useState(settings.primaryRecoverySource ?? "auto");
  const [primaryWorkoutSource, setPrimaryWorkoutSource] = useState(settings.primaryWorkoutSource ?? "auto");
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(settings.autoSyncEnabled !== false);
  const [stepDayMode, setStepDayMode] = useState<"calendar" | "sleep">(settings.stepDayMode === "sleep" ? "sleep" : "calendar");
  const [selectedLlm, setSelectedLlm] = useState<"chatgpt" | "muse">("chatgpt");
  const [owInvite, setOwInvite] = useState<{ code: string; expiresAt: string | null; apiUrl: string | null } | null>(null);

  const [walkingEnabled, setWalkingEnabled] = useState(strainSettings?.walkingEnabled ?? true);
  const [walkingStepThreshold, setWalkingStepThreshold] = useState(
    String(strainSettings?.walkingStepThreshold ?? 10500),
  );
  const [walkingSensitivity, setWalkingSensitivity] = useState<"low" | "normal" | "high">(
    strainSettings?.walkingSensitivity ?? "normal",
  );
  const [walkingMaxPoints, setWalkingMaxPoints] = useState(
    String(strainSettings?.walkingMaxPoints ?? 5),
  );
  const [maxHrBpm, setMaxHrBpm] = useState(
    strainSettings?.maxHrBpm != null ? String(strainSettings.maxHrBpm) : "",
  );
  const [hrAge, setHrAge] = useState(strainSettings?.age != null ? String(strainSettings.age) : "");
  const [hevyRawText, setHevyRawText] = useState("");

  useEffect(() => {
    const nextMode: TrackingMode =
      settings.trackingMode ?? (settings.preferredEnergySource === "google" ? "fitbit" : "manual");
    setTimezone(settings.timezone);
    setTrackingMode(nextMode);
    setPreferredSource(nextMode === "fitbit" ? "google" : "manual");
    setTwoWaySync(Boolean(settings.googleTwoWaySync));
    setBulkMode(Boolean(settings.bulkMode));
    setPrimaryRecoverySource(settings.primaryRecoverySource ?? "auto");
    setPrimaryWorkoutSource(settings.primaryWorkoutSource ?? "auto");
    setAutoSyncEnabled(settings.autoSyncEnabled !== false);
    setStepDayMode(settings.stepDayMode === "sleep" ? "sleep" : "calendar");
    setTargetCalories(String(settings.targetToday));
    setSleepGoalHours(String((settings.sleepGoalMinutes ?? 480) / 60));
  }, [
    settings.timezone,
    settings.sleepGoalMinutes,
    settings.trackingMode,
    settings.preferredEnergySource,
    settings.googleTwoWaySync,
    settings.bulkMode,
    settings.primaryRecoverySource,
    settings.primaryWorkoutSource,
    settings.autoSyncEnabled,
    settings.stepDayMode,
    settings.targetToday,
  ]);

  useEffect(() => {
    if (!strainSettings) return;
    setWalkingEnabled(strainSettings.walkingEnabled);
    setWalkingStepThreshold(String(strainSettings.walkingStepThreshold));
    setWalkingSensitivity(strainSettings.walkingSensitivity);
    setWalkingMaxPoints(String(strainSettings.walkingMaxPoints));
    setMaxHrBpm(strainSettings.maxHrBpm != null ? String(strainSettings.maxHrBpm) : "");
    setHrAge(strainSettings.age != null ? String(strainSettings.age) : "");
  }, [strainSettings]);

  useEffect(() => {
    if (!openWearables?.owUserId) setOwInvite(null);
  }, [openWearables?.owUserId]);

  const [manualDay, setManualDay] = useState(today);
  const [manualTotal, setManualTotal] = useState("");
  const [manualActive, setManualActive] = useState("");
  const [manualSteps, setManualSteps] = useState("");
  const [manualWeight, setManualWeight] = useState("");
  const [importText, setImportText] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const [showDelete, setShowDelete] = useState(false);

  const waistMetric = metrics[0];
  const mcpUrl = configuredMcpUrl || (typeof window !== "undefined" ? `${window.location.origin}/mcp` : "/mcp");

  function selectMode(mode: TrackingMode) {
    setTrackingMode(mode);
    setPreferredSource(mode === "fitbit" ? "google" : "manual");
  }

  function selectBulkMode(nextBulk: boolean) {
    setBulkMode(nextBulk);
    const resolvedMode: TrackingMode = trackingMode === "fitbit" || preferredSource === "google" ? "fitbit" : "manual";
    const resolvedSource: EnergySource = resolvedMode === "fitbit" ? "google" : "manual";
    void onNutritionAction(
      {
        action: "preferences",
        data: {
          timezone: timezone.trim(),
          trackingMode: resolvedMode,
          preferredEnergySource: resolvedSource,
          googleTwoWaySync: twoWaySync,
          bulkMode: nextBulk,
          primaryRecoverySource,
          primaryWorkoutSource,
          autoSyncEnabled,
          stepDayMode,
        },
      },
      nextBulk ? "Bulk mode enabled (green = at/over target, red = under)." : "Cut / Deficit mode enabled (green = under target, red = over).",
    );
  }

  function submitTarget(e: FormEvent) {
    e.preventDefault();
    const cal = Number(targetCalories);
    if (!Number.isInteger(cal) || cal < 500 || cal > 15000) {
      onMessage("Enter a whole-number target between 500 and 15,000 kcal.");
      return;
    }
    void onNutritionAction({ action: "target", data: { effectiveFrom, calories: cal } }, "Calorie target saved.");
  }

  function submitPreferences(e: FormEvent) {
    e.preventDefault();
    const resolvedMode: TrackingMode = trackingMode === "fitbit" || preferredSource === "google" ? "fitbit" : "manual";
    const resolvedSource: EnergySource = resolvedMode === "fitbit" ? "google" : "manual";
    void onNutritionAction(
      {
        action: "preferences",
        data: {
          timezone: timezone.trim(),
          trackingMode: resolvedMode,
          preferredEnergySource: resolvedSource,
          googleTwoWaySync: twoWaySync,
          bulkMode,
          primaryRecoverySource,
          primaryWorkoutSource,
          autoSyncEnabled,
          stepDayMode,
        },
      },
      "Preferences updated.",
    );
  }

  function submitManualEnergy(e: FormEvent) {
    e.preventDefault();
    const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
    const totalKcal = numOrNull(manualTotal);
    const activeKcal = numOrNull(manualActive);
    const steps = numOrNull(manualSteps);
    const weightKg = numOrNull(manualWeight);
    if (totalKcal == null && activeKcal == null && steps == null && weightKg == null) {
      onMessage("Enter at least a Total TDEE (kcal) or Weight (kg) value.");
      return;
    }
    void onNutritionAction(
      {
        action: "energy",
        data: {
          day: manualDay,
          source: "manual",
          totalKcal,
          activeKcal,
          steps: steps == null ? null : Math.round(steps),
          weightKg,
          complete: totalKcal != null,
        },
      },
      "Manual expenditure saved.",
    );
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) {
      onMessage("Select a JSON or CSV export smaller than 2 MB.");
      return;
    }
    const text = await file.text();
    setImportFileName(file.name);
    setImportText(text);
  }

  async function submitHealthFileImport(e: FormEvent) {
    e.preventDefault();
    if (!importText.trim()) {
      onMessage("Select a Google Health / Takeout / Fitbit file or paste saved JSON/CSV.");
      return;
    }
    const saved = await onNutritionAction(
      { action: "import-health-file", rawText: importText },
      "Saved health data imported.",
    );
    if (saved) { setImportText(""); setImportFileName(""); }
  }

  function submitProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const rawBirthDate = String(fields.get("birthDate") ?? "").trim();
    const rawSex = String(fields.get("biologicalSex") ?? "").trim();
    void onSaveTracker(
      {
        action: "settings",
        data: {
          heightCm: fields.get("height") ? Number(fields.get("height")) : null,
          units: fields.get("units"),
          goals: fields.get("goals"),
          birthDate: rawBirthDate || null,
          biologicalSex: rawSex === "male" || rawSex === "female" ? rawSex : null,
        },
      },
      "Body profile saved.",
    );
  }

  async function downloadAll(format: "json" | "csv") {
    if (format === "json") {
      const res = await fetch("/api/nutrition?export=json");
      if (!res.ok) { onMessage("Could not download your export. Please try again."); return; }
      const full = await res.json();
      triggerDownload(JSON.stringify(full, null, 2), "application/json", "mcplogger-export.json");
      return;
    }
    const csvCell = (cell: unknown) => {
      const value = String(cell ?? "");
      const safe = /^[\s]*[=+\-@]|^[\t\r]/.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const data = [
      "date,metric,side,value,unit,note",
      ...tracker.readings.map((row: Reading) =>
        [row.date, row.metric, row.side, row.value, row.metric === "weight" ? "kg" : "cm", row.note]
          .map(csvCell)
          .join(","),
      ),
    ].join("\r\n");
    triggerDownload(data, "text/csv", "mcplogger-measurements.csv");
  }

  const missingWriteScopes = google.connected && (!google.canWriteNutrition || !google.canWriteWeights || !google.canReadSleep);

  if (dataSourcesOpen) {
    return <DataSourcesView settings={settings} day={day} pulse={pulse} busy={busy}
      connected={[...(google.connected ? ["google"] : []), ...(openWearables?.providers ?? []), ...(garminPersonalAvailable ? ["garmin_personal"] : []), ...(hevy?.connected || hevy?.workoutCount ? ["hevy"] : [])]}
      onBack={() => setDataSourcesOpen(false)} onSave={(sourceSettings) =>
        onNutritionAction({ action: "preferences", data: { sourceSettings } }, "Data source settings saved.")} />;
  }

  return (
    <>
      <section className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: ".75rem", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <strong style={{ fontSize: "1rem", overflowWrap: "anywhere" }}>{userName || "Member"}</strong>
          <div style={{ fontSize: ".76rem", color: "var(--muted)" }}>
            Silk Telemetry ·{" "}
            {google.connected && openWearables?.connected
              ? "Google Health + Open Wearables"
              : google.connected
                ? "Google Health connected"
                : openWearables?.connected
                  ? `Open Wearables (${openWearables.accountLabel || "Connected"})`
                  : trackingMode === "manual"
                    ? "Manual TDEE"
                    : "Local"}
            {hevy?.connected ? " · Hevy connected" : ""}
          </div>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: ".45rem" }}>
          {onOpenOnboarding && (
            <button type="button" className="secondary compact" onClick={onOpenOnboarding}>
              Setup guide
            </button>
          )}
          {isOwner && <span className="pill teal-soft">Owner account</span>}
          <span className="pill accent-soft">Pro</span>
        </div>
      </section>

      {isOwner && (
        <a className="settings-support-link card" href="/support#google-access">
          <ShieldCheck size={18} aria-hidden="true" />
          <span><strong>Google Health access</strong><small>Review connections and sync activity</small></span>
          <ChevronRight size={17} aria-hidden="true" />
        </a>
      )}
      <a className="settings-support-link card" href="/support">
        <Bug size={18} aria-hidden="true" />
        <span><strong>Support &amp; feedback</strong><small>Report a bug or suggest a feature</small></span>
        <ChevronRight size={17} aria-hidden="true" />
      </a>

      {/* Nutrition Targets */}
      <SettingsDropdown
        title="Calorie & Macro Targets"
        subtitle={
          bulkMode
            ? "Bulk mode: green when intake meets/exceeds target, red when under target."
            : "Cut / Deficit mode: green when intake stays at/under target, red when over target."
        }
        badge={bulkMode ? "Bulk mode" : "Cut / Deficit"}
        badgeClass={bulkMode ? "accent-soft" : "teal-soft"}
      >
        <div className="segments" role="group" aria-label="Calorie goal mode">
          <button
            type="button"
            aria-pressed={!bulkMode}
            disabled={busy}
            onClick={() => selectBulkMode(false)}
          >
            Cut / Deficit (under = green)
          </button>
          <button
            type="button"
            aria-pressed={bulkMode}
            disabled={busy}
            onClick={() => selectBulkMode(true)}
          >
            Bulk mode (over = green)
          </button>
        </div>
        <MacroTargetEditor initial={settings.macroTargets} today={today} busy={busy} onSave={onNutritionAction} />

        {settings.targets.length > 0 && (
          <div>
            <h3 style={{ fontSize: ".84rem", color: "var(--muted)", marginBottom: ".3rem" }}>Historical targets</h3>
            {settings.targets.map((t) => (
              <div className="list-item" key={t.id}>
                <span className="num">From {t.effectiveFrom}</span>
                <strong className="num">{t.calories.toLocaleString("en-GB")} kcal</strong>
              </div>
            ))}
          </div>
        )}
      </SettingsDropdown>

      <SettingsDropdown title="Sleep goal" subtitle="Personal goal with dated history; used for sleep estimates" badge="Sleep">
        <form onSubmit={(event) => {
          event.preventDefault();
          const minutes = Math.round(Number(sleepGoalHours) * 60);
          if (!Number.isFinite(minutes) || minutes < 240 || minutes > 720 || !sleepGoalFrom) {
            onMessage("Enter a sleep goal from 4 to 12 hours and an effective date.");
            return;
          }
          void onNutritionAction({ action: "preferences", data: { sleepGoalMinutes: minutes, sleepGoalEffectiveFrom: sleepGoalFrom } }, "Sleep goal saved.");
        }}>
          <div className="input-grid">
            <label>Sleep goal (hours)<input type="number" min="4" max="12" step="0.25" inputMode="decimal" value={sleepGoalHours} onChange={(event) => setSleepGoalHours(event.target.value)} required /></label>
            <label>Effective from<input type="date" value={sleepGoalFrom} onChange={(event) => setSleepGoalFrom(event.target.value)} required /></label>
          </div>
          <p className="metric-provenance">A personal planning goal, not a measured sleep requirement. Changes apply from the selected date and preserve earlier goals.</p>
          <Button type="submit" disabled={busy}>Save sleep goal</Button>
        </form>
        {(settings.sleepGoals?.length ?? 0) > 0 && <div>{settings.sleepGoals?.map((goal) => <div className="list-item" key={goal.effectiveFrom}><span>From {goal.effectiveFrom}</span><strong>{Number((goal.goalMinutes / 60).toFixed(2))}h</strong></div>)}</div>}
      </SettingsDropdown>

      {/* Manual Daily Expenditure (TDEE) — promoted clearly ABOVE source selector & Google Health */}
      <SettingsDropdown
        title="Manual Daily Expenditure (TDEE)"
        subtitle="Enter estimated total daily burn (TDEE) for any day without Fitbit"
        badge="Manual TDEE"
      >
        <form onSubmit={submitManualEnergy}>
          <div className="input-grid">
            <label>Date<input type="date" value={manualDay} onChange={(e) => e.target.value && setManualDay(e.target.value)} /></label>
            <label>Total TDEE (kcal)<input inputMode="decimal" value={manualTotal} onChange={(e) => setManualTotal(e.target.value)} placeholder="e.g. 2350" /></label>
            <label>Weight (kg, optional)<input inputMode="decimal" value={manualWeight} onChange={(e) => setManualWeight(e.target.value)} placeholder="e.g. 74.2" /></label>
          </div>
          <details style={{ margin: ".55rem 0 .75rem" }}>
            <summary>Optional active burn &amp; steps</summary>
            <div className="input-grid" style={{ marginTop: ".5rem" }}>
              <label>Active burn (kcal, optional)<input inputMode="decimal" value={manualActive} onChange={(e) => setManualActive(e.target.value)} placeholder="e.g. 480" /></label>
              <label>Steps (optional)<input inputMode="numeric" value={manualSteps} onChange={(e) => setManualSteps(e.target.value)} placeholder="e.g. 9200" /></label>
            </div>
          </details>
          <Button variant="secondary" disabled={busy} type="submit">Save manual expenditure</Button>
        </form>
      </SettingsDropdown>

      <button type="button" className="card card-interactive split-row" onClick={(event) => { event.currentTarget.closest(".silk-overlay")?.scrollTo({ top: 0 }); setDataSourcesOpen(true); }}>
        <strong>Data Sources</strong><ChevronRight size={17} aria-hidden="true" />
      </button>

      {/* Expenditure Source, Multi-Wearable Priority & Timezone */}
      <SettingsDropdown
        title="Wearable Priority, Auto-Sync & Timezone"
        subtitle="Configure live wearable mode, multi-watch priority & background refresh"
        badge={trackingMode === "fitbit" ? "Wearable auto-sync" : "Manual mode"}
        badgeClass={trackingMode === "fitbit" ? "teal-soft" : "accent-soft"}
      >
        <form onSubmit={submitPreferences} style={{ display: "grid", gap: ".75rem", minWidth: 0 }}>
          <div className="segments" role="group" aria-label="Tracking mode">
            <button
              type="button"
              aria-pressed={trackingMode === "manual"}
              onClick={() => selectMode("manual")}
            >
              Manual TDEE entry
            </button>
            <button
              type="button"
              aria-pressed={trackingMode === "fitbit"}
              onClick={() => selectMode("fitbit")}
            >
              Wearable Auto-Sync
            </button>
          </div>
          <div className="input-grid">
            <label>
              Timezone <small>(DST-aware)</small>
              <input value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="Europe/London" />
            </label>
            <label>
              Preferred expenditure mode
              <select
                value={preferredSource}
                onChange={(e) => selectMode(e.target.value === "google" ? "fitbit" : "manual")}
              >
                <option value="manual">Manual TDEE entry</option>
                <option value="google">Live Wearables (Fitbit / Apple Health / Garmin)</option>
              </select>
            </label>
            <label>
              Primary Sleep &amp; Recovery watch
              <select value={primaryRecoverySource} onChange={(e) => setPrimaryRecoverySource(e.target.value)}>
                <option value="auto">Auto (Fitbit &gt; Oura &gt; Whoop &gt; Apple &gt; Garmin)</option>
                <option value="google">Fitbit Air / Google Health</option>
                <option value="apple">Apple Watch (Apple Health)</option>
                <option value="garmin">Garmin</option>
                {garminPersonalAvailable && <option value="garmin_personal">Garmin Personal</option>}
                <option value="oura">Oura Ring</option>
                <option value="whoop">WHOOP</option>
                <option value="health_connect">Android Health Connect</option>
                <option value="samsung">Samsung Health</option>
                <option value="polar">Polar</option>
              </select>
            </label>
            <label>
              Primary Workout &amp; HR watch
              <select value={primaryWorkoutSource} onChange={(e) => setPrimaryWorkoutSource(e.target.value)}>
                <option value="auto">Auto (Apple &gt; Garmin &gt; Polar &gt; Fitbit)</option>
                <option value="apple">Apple Watch (Apple Health)</option>
                <option value="garmin">Garmin</option>
                {garminPersonalAvailable && <option value="garmin_personal">Garmin Personal</option>}
                <option value="google">Fitbit Air / Google Health</option>
                <option value="polar">Polar</option>
                <option value="suunto">Suunto</option>
                <option value="whoop">WHOOP</option>
                <option value="strava">Strava</option>
              </select>
            </label>
            <label>
              Step counting window
              <select value={stepDayMode} onChange={(e) => setStepDayMode(e.target.value as "calendar" | "sleep")}>
                <option value="calendar">Day-to-day (midnight reset)</option>
                <option value="sleep">Sleep-to-sleep (4:00 AM fallback if no sleep)</option>
              </select>
            </label>
          </div>
          {stepDayMode === "sleep" && (
            <p className="search-hint" style={{ margin: 0 }}>
              Steps walked after midnight before you fall asleep (or up to 4:00 AM if no sleep is recorded) count toward the previous day.
            </p>
          )}
          <label className="check-row">
            <input
              type="checkbox"
              checked={autoSyncEnabled}
              onChange={(e) => setAutoSyncEnabled(e.target.checked)}
            />
            Auto-sync wearables quietly on app open, every 15 min &amp; morning rollover
          </label>
          {google.connected && trackingMode === "fitbit" && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={twoWaySync}
                onChange={(e) => setTwoWaySync(e.target.checked)}
              />
              Auto-push logged meals &amp; weights to Google Health (two-way write)
            </label>
          )}
          <details style={{ minWidth: 0 }}>
            <summary style={{ fontSize: ".82rem", fontWeight: 600, cursor: "pointer" }}>
              Wearing two watches? (Dual-wear &amp; swap guide)
            </summary>
            <p style={{ fontSize: ".78rem", color: "var(--muted)", marginTop: ".4rem" }}>
              <strong>Swapping watches</strong> (e.g. taking off Fitbit Air and wearing Apple Watch for runs/gym) fills in missing
              workouts &amp; HR cleanly. <strong>Wearing both simultaneously</strong> is deduplicated automatically (within 10 min / 50%
              overlap) using your Primary Workout watch above so TRIMP strain and steps never double-count. Keep{" "}
              <strong>one consistent sleep watch</strong> overnight so your 28-day HRV/RHR readiness baseline stays comparable.
            </p>
          </details>
          <Button variant="secondary" disabled={busy} type="submit">Save preferences</Button>
        </form>
      </SettingsDropdown>

      {/* Apple Watch, Android Health Connect & Wearables */}
      <SettingsDropdown
        id="open-wearables-settings"
        title="Wearables"
        subtitle="Apple Health, Android and other wearables"
        badge={
          openWearables?.connected
            ? `Connected · ${openWearables.providers.length ? openWearables.providers.map(formatSourceLabel).join(", ") : "Active"}`
            : openWearables?.owUserId
              ? "Waiting for app link"
              : openWearables?.available
                ? "Ready to link"
                : "Unavailable"
        }
        badgeClass={openWearables?.connected ? "teal-soft" : openWearables?.owUserId ? "amber-soft" : ""}
      >
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".65rem", minWidth: 0 }}>
          {!openWearables?.available && (
            <p style={{ fontSize: ".82rem" }}>
              Wearable sync is unavailable right now.
            </p>
          )}

          {openWearables?.available && <details className="ow-guide-box">
            <summary>Set up a Garmin watch</summary>
            <ol className="ow-steps-list">
              <li>Sync your watch in the Garmin Connect app.</li>
              <li>In Garmin Connect, open <strong>More → Settings → Connected Apps</strong>. Enable <strong>Apple Health</strong> on iPhone, or <strong>Health Connect</strong> on Android if available.</li>
              <li>Choose Apple Health or Health Connect in the FitnessTrackr setup guide, then sync from the Open Wearables app.</li>
            </ol>
            <div className="button-row">
              <a href="https://support.garmin.com/en-GB/?faq=lK5FPB9iPF5PXFkIpFlFPA" target="_blank" rel="noreferrer">Garmin guide for iPhone</a>
              <a href="https://support.garmin.com/en-GB/?faq=JToBEy0jfe6pIygark2Ui5" target="_blank" rel="noreferrer">Garmin guide for Android</a>
            </div>
          </details>}

          {openWearables?.available && (
            <>
              {openWearables.owUserId && (
                <div style={{ display: "grid", gap: ".4rem", fontSize: ".82rem", color: "var(--muted)", minWidth: 0 }}>
                  <div>
                    Status: <strong style={{ color: "var(--text)" }}>{openWearables.status ?? "pending"}</strong> · Last sync:{" "}
                    <strong style={{ color: "var(--text)" }}>{fmtRelativeSync(openWearables.lastSync)}</strong>
                  </div>
                  {openWearables.providers.length > 0 && (
                    <div className="button-row">
                      {openWearables.providers.map((p) => (
                        <span key={p} className="pill teal-soft">
                          {formatSourceLabel(p)}
                        </span>
                      ))}
                    </div>
                  )}
                  {openWearables.lastError && (
                    <div style={{ color: "var(--danger-fg)", overflowWrap: "anywhere" }}>
                      Last error: {openWearables.lastError}
                    </div>
                  )}
                </div>
              )}

              {!openWearables.connected && <OpenWearablesGuide
                openWearables={openWearables}
                invite={owInvite}
                busy={busy}
                onGenerateInvite={
                  onCreateOpenWearablesInvite
                    ? async (reset?: boolean) => {
                        const invite = await onCreateOpenWearablesInvite(reset);
                        if (invite) setOwInvite(invite);
                      }
                    : undefined
                }
                onMessage={onMessage}
                formatExpiry={fmtRelativeSync}
              />}

              {openWearables.owUserId && openWearables.lastError && onSyncOpenWearables && (
                <div className="button-row">
                  <button type="button" className="secondary compact" disabled={busy} onClick={() => void onSyncOpenWearables(3)}>
                    <RefreshCw size={14} /> Sync now (3d)
                  </button>
                  <button type="button" className="secondary compact" disabled={busy} onClick={() => void onSyncOpenWearables(14)}>
                    Pull 14 days
                  </button>
                </div>
              )}

              {openWearables.owUserId && onDisconnectOpenWearables && (
                <button
                  type="button"
                  className="danger compact"
                  style={{ justifySelf: "start" }}
                  disabled={busy}
                  onClick={() => void onDisconnectOpenWearables()}
                >
                  Disconnect Open Wearables
                </button>
              )}
            </>
          )}
        </div>
      </SettingsDropdown>

      {/* Google Health / Fitbit Air Two-Way Integration & Saved File Importer */}
      <SettingsDropdown
        title="Google Health (Fitbit Air)"
        detailsRef={googlePanel}
        defaultOpen={openGoogle}
        subtitle="Activity, sleep, recovery and health data"
        badge={google.status === "reconnect_required" ? "Reconnect needed"
          : google.connected ? trackingMode === "fitbit" ? "Connected · Active" : "Connected · Manual mode"
            : !google.available || google.access?.mode === "disabled" ? "Unavailable"
              : google.access?.status === "approved" || google.access?.mode === "public" ? "Ready to connect"
                : google.access?.status === "pending" ? "Request pending" : "Invite-only"}
        badgeClass={google.status === "reconnect_required" ? "amber-soft" :
          google.connected ? (trackingMode === "fitbit" ? "teal-soft" : "amber-soft") : ""}
      >
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".65rem", minWidth: 0 }}>
          {google.connected && (
            <div style={{ display: "grid", gap: ".45rem", fontSize: ".82rem", color: "var(--muted)" }}>
              <div>
                {google.accountLabel && (
                  <>
                    Account: <strong style={{ color: "var(--text)" }}>{google.accountLabel}</strong> ·{" "}
                  </>
                )}
                Status: <strong style={{ color: "var(--text)" }}>{google.status === "reconnect_required" ? "Reconnect needed" : google.status}</strong> · Last sync:{" "}
                <strong style={{ color: "var(--text)" }}>{fmtRelativeSync(google.lastSync)}</strong>
              </div>
              <div className="button-row">
                <span className="pill accent-soft">Read TDEE &amp; Steps</span>
                <span className={`pill ${google.canReadSleep ? "teal-soft" : "amber-soft"}`}>
                  {google.canReadSleep ? "Read Sleep (Fitbit Air)" : "Sleep read needs reconnect"}
                </span>
                <span className={`pill ${google.canReadWeights ? "teal-soft" : ""}`}>
                  {google.canReadWeights ? "Read Weights & Height" : "Weights read off"}
                </span>
                <span className={`pill ${google.canWriteWeights ? "teal-soft" : "amber-soft"}`}>
                  {google.canWriteWeights ? "Write Weights" : "Write Weights needs reconnect"}
                </span>
                <span className={`pill ${google.canWriteNutrition ? "teal-soft" : "amber-soft"}`}>
                  {google.canWriteNutrition ? "Write Meals" : "Write Meals needs reconnect"}
                </span>
              </div>
              {google.mealSync && <div aria-live="polite" role="status">
                <p>Meal sync: {google.mealSync.pending} queued · {google.mealSync.failed} need attention · {google.mealSync.verified ?? 0} verified in Google</p>
                {google.mealSync.lastVerifiedAt && <p>Last verified: {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: settings.timezone }).format(new Date(google.mealSync.lastVerifiedAt))}</p>}
                {google.mealSync.lastError && google.status !== "reconnect_required" && <p style={{ color: "var(--danger-fg)" }}>{google.mealSync.lastError} Use Sync Now to retry.</p>}
              </div>}
              {google.status === "reconnect_required"
                ? <p role="status">Google sign-in has expired or was revoked. Reconnect with the same account to resume sync. Your synced history is still here.</p>
                : google.lastError && <div style={{ color: "var(--danger-fg)" }}>Last error: {google.lastError}</div>}
            </div>
          )}

          {!google.connected && <GoogleAccessPanel
            google={google}
            connectHref={twoWaySync ? "/api/integrations/google/connect?write=1" : "/api/integrations/google/connect"}
          />}

          {google.connected && (
            <div style={{ display: "grid", gap: ".75rem" }}>
              {google.status !== "reconnect_required" && <div className="button-row">
                <button
                  type="button"
                  className="secondary compact"
                  disabled={busy || googleSyncPct != null}
                  onClick={() => void onSyncGoogle(14)}
                >
                  <RefreshCw size={14} className={googleSyncPct != null ? "spin" : undefined} />{" "}
                  {googleSyncPct != null ? (
                    <>
                      Syncing <span className="num">{googleSyncPct}%</span>
                    </>
                  ) : (
                    "Pull 14 days"
                  )}
                </button>
                <button
                  type="button"
                  className="secondary compact"
                  disabled={busy || googleSyncPct != null}
                  onClick={() => void onSyncGoogle(30)}
                >
                  Pull 30 days
                </button>
                {google.canWriteNutrition && (
                  <>
                    <button type="button" className="secondary compact" disabled={busy} onClick={() => void onPushGoogle(14)}>
                      <TwoWaySyncIcon size={14} /> {busy ? "Working…" : "Sync Now"}
                    </button>
                    <button type="button" className="secondary compact" disabled={busy} onClick={() => void onPushGoogle(0)}>
                      Backfill all meals
                    </button>
                  </>
                )}
              </div>}

              {google.available && (
                <div style={{ display: "grid", gap: ".32rem" }}>
                  <a
                    href={
                      missingWriteScopes || twoWaySync || google.canWriteNutrition || google.canWriteWeights
                        ? "/api/integrations/google/connect?write=1"
                        : "/api/integrations/google/connect"
                    }
                    className="success-btn wide"
                  >
                    <RefreshCw size={15} />
                    {missingWriteScopes && google.status !== "reconnect_required"
                      ? "Reconnect for sleep & 2-way permissions (keep data)"
                      : "Reconnect Google Health (keep data)"}
                  </a>
                  <p className="muted" style={{ fontSize: ".74rem", margin: 0 }}>
                    Refreshes your Google sign-in and scopes without deleting synced history.
                  </p>
                </div>
              )}

              <div className="danger-zone-box" role="region" aria-label="Remove Google Health connection">
                <div className="danger-zone-head">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>Danger zone</span>
                </div>
                <p className="danger-zone-copy">
                  Warning: Removing your connection deletes all synced Google Health calories, sleep, recovery vitals,
                  heart-rate samples, and workouts from FitnessTrackr.
                </p>
                <button
                  type="button"
                  className="danger wide"
                  style={{ marginTop: 0 }}
                  disabled={busy}
                  onClick={() => void onDisconnectGoogle()}
                >
                  Remove connection &amp; delete all Google Health data
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Saved Google Health / Google Takeout / Fitbit Export Importer */}
        <form onSubmit={submitHealthFileImport} style={{ borderTop: "1px solid var(--border)", paddingTop: ".9rem" }}>
          <div>
            <h3>Import Saved Health Data (Google Health / Takeout / Fitbit)</h3>
            <p style={{ fontSize: ".79rem" }}>
              Upload or paste saved JSON or CSV exports. Weights sync into Measurements &amp; Trends without overwriting manual scale entries.
            </p>
          </div>
          <label className="drop-zone">
            <span style={{ display: "inline-flex", alignItems: "center", gap: ".4rem" }}>
              <Upload size={15} /> {importFileName ? `Selected: ${importFileName}` : "Choose saved .json or .csv file"}
            </span>
            <input type="file" accept=".json,.csv,application/json,text/csv" onChange={(e) => void handleFileSelect(e)} />
          </label>
          <label>
            Or paste JSON / CSV payload
            <textarea
              rows={3}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='Date,Calories Burned,Active Calories,Steps,Weight kg'
            />
          </label>
          <Button variant="secondary" disabled={busy} type="submit">Import saved health data</Button>
        </form>
      </SettingsDropdown>

      {isOwner && garminPersonalAvailable && <SettingsDropdown id="garmin-personal-settings" title="Garmin Personal" subtitle="Sync directly from your Garmin account">
        <p>Sync the last 14 days of workouts, activity and sleep from your Garmin account.</p>
        <p>Use Live Wearables mode to show these metrics. If your watch also sends data to Apple Health or Garmin through Open Wearables, choose your primary route in Data Sources.</p>
        <div className="button-row">
          <Button variant="secondary" disabled={busy} type="button" onClick={() => void onNutritionAction({ action: "sync-garmin-personal" }, "No Garmin records found in the last 14 days.")}>Sync Garmin Personal</Button>
          <a href="https://developer.garmin.com/gc-developer-program/personal/personal-faq/" target="_blank" rel="noreferrer">Get a Personal API key</a>
        </div>
      </SettingsDropdown>}

      <SettingsDropdown id="myfitnesspal-settings" title="MyFitnessPal" subtitle="Import meal summaries from your nutrition history">
        <form onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const file = new FormData(form).get("nutritionCsv");
          if (!(file instanceof File) || !file.size || file.size > 500_000) {
            onMessage("Choose a Nutrition CSV file under 500 KB.");
            return;
          }
          try {
            if (await onNutritionAction({ action: "import-myfitnesspal", rawText: await file.text() }, "MyFitnessPal import complete.")) form.reset();
          } catch {
            onMessage("Could not read the Nutrition CSV.");
          }
        }}>
          <ol className="ow-steps-list">
            <li>In MyFitnessPal Premium or Premium+, open <strong>Nutrition → Export</strong> from the More or Profile menu. On the website, use <strong>Reports → Export</strong>.</li>
            <li>Choose a date range and request the export. Open the ZIP from your email and find the <strong>Nutrition</strong> CSV.</li>
            <li>Choose that CSV below, then tap <strong>Import meal summaries</strong>.</li>
          </ol>
          <p>The export contains meal totals. Dates with other diary entries are skipped. Meals without a time use standard meal times.</p>
          <label className="drop-zone">
            <span>Choose Nutrition CSV</span>
            <input type="file" name="nutritionCsv" accept=".csv,text/csv" required />
          </label>
          <div className="button-row">
            <Button variant="secondary" disabled={busy} type="submit">Import meal summaries</Button>
            <a href="https://support.myfitnesspal.com/hc/en-us/articles/360032273352" target="_blank" rel="noreferrer">Export instructions</a>
          </div>
        </form>
      </SettingsDropdown>

      {/* Hevy Strength Training Integration */}
      <SettingsDropdown
        id="hevy-settings"
        title="Hevy Strength Integration"
        subtitle="Syncs resistance workouts, sets, reps, weights & RPE and pairs with wearable HR"
        badge={
          hevy?.connected
            ? hevy.accountLabel
              ? `Connected · ${hevy.accountLabel}`
              : "Connected"
            : hevy?.oauthAvailable
              ? (hevy.workoutCount > 0 ? "Not connected" : "Ready to link")
              : "CSV / JSON Import"
        }
        badgeClass={hevy?.connected ? "teal-soft" : ""}
      >
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".65rem", minWidth: 0 }}>
          <div className="muted" style={{ fontSize: ".82rem" }}>
            {hevy?.accountLabel && (
              <>
                Account: <strong style={{ color: "var(--text)" }}>{hevy.accountLabel}</strong> ·{" "}
              </>
            )}
            Workouts stored: <strong style={{ color: "var(--text)" }}>{hevy?.workoutCount ?? 0}</strong>
            {hevy?.lastSync && (
              <>
                {" "}· Last sync: <strong style={{ color: "var(--text)" }}>{fmtRelativeSync(hevy.lastSync)}</strong>
              </>
            )}
            {hevy?.lastError && (
              <div style={{ color: "var(--danger-fg)", marginTop: ".25rem" }}>Last error: {hevy.lastError}</div>
            )}
          </div>

          <div className="button-row">
            {hevy?.oauthAvailable && !hevy.connected && (
              <a className="unlock-btn" href="/api/integrations/hevy/connect">
                Connect Hevy OAuth
              </a>
            )}
            {hevy?.connected && onSyncHevy && (
              <button type="button" className="secondary compact" disabled={busy} onClick={() => void onSyncHevy()}>
                <RefreshCw size={14} /> Sync Hevy
              </button>
            )}
            {hevy?.connected && onDisconnectHevy && (
              <button type="button" className="danger compact" disabled={busy} onClick={() => void onDisconnectHevy()}>
                Disconnect Hevy
              </button>
            )}
          </div>

          {onImportHevy && (
            <div style={{ display: "grid", gap: ".55rem", borderTop: "1px solid var(--border)", paddingTop: ".75rem" }}>
              <strong style={{ fontSize: ".84rem" }}>Import Hevy CSV or JSON export (works on Hevy Free)</strong>
              <input
                type="file"
                accept=".csv,.json,text/csv,application/json"
                onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const text = await file.text();
                  setHevyRawText(text);
                  await onImportHevy(text);
                  e.target.value = "";
                }}
              />
              <textarea
                rows={3}
                placeholder="Or paste Hevy CSV / JSON export here…"
                value={hevyRawText}
                onChange={(e) => setHevyRawText(e.target.value)}
              />
              <button
                type="button"
                className="secondary compact"
                disabled={busy || !hevyRawText.trim()}
                onClick={async () => {
                  const ok = await onImportHevy(hevyRawText);
                  if (ok) setHevyRawText("");
                }}
              >
                <Upload size={14} /> Import pasted Hevy data
              </button>
            </div>
          )}
        </div>
      </SettingsDropdown>

      {/* Training & Strain -> Walking Contribution & HR Zones */}
      <SettingsDropdown
        id="strain-walking-settings"
        title="Training & Strain · Walking Contribution"
        subtitle="Set your daily step goal, walking contribution and heart rate zones"
        badge={walkingEnabled ? "Walking enabled" : "Walking off"}
        badgeClass={walkingEnabled ? "teal-soft" : ""}
        defaultOpen={openStepGoal}
      >
        <form
          style={{ display: "grid", gap: ".75rem" }}
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            if (!onSaveStrainSettings) return;
            await onSaveStrainSettings({
              walkingEnabled,
              walkingStepThreshold: Number(walkingStepThreshold),
              walkingSensitivity,
              walkingMaxPoints: Math.max(0, Math.min(15, Number(walkingMaxPoints) || 5)),
              maxHrBpm: maxHrBpm.trim() ? Number(maxHrBpm) : null,
              age: hrAge.trim() ? Number(hrAge) : null,
            });
          }}
        >
          <label className="check-row" style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
            <input
              type="checkbox"
              checked={walkingEnabled}
              onChange={(e) => setWalkingEnabled(e.target.checked)}
            />
            <span>Include eligible non-workout walking in Overall Strain</span>
          </label>

          <div className="field-grid">
            <label>
              Daily step goal ({Number(walkingStepThreshold || 0).toLocaleString("en-GB")} steps)
              <input
                type="range"
                min={0}
                max={25000}
                step={500}
                value={walkingStepThreshold}
                onChange={(e) => setWalkingStepThreshold(e.target.value)}
              />
              <input
                ref={stepGoalInput}
                type="number"
                min={0}
                max={25000}
                step={1}
                required
                value={walkingStepThreshold}
                onChange={(e) => setWalkingStepThreshold(e.target.value)}
                aria-label="Daily step goal"
                aria-describedby="step-goal-help"
              />
            </label>

            <label>
              Walking Sensitivity
              <select
                value={walkingSensitivity}
                onChange={(e) => setWalkingSensitivity(e.target.value as "low" | "normal" | "high")}
              >
                <option value="low">Low</option>
                <option value="normal">Normal (Default)</option>
                <option value="high">High</option>
              </select>
            </label>

            <label>
              Max Walking Points Cap (0–15)
              <input
                type="number"
                min={0}
                max={15}
                step={0.5}
                value={walkingMaxPoints}
                onChange={(e) => setWalkingMaxPoints(e.target.value)}
              />
            </label>

            <label>
              Known Max HR (bpm, optional)
              <input
                type="number"
                min={120}
                max={230}
                placeholder="e.g. 192"
                value={maxHrBpm}
                onChange={(e) => setMaxHrBpm(e.target.value)}
              />
            </label>

            <label>
              Age (for HR zone estimate if Max HR unset)
              <input
                type="number"
                min={13}
                max={100}
                placeholder="e.g. 28"
                value={hrAge}
                onChange={(e) => setHrAge(e.target.value)}
              />
            </label>
          </div>

          <p id="step-goal-help" className="muted" style={{ fontSize: ".78rem", margin: 0 }}>
            Days up to {STEP_GOAL_TOLERANCE_PERCENT}% below your step goal still count as green in the Consistency Calendar.
          </p>
          <p className="muted" style={{ fontSize: ".78rem", margin: 0 }}>
            Only non-workout steps above your daily threshold contribute (capped at {walkingMaxPoints || 5} pts). Steps recorded during logged workouts are excluded when interval data is available so exercise is never double-counted. If Max HR is blank, zones use an{" "}
            <strong>Age-based estimate (220 − age)</strong> or a 190 bpm default.
          </p>

          <div className="button-row">
            <Button type="submit" disabled={busy || !onSaveStrainSettings}>
              Save strain &amp; walking settings
            </Button>
          </div>
        </form>
      </SettingsDropdown>

      {/* Meal & Weigh-in Reminders */}
      <SettingsDropdown
        detailsRef={notifications}
        defaultOpen={openNotifications}
        title="Reminders & Notifications"
        subtitle="Meal reminders and daily streaks"
        badge="Push alerts"
      >
        <ReminderSettings />
      </SettingsDropdown>

      {/* Private MCP / AI Assistants (LLMs) */}
      <SettingsDropdown
        title="AI Assistants · LLMs (MCP)"
        subtitle="Connect ChatGPT, Meta Muse, or compatible OAuth 2.1 MCP assistants"
        badge={mcpEnabled ? "Enabled" : "Disabled"}
        badgeClass={mcpEnabled ? "accent-soft" : ""}
      >
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".65rem", minWidth: 0 }}>
          <div className="button-row" role="tablist" aria-label="Choose AI assistant">
            <button
              type="button"
              role="tab"
              aria-selected={selectedLlm === "chatgpt"}
              className={selectedLlm === "chatgpt" ? "compact" : "secondary compact"}
              onClick={() => setSelectedLlm("chatgpt")}
            >
              ChatGPT
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedLlm === "muse"}
              className={selectedLlm === "muse" ? "compact" : "secondary compact"}
              onClick={() => setSelectedLlm("muse")}
            >
              Meta Muse
            </button>
          </div>
          <div className="mono-box">{mcpUrl}</div>
          {selectedLlm === "chatgpt" ? (
            <details style={{ minWidth: 0 }}>
              <summary>Connect on ChatGPT web first, then use on your phone</summary>
              <p style={{ marginTop: ".45rem" }}><a href="/connect" target="_blank" rel="noreferrer">Open the connection guide and plugin download</a></p>
              <ol className="connector-steps">
                <li><a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">Use this link to open ChatGPT on the web and add FitnessTrackr</a>. Select +, then Add custom MCP server.</li>
                <li>Use the connection URL here: <code>{mcpUrl}</code>. Choose OAuth with automatic client registration, then create the plugin.</li>
                <li>Sign in to FitnessTrackr and approve the read and meal logging permissions.</li>
                <li>After connecting on the web, open the ChatGPT phone app with the same account. Enable FitnessTrackr in a new chat.</li>
                <li>Upload a meal photo and ask “Estimate this meal, then log it.” Check that the reply includes a saved meal ID.</li>
              </ol>
              <p className="search-hint">Custom MCP setup is done on the web. Plugin availability on mobile depends on your account and workspace. If this endpoint is disabled, it must be enabled before connecting.</p>
              <a href="https://learn.chatgpt.com/docs/plugins" target="_blank" rel="noreferrer">ChatGPT plugin instructions</a>
            </details>
          ) : (
            <details open style={{ minWidth: 0 }}>
              <summary>Connect Meta Muse using Custom Connector or Muse Platform</summary>
              <p style={{ marginTop: ".45rem" }}><a href="/connect" target="_blank" rel="noreferrer">Open the AI assistant connection guide</a> · <a href="https://ai.meta.com/muse/" target="_blank" rel="noreferrer">Meta Muse</a></p>
              <ol className="connector-steps">
                <li>
                  <strong>Option A (Fastest — via Muse chat):</strong> Open <a href="https://ai.meta.com/muse/" target="_blank" rel="noreferrer">Meta Muse</a>, copy the setup prompt below, and paste it into a chat to create a remote Streamable HTTP connector.
                </li>
                <li>
                  <strong>Option B (Via Muse Settings):</strong> Open Muse → <strong>Settings → Connectors → Add custom connector</strong>, enter <code>{mcpUrl}</code>, and choose <strong>OAuth</strong>.
                </li>
                <li>Sign in to FitnessTrackr and approve permissions (<code>fitness:read</code>, <code>fitness:write</code>, <code>offline_access</code>).</li>
                <li>Try asking “What have I eaten today?” or upload a meal photo and ask “Estimate this meal, then log it.”</li>
              </ol>
              <pre className="prompt-preview-box" style={{ marginTop: ".5rem" }}>{buildMuseSetupPrompt(mcpUrl)}</pre>
              <p className="search-hint" style={{ marginTop: ".45rem" }}>
                Want to publish to the public Meta Muse directory? Submit this same MCP URL via the <a href="https://platform.muse.ai" target="_blank" rel="noreferrer">Muse Connector Platform</a> (Meta’s test and production OAuth callbacks are already enabled).
              </p>
            </details>
          )}
          <details style={{ minWidth: 0 }}>
            <summary>View AI meal-logging instructions</summary>
            <pre className="prompt-preview-box" style={{ marginTop: ".5rem" }}>{LLM_MCP_INSTRUCTIONS}</pre>
          </details>
          <div className="button-row">
            <button
              type="button"
              className="secondary compact"
              onClick={async () => {
                try { await navigator.clipboard.writeText(mcpUrl); onMessage("MCP URL copied."); }
                catch { onMessage("Copy was blocked. Select the MCP URL above and copy it."); }
              }}
            >
              <Copy size={14} /> Copy MCP URL
            </button>
            {selectedLlm === "muse" && (
              <button
                type="button"
                className="secondary compact"
                onClick={async () => {
                  try { await navigator.clipboard.writeText(buildMuseSetupPrompt(mcpUrl)); onMessage("Meta Muse setup prompt copied."); }
                  catch { onMessage("Copy was blocked. Copy the prompt box above manually."); }
                }}
              >
                <Copy size={14} /> Copy Muse setup prompt
              </button>
            )}
            <button
              type="button"
              className="secondary compact"
              onClick={async () => {
                try { await navigator.clipboard.writeText(LLM_MCP_INSTRUCTIONS); onMessage("Meal-logging instructions copied."); }
                catch { onMessage("Copy was blocked. Open instructions above to copy manually."); }
              }}
            >
              <Copy size={14} /> Copy meal-logging instructions
            </button>
            <button
              type="button"
              className="danger compact"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Revoke all active AI assistant (ChatGPT / Meta Muse / MCP) tokens and consents?")) {
                  void onNutritionAction({ action: "revoke-mcp" }, "All MCP tokens and consents revoked.");
                }
              }}
            >
              Revoke MCP access
            </button>
          </div>
          {audit.length > 0 && (
            <details style={{ minWidth: 0 }}>
              <summary>Recent MCP tool activity ({audit.length})</summary>
              {audit.map((ev) => (
                <div className="list-item" key={ev.id}>
                  <span>
                    <code>{ev.tool}</code>
                    {ev.summary && <small className="row-note">{ev.summary}</small>}
                  </span>
                  <span style={{ fontSize: ".75rem", color: "var(--muted)" }}>{fmtRelativeSync(ev.createdAt)}</span>
                </div>
              ))}
            </details>
          )}
        </div>
      </SettingsDropdown>

      {/* Body Profile */}
      <SettingsDropdown
        title="Body Profile"
        subtitle="Height, measurement units (metric/imperial) & personal goals"
        badge={tracker.settings.units === "imperial" ? "Imperial" : "Metric"}
      >
        <form onSubmit={submitProfile} method="post">
          <div className="input-grid">
            <label>
              Height (cm)
              <input name="height" type="number" inputMode="decimal" min="1" max="300" step="0.1" defaultValue={tracker.settings.heightCm ?? ""} />
            </label>
            <label>
              Measurement units
              <select name="units" defaultValue={tracker.settings.units}>
                <option value="metric">Metric (cm, kg)</option>
                <option value="imperial">Imperial (in, lb)</option>
              </select>
            </label>
            <label>
              Birth date (for Biological Age)
              <input name="birthDate" type="date" max={today} defaultValue={tracker.settings.birthDate ?? ""} />
            </label>
            <label>
              Biological sex (for VO2 &amp; Healthspan)
              <select name="biologicalSex" defaultValue={tracker.settings.biologicalSex ?? ""}>
                <option value="">Not set</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </label>
          </div>
          <label>
            Goals
            <textarea name="goals" maxLength={2000} rows={2} defaultValue={tracker.settings.goals} />
          </label>
          {tracker.settings.heightCm && (
            <p style={{ fontSize: ".82rem" }}>
              Waist reference (half of height) ·{" "}
              <strong className="num">
                {displayValue(tracker.settings.heightCm / 2, waistMetric, tracker.settings.units).toFixed(1)}{" "}
                {displayUnit(waistMetric, tracker.settings.units)}
              </strong>
            </p>
          )}
          <Button disabled={busy} type="submit">Save profile</Button>
        </form>
      </SettingsDropdown>

      <Passkeys open={openPasskeys} onMessage={onMessage} />
      <PasswordSecurity emailResetEnabled={Boolean(emailResetEnabled)} onMessage={onMessage} />

      {/* Methodology & Calculation Guide */}
      <SettingsDropdown
        title="How Everything Is Calculated"
        subtitle="Data requirements, estimates and limitations"
        badge="Guide"
      >
        <div className="calc-guide-list">
          <div className="calc-guide-item">
            <strong>Readiness estimate</strong>
            <p>A completed main sleep, HRV, resting heart rate and enough fresh, prior personal observations are required. Missing sleep, missing inputs, calibration and stale baselines are shown separately. The versioned score is a transparent product estimate, not a measurement of recovery or a clinical assessment. A previous sleep keeps its original date.</p>
          </div>
          <div className="calc-guide-item">
            <strong>Daily strain and guidance</strong>
            <p>Combines recorded working-set effort, observed heart-rate load and eligible walking steps into an estimated 0–100 index. Heart-rate coverage and inferred contributions remain distinct. Working sets, repetitions, available load and effort are context, not a direct measurement of tissue fatigue. Personalized guidance is withheld when readiness is unavailable.</p>
          </div>
          <div className="calc-guide-item">
            <strong>Recent training load</strong>
            <p>Compares short-term and longer-term exponentially weighted workload. Missing days are not confirmed rest. Calibration and limited history reduce what can be assessed. Load ratios describe recent training patterns; they do not diagnose overtraining, predict injury or guarantee fitness improvements.</p>
          </div>
          <div className="calc-guide-item">
            <strong>Muscle training map</strong>
            <p>Maps known exercises to primary and secondary muscle groups and shows recorded training history. Unmapped movements and unobserved muscles stay unknown. Training exposure is not a measurement of muscle repair; the map does not claim a physiological recovery percentage.</p>
          </div>
          <div className="calc-guide-item">
            <strong>Sleep, debt and schedule</strong>
            <p>Uses your configured, historical sleep goal and observed duration; known awake time also contributes to the sleep estimate. Deep/REM observations are displayed separately because consumer stage estimates do not justify a universal ideal percentage. Missing stages or awake time are not filled with favourable defaults. Main sleep and naps retain their sessions; debt reports history coverage. The sleep plan uses your dated goal; it does not claim that a fixed extra allowance repays biological sleep debt. Schedule variability is not a fully observed 24-hour Sleep Regularity Index. Times use your configured timezone.</p>
          </div>
          <div className="calc-guide-item">
            <strong>Experimental energy and HR elevation</strong>
            <p>The energy index needs valid sleep/readiness inputs and observed heart rate. HR elevation summarizes available non-workout, non-sleep observations; it does not measure psychological stress. Wear gaps remain unknown. Vital comparisons require a fresh personal baseline and describe deviations, not illness probability.</p>
          </div>
          <div className="calc-guide-item">
            <strong>Fitness references and unsupported predictions</strong>
            <p>Provider VO₂ max is an estimate whose method and age affect comparisons with population references. Biological age, pace of ageing and future readiness percentages are unavailable pending validation. Habit comparisons are exploratory associations, not proof that a habit caused a recovery change. Consumer sleep stages also carry measurement uncertainty.</p>
          </div>
        </div>
      </SettingsDropdown>

      {/* Data Export & Account */}
      <SettingsDropdown
        title="Your Data & Account"
        subtitle="Export JSON/CSV backups, sign out, or delete account"
        badge="Account"
      >
        <div className="button-row">
          <button type="button" className="secondary" onClick={() => void downloadAll("json")}>
            <ArrowDownToLine size={17} /> Full Export (JSON)
          </button>
          <button type="button" className="secondary" onClick={() => void downloadAll("csv")}>
            <ArrowDownToLine size={17} /> Measurements (CSV)
          </button>
        </div>
        <button type="button" className="secondary wide" onClick={async () => { await clearBrowserCache(); onMessage("Saved data cleared from this device. Your server records are unchanged."); }}>Clear this device’s cache</button>
        <button
          type="button"
          className="secondary wide"
          onClick={async () => {
            const result = await authClient.signOut({});
            if (result.error) onMessage("Could not sign out.");
            else { await clearBrowserCache(); location.reload(); }
          }}
        >
          Sign out
        </button>
        <button type="button" className="danger wide" onClick={() => setShowDelete(!showDelete)}>
          Delete my account and data
        </button>
        {showDelete && (
          <form
            style={{ marginTop: ".75rem" }}
            onSubmit={(event) => {
              event.preventDefault();
              const confirmation = new FormData(event.currentTarget).get("confirmation");
              void onSaveTracker({ action: "delete-account", confirmation }, "");
            }}
            method="post"
          >
            <label>
              Type DELETE to permanently remove your account and all data.
              <input name="confirmation" required pattern="DELETE" autoComplete="off" />
            </label>
            <Button variant="destructive" disabled={busy} type="submit">
              Confirm deletion
            </Button>
          </form>
        )}
      </SettingsDropdown>
    </>
  );
}

function SettingsDropdown({
  id,
  detailsRef,
  title,
  subtitle,
  badge,
  badgeClass = "",
  defaultOpen = false,
  children,
}: {
  id?: string;
  detailsRef?: Ref<HTMLDetailsElement>;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeClass?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="card settings-accordion" id={id} ref={detailsRef} open={defaultOpen}>
      <summary className="settings-accordion-summary">
        <div className="settings-accordion-title">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="settings-accordion-right">
          {badge && <span className={`pill ${badgeClass}`}>{badge}</span>}
          <ChevronDown size={18} className="settings-accordion-chevron" aria-hidden="true" />
        </div>
      </summary>
      <div className="settings-accordion-body">{children}</div>
    </details>
  );
}

function Passkeys({ open, onMessage }: { open?: boolean; onMessage: (message: string) => void }) {
  const keys = authClient.useListPasskeys();
  const panel = useRef<HTMLDetailsElement>(null);
  const [adding, setAdding] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) panel.current?.scrollIntoView({ block: "start" });
  }, [open]);

  async function addPasskey() {
    setError("");
    setNeedsSignIn(false);
    if (!window.isSecureContext || !window.PublicKeyCredential) {
      setError("Open FitnessTrackr in Safari or Chrome to add a passkey.");
      return;
    }
    setAdding(true);
    try {
      const result = await authClient.passkey.addPasskey({});
      const code = result?.error && "code" in result.error ? result.error.code : undefined;
      if (code === "SESSION_NOT_FRESH" || code === "SESSION_REQUIRED" || result?.error?.status === 401) {
        setNeedsSignIn(true);
      } else if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" || code === "PREVIOUSLY_REGISTERED") {
        setError("This passkey is already saved.");
      } else if (code === "CHALLENGE_NOT_FOUND" || code === "ERROR_CEREMONY_ABORTED") {
        setError("Passkey setup ended. Tap Add passkey to start again.");
      } else if (code === "ERROR_INVALID_RP_ID" || code === "ERROR_INVALID_DOMAIN") {
        setError("Open FitnessTrackr in Safari or Chrome at the address you use to sign in.");
      } else if (result?.error || !result?.data) {
        setError("Could not add the passkey. Try again or open FitnessTrackr in Safari or Chrome.");
      } else {
        onMessage("Passkey added.");
      }
    } catch {
      setError("Could not reach FitnessTrackr. Try again.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <SettingsDropdown
      title="Passkeys"
      detailsRef={panel}
      defaultOpen={open}
      subtitle="Biometric & hardware security keys for passwordless sign-in"
      badge={keys.data ? `${keys.data.length} saved` : "Security"}
    >
      {keys.isPending && <p>Loading passkeys…</p>}
      {keys.error && <p>Could not load passkeys.</p>}
      {keys.data?.map((key) => (
        <div className="list-item" key={key.id}>
          <span>{key.name || "Passkey"}</span>
          <button
            type="button"
            className="secondary compact"
            onClick={async () => {
              if (!window.confirm("Remove this passkey?")) return;
              const result = await authClient.passkey.deletePasskey({ id: key.id });
              onMessage(result.error ? "Could not remove passkey." : "Passkey removed.");
            }}
          >
            Remove
          </button>
        </div>
      ))}
      {needsSignIn ? (
        <div role="status">
          <p>Sign in again to confirm it’s you before adding a passkey.</p>
          <a className="unlock-btn" href="/sign-in?for=passkey">Sign in again</a>
        </div>
      ) : (
        <button type="button" className="secondary wide" disabled={adding} onClick={() => void addPasskey()}>
          <Fingerprint size={18} /> {adding ? "Adding passkey…" : "Add passkey"}
        </button>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </SettingsDropdown>
  );
}

function PasswordSecurity({
  emailResetEnabled,
  onMessage,
}: {
  emailResetEnabled: boolean;
  onMessage: (message: string) => void;
}) {
  const session = authClient.useSession();
  const userEmail = (session.data as unknown as { user?: { email?: string | null } } | null)?.user?.email ?? null;
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newPassword = String(form.get("newPassword") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");
    const revokeOtherSessions = form.get("revokeOtherSessions") === "on";

    if (newPassword.length < 8) {
      setStatus("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatus("New passwords do not match.");
      return;
    }

    setBusy(true);
    setStatus("");
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions,
      });
      if (result.error) {
        setStatus(result.error.message || "Could not update password. Check your current password.");
        return;
      }
      formElement.reset();
      setStatus("Password updated.");
      onMessage("Password updated.");
    } catch {
      setStatus("Could not reach FitnessTrackr.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendResetEmail() {
    if (!userEmail) return;
    setBusy(true);
    setStatus("");
    try {
      const result = await authClient.requestPasswordReset({
        email: userEmail,
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (result.error) {
        setStatus(result.error.message || "Could not send a password reset email.");
        return;
      }
      setStatus("Password reset link sent to your email.");
      onMessage("Password reset link sent to your email.");
    } catch {
      setStatus("Could not reach FitnessTrackr.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsDropdown
      title="Password"
      subtitle="Change your password or send a reset link to your email"
      badge="Security"
    >
      <form onSubmit={handleChangePassword} method="post">
        <label>
          Current password
          <input type="password" name="currentPassword" autoComplete="current-password" required />
        </label>
        <label>
          New password
          <input type="password" name="newPassword" autoComplete="new-password" minLength={8} required />
        </label>
        <label>
          Confirm new password
          <input type="password" name="confirmPassword" autoComplete="new-password" minLength={8} required />
        </label>
        <label className="checkbox-row">
          <input type="checkbox" name="revokeOtherSessions" defaultChecked />
          <span>Sign out other devices</span>
        </label>
        <Button disabled={busy} type="submit">Update password</Button>
      </form>
      {emailResetEnabled && userEmail && (
        <div style={{ marginTop: "0.9rem" }}>
          <p className="search-hint">Signed in with a passkey or forgot your current password?</p>
          <button
            type="button"
            className="secondary wide"
            disabled={busy}
            onClick={() => void handleSendResetEmail()}
          >
            Email me a password reset link
          </button>
        </div>
      )}
      {status && <p role="status" style={{ marginTop: "0.6rem" }}>{status}</p>}
    </SettingsDropdown>
  );
}

function triggerDownload(content: string, mime: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
