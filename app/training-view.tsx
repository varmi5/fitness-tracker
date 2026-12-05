"use client";

import { canStartGoogleLink } from "./google-access-panel";
import { useEffect, useState, type ChangeEvent } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw, SlidersHorizontal, Upload } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BevelScoreRing } from "../components/bevel-widgets";
import { GoogleConnectLink } from "../components/google-connect-link";
import { FitbitPulseIcon, FlameBurnIcon, FootstepsIcon } from "../components/icons";
import { MuscleFreshnessMap, muscleState } from "../components/muscle-map-svg";
import type { StrainActivityBreakdown } from "../lib/strain-data";
import { computeTargetStrain } from "../lib/strain-engine";
import type { LoadStatusAssessment, TrainingLoadSummary } from "../lib/training-load";
import { addDays } from "../lib/nutrition-model";
import {
  fmtRelativeSync,
  recoveryAvailabilityLabel,
  type DailyStrainView,
  type GoogleIntegrationStatus,
  type HevyIntegrationStatus,
  type NutritionHistory,
  type OpenWearablesIntegrationStatus,
  type PulseInsightsView,
  type RecoveryInsightView,
  type StrainSettings,
  type ThemeMode,
  type WearableProfile,
} from "./types";

interface TrainingViewProps {
  today: string;
  timezone?: string;
  selectedDay: string;
  strain: DailyStrainView;
  history30?: NutritionHistory;
  recoveryInsights?: RecoveryInsightView;
  pulseInsights?: PulseInsightsView | null;
  strainSettings: StrainSettings;
  hevy: HevyIntegrationStatus;
  google?: GoogleIntegrationStatus;
  openWearables?: OpenWearablesIntegrationStatus;
  wearableProfile?: WearableProfile;
  phoneStepsEnabled?: boolean;
  theme: ThemeMode;
  busy: boolean;
  loading: boolean;
  onSelectDay: (day: string) => void;
  onRecomputeDay: (day: string) => void;
  onImportHevy: (rawText: string) => Promise<boolean>;
  onSyncHevy: () => Promise<void>;
  onOpenSettings: () => void;
}

type DrilldownPage =
  | null
  | { kind: "muscular" }
  | { kind: "cardio" }
  | { kind: "muscles" }
  | { kind: "recovery" }
  | { kind: "activities" }
  | { kind: "activity"; id: string; activity?: StrainActivityBreakdown; day?: string; fromHistory?: boolean };

function fmtDur(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return "—";
  const mins = Math.round(seconds / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function fmtSleep(minutes: number | null): string {
  if (minutes == null) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function statusPillClass(tone: LoadStatusAssessment["tone"]): string {
  if (tone === "teal") return "teal-soft";
  if (tone === "blue") return "protein-soft";
  if (tone === "amber") return "amber-soft";
  if (tone === "danger") return "danger-soft";
  return "";
}

function loadPercent(
  latest: { daily: number; acute7d: number; chronic42d: number } | null | undefined,
  status: LoadStatusAssessment | null | undefined,
  refLoad: number,
): { pct: number | null; subtitle: string } {
  if (!latest) return { pct: null, subtitle: "No history yet" };
  if (status?.acwr != null) {
    return {
      pct: Math.round(status.acwr * 100),
      subtitle: "Recent / baseline load",
    };
  }
  return {
    pct: null,
    subtitle: status ? `${status.baselineDays}/${status.requiredDays}d baseline` : "Calibrating baseline",
  };
}

export function TrainingView({
  today,
  timezone = "Europe/London",
  selectedDay,
  strain,
  history30,
  recoveryInsights,
  pulseInsights,
  strainSettings,
  hevy,
  google,
  openWearables,
  wearableProfile = "full",
  phoneStepsEnabled = false,
  busy,
  loading,
  onSelectDay,
  onRecomputeDay,
  onImportHevy,
  onSyncHevy,
  onOpenSettings,
}: TrainingViewProps) {
  const [page, setPage] = useState<DrilldownPage>(null);
  const [loadPayload, setLoads] = useState<TrainingLoadSummary | null>(null);
  const loads = loadPayload?.to === selectedDay ? loadPayload : null;
  const [loadsBusy, setLoadsBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [historyRange, setHistoryRange] = useState<14 | 30 | 90>(30);
  const [activityFilter, setActivityFilter] = useState<"all" | "strength" | "cardio" | "walking">("all");
  const [historyDaysByRange, setHistoryDaysByRange] = useState<Record<number, DailyStrainView[]>>({});
  const [historyBusy, setHistoryBusy] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page]);

  useEffect(() => {
    if (page?.kind !== "activities" || historyDaysByRange[historyRange]) return;
    const controller = new AbortController();
    setHistoryBusy(true);
    const from = addDays(today, -(historyRange - 1));
    fetch(`/api/strain?from=${from}&to=${today}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as { days?: DailyStrainView[] }) : null))
      .then((payload) => {
        if (!controller.signal.aborted && payload?.days) {
          setHistoryDaysByRange((prev) => ({ ...prev, [historyRange]: payload.days! }));
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setHistoryBusy(false);
      });
    return () => controller.abort();
  }, [page?.kind, historyRange, today, historyDaysByRange]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadsBusy(true);
    setLoads(null);
    setLoadError(null);
    const from = addDays(selectedDay, -55);
    fetch(`/api/strain?loads=1&from=${from}&to=${selectedDay}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => { if (!res.ok) throw new Error(`Training history failed (HTTP ${res.status})`); return await res.json() as TrainingLoadSummary; })
      .then((data) => {
        if (data && !controller.signal.aborted) setLoads(data);
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "Training history could not be loaded"); })
      .finally(() => {
        if (!controller.signal.aborted) setLoadsBusy(false);
      });
    return () => controller.abort();
  }, [selectedDay, strain.computedAt]);

  async function handleFileImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    await onImportHevy(text);
  }

  const dayStrain = strain.day === selectedDay ? strain : null;
  const dayActivities = dayStrain?.activities ?? [];
  const walkingActivity = dayActivities.find((activity) => activity.kind === "walking");
  const overall = dayStrain?.overallStrain ?? null;
  const activeAcwr = loads?.cardioStatus?.acwr ?? loads?.muscularStatus?.acwr ?? null;
  const dayPulse = pulseInsights?.day === selectedDay ? pulseInsights : null;
  const dayRecovery = recoveryInsights?.day === selectedDay ? recoveryInsights : null;
  const effectiveRecovery = dayPulse ? dayPulse.recovery.score : dayRecovery?.score;
  const recoveryStateLabel = recoveryAvailabilityLabel(dayPulse?.recovery.availability);
  const target =
    dayPulse?.strainTarget ??
    computeTargetStrain(effectiveRecovery, { acwr: activeAcwr });
  const inZone = overall != null && overall >= target.min && overall <= target.max;
  const overZone = overall != null && overall > target.max;

  const formattedDate = new Date(`${selectedDay}T12:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  const trackedCount = loads?.muscleFreshness?.filter((muscle) => muscle.status === "tracked").length ?? 0;
  const calibratingCount = loads?.muscleFreshness?.filter((muscle) => muscle.status === "calibrating").length ?? 0;
  const unknownCount = loads?.muscleFreshness?.filter((muscle) => muscle.status === "unknown").length ?? 0;

  const stateCounts = { worked: 0, resting: 0, rested: 0, none: 0 };
  for (const muscle of loads?.muscleFreshness ?? []) stateCounts[muscleState(muscle)] += 1;
  const anyMuscleHistory = stateCounts.worked + stateCounts.resting + stateCounts.rested > 0;
  const muscleSubtitle = anyMuscleHistory
    ? `${stateCounts.worked} worked recently · ${stateCounts.resting} resting · ${stateCounts.rested} rested`
    : `${stateCounts.none} no history`;

  const stepGoal = strainSettings?.walkingStepThreshold ?? 10500;
  const stepsByDay = new Map((history30?.days ?? []).map((d) => [d.day, d.energy?.steps ?? null]));
  if (walkingActivity?.walkingDetail?.totalSteps != null) stepsByDay.set(selectedDay, walkingActivity.walkingDetail.totalSteps);
  const walkingWeek = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(selectedDay, i - 6);
    return {
      day,
      label: new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short" }),
      steps: stepsByDay.get(day) ?? null,
    };
  });
  const loggedWalkDays = walkingWeek.filter((d) => d.steps != null);
  const avgSteps = loggedWalkDays.length ? Math.round(loggedWalkDays.reduce((s, d) => s + (d.steps ?? 0), 0) / loggedWalkDays.length) : null;
  const goalDays = loggedWalkDays.filter((d) => (d.steps ?? 0) >= stepGoal).length;
  const peakSteps = loggedWalkDays.length ? Math.max(...loggedWalkDays.map((d) => d.steps ?? 0)) : null;
  const walkingChart = (
    <section className="card" style={{ display: "grid", gap: ".5rem" }} aria-label="7-day walking steps">
      <div className="split-row">
        <span className="eyebrow">Walking · last 7 days</span>
        <span className="pill">{loggedWalkDays.length ? `${goalDays}/${loggedWalkDays.length} hit goal` : "No steps"}</span>
      </div>
      {loggedWalkDays.length ? (
        <>
          <div className="chart" style={{ height: 150 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={walkingWeek} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={42} />
                <Tooltip formatter={(v) => (v == null ? "No data" : `${Number(v).toLocaleString("en-GB")} steps`)} />
                <ReferenceLine y={stepGoal} stroke="var(--amber)" strokeDasharray="4 4" />
                <Bar dataKey="steps" name="Steps" radius={[5, 5, 0, 0]} isAnimationActive={false}>
                  {walkingWeek.map((d) => <Cell key={d.day} fill={(d.steps ?? 0) >= stepGoal ? "#14b8a6" : "#6366f1"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-takeaway is-info">
            Avg {avgSteps?.toLocaleString("en-GB")} steps/day · {goalDays}/{loggedWalkDays.length} days hit {stepGoal.toLocaleString("en-GB")} · Peak {peakSteps?.toLocaleString("en-GB")}
          </div>
        </>
      ) : (
        <p className="empty">No step data in the last 7 days.</p>
      )}
    </section>
  );

  // ===========================================================================
  // FULL-PAGE BEVEL DRILL-DOWN VIEWS
  // ===========================================================================
  if (page) {
    const backHeader = (title: string, badge?: React.ReactNode, onBack: () => void = () => setPage(null)) => (
      <div className="page-header sticky-subpage-header" style={{ marginBottom: ".2rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
          <button
            type="button"
            className="secondary compact"
            onClick={onBack}
            style={{ minHeight: "36px", padding: ".25rem .7rem" }}
          >
            <ArrowLeft size={16} /> Back
          </button>
          <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
            {title}
          </h1>
          <div style={{ minWidth: "60px", display: "flex", justifyContent: "flex-end" }}>
            {badge}
          </div>
        </div>
      </div>
    );

    if (page.kind === "muscular") {
      const status = loads?.muscularStatus;
      const mPct = loadPercent(loads?.latestMuscular, status, 9);
      return (
        <>
          {backHeader(
            "Muscular Load",
            status && <span className={`pill ${statusPillClass(status.tone)}`}>{status.label}</span>,
          )}
          <section className="card" style={{ display: "grid", gap: ".75rem" }}>
            <div className="split-row">
              <div>
                <span className="eyebrow">Muscular Load</span>
                <h2 style={{ margin: ".15rem 0 0", fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
                  <span className="num">{mPct.pct != null ? `${mPct.pct}%` : "—"}</span>
                  <span className="muted" style={{ fontSize: ".85rem", fontWeight: 500, marginLeft: ".45rem" }}>
                    {mPct.subtitle}
                  </span>
                </h2>
              </div>
              <button
                type="button"
                className="secondary compact"
                disabled={busy}
                onClick={() => void onSyncHevy()}
              >
                <RefreshCw size={13} /> Sync Hevy
              </button>
            </div>
            {status && <p style={{ fontSize: ".82rem", color: "var(--muted)", margin: 0 }}>{status.guidance}</p>}

            {loads?.latestMuscular ? (
              <>
                <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                  <div className="energy-cell">
                    <span>Today</span>
                    <strong className="num">{Math.min(100, Math.round(100 * (1 - Math.exp(-loads.latestMuscular.daily / 18))))}%</strong>
                  </div>
                  <div className="energy-cell">
                    <span>7d Load</span>
                    <strong className="num">{mPct.pct != null ? `${mPct.pct}%` : "—"}</strong>
                  </div>
                  <div className="energy-cell">
                    <span>Reference band</span>
                    <strong className="num">85–130%</strong>
                  </div>
                </div>
                {loads.muscularSeries.length > 1 && (
                  <div className="chart" style={{ height: 210 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={loads.muscularSeries.slice(-28)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} width={32} />
                        <Tooltip />
                        <Bar dataKey="rawLoad" name="Daily load" fill="var(--purple)" fillOpacity={0.35} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                        <Area
                          type="monotone"
                          dataKey="optimalMax"
                          name="Illustrative reference ceiling"
                          stroke="none"
                          fill="var(--purple-soft, rgba(124,58,237,0.14))"
                          fillOpacity={0.4}
                        />
                        <Line type="monotone" dataKey="acute7d" name="7d Acute" stroke="var(--purple)" dot={false} strokeWidth={2.5} />
                        <Line type="monotone" dataKey="chronic42d" name="42d Chronic" stroke="var(--accent)" dot={false} strokeWidth={2} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </>
            ) : (
              <p className="empty">No muscular training history synced yet.</p>
            )}
          </section>

          {loads?.muscleFreshness?.length ? (
            <section className="card" style={{ display: "grid", gap: ".65rem" }}>
              <div className="split-row">
                <h2 style={{ fontSize: "1rem", margin: 0 }}>Muscle Training Map</h2>
                <span className="pill">Hevy</span>
              </div>
              <MuscleFreshnessMap entries={loads.muscleFreshness} />
            </section>
          ) : null}
        </>
      );
    }

    if (page.kind === "cardio") {
      const status = loads?.cardioStatus;
      const cPct = loadPercent(loads?.latestCardio, status, 70);
      return (
        <>
          {backHeader(
            "Cardio Load",
            status && <span className={`pill ${statusPillClass(status.tone)}`}>{status.label}</span>,
          )}
          <section className="card" style={{ display: "grid", gap: ".75rem" }}>
            <div>
              <span className="eyebrow">Cardio Load</span>
              <h2 style={{ margin: ".15rem 0 0", fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
                <span className="num">{cPct.pct != null ? `${cPct.pct}%` : "—"}</span>
                <span className="muted" style={{ fontSize: ".85rem", fontWeight: 500, marginLeft: ".45rem" }}>
                  {cPct.subtitle}
                </span>
              </h2>
            </div>
            {status && <p style={{ fontSize: ".82rem", color: "var(--muted)", margin: 0 }}>{status.guidance}</p>}

            {loads?.latestCardio ? (
              <>
                <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                  <div className="energy-cell">
                    <span>Today</span>
                    <strong className="num">{Math.min(100, Math.round(100 * (1 - Math.exp(-loads.latestCardio.daily / 220))))}%</strong>
                  </div>
                  <div className="energy-cell">
                    <span>7d Load</span>
                    <strong className="num">{cPct.pct != null ? `${cPct.pct}%` : "—"}</strong>
                  </div>
                  <div className="energy-cell">
                    <span>Reference band</span>
                    <strong className="num">85–130%</strong>
                  </div>
                </div>
                {loads.cardioSeries.length > 1 && (
                  <div className="chart" style={{ height: 220 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={loads.cardioSeries.slice(-28)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} width={32} />
                        <Tooltip />
                        <Bar dataKey="rawLoad" name="Daily load" fill="var(--blue)" fillOpacity={0.35} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                        <Area
                          type="monotone"
                          dataKey="optimalMax"
                          name="Illustrative reference ceiling"
                          stroke="none"
                          fill="var(--teal-soft)"
                          fillOpacity={0.4}
                        />
                        <Line type="monotone" dataKey="acute7d" name="7d Acute" stroke="var(--blue)" dot={false} strokeWidth={2.5} />
                        <Line type="monotone" dataKey="chronic42d" name="42d Chronic" stroke="var(--teal)" dot={false} strokeWidth={2} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </>
            ) : (
              <p className="empty">No cardio history synced yet.</p>
            )}
          </section>
        </>
      );
    }

    if (page.kind === "muscles") {
      return (
        <>
          {backHeader("Muscle Training")}
          <section className="card" style={{ display: "grid", gap: ".75rem" }}>
            <MuscleFreshnessMap entries={loads?.muscleFreshness ?? []} />
          </section>
        </>
      );
    }

    if (page.kind === "recovery") {
      const rec = dayRecovery;
      const recScore = effectiveRecovery ?? null;
      const recBand = dayPulse?.recovery.band ?? rec?.band ?? "unavailable";
      return (
        <>
          {backHeader("Recovery")}
          <section className="card" style={{ display: "grid", gap: ".9rem", justifyItems: "center" }} aria-label="Recovery Insights">
            <BevelScoreRing
              label="Readiness estimate"
              value={recScore}
              displayText={recScore != null ? `${Math.round(recScore)}%` : "—"}
              pct={recScore ?? 0}
              color="var(--recovery-color)"
              size={128}
              strokeWidth={10}
              sublabel={
                recBand === "optimal"
                  ? "Higher readiness"
                  : recBand === "moderate"
                    ? "Moderate"
                    : recBand === "strained"
                      ? "Strained"
                      : recoveryStateLabel
              }
            />
            <div className="energy-strip" style={{ width: "100%", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
              <div className="energy-cell">
                <span>Sleep</span>
                <strong className="num">{fmtSleep(rec?.metrics.sleepMinutes ?? null)}</strong>
              </div>
              <div className="energy-cell">
                <span>Resting HR</span>
                <strong className="num">
                  {rec?.metrics.restingHrBpm != null ? `${Math.round(rec.metrics.restingHrBpm)} bpm` : "—"}
                </strong>
              </div>
              <div className="energy-cell">
                <span>HRV</span>
                <strong className="num">
                  {rec?.metrics.hrvRmssdMs != null ? `${Math.round(rec.metrics.hrvRmssdMs)} ms` : "—"}
                </strong>
              </div>
            </div>
            {rec?.summary && (
              <p style={{ fontSize: ".82rem", color: "var(--muted)", margin: 0, textAlign: "center" }}>
                {rec.summary}
              </p>
            )}
            <div className="bevel-awaiting-strip" style={{ width: "100%" }}>
              <span>
                {effectiveRecovery == null ? "Personalized strain guidance needs completed sleep and a calibrated baseline." : `Estimated strain guide: ${target.min}–${target.max} (${target.label})`}
              </span>
            </div>
          </section>

          {dayPulse && dayPulse.recovery.drivers.length > 0 && (
            <section className="card" style={{ display: "grid", gap: ".55rem" }}>
              <span className="eyebrow">Recovery Drivers ({dayPulse.recovery.baselineStatus})</span>
              <div style={{ display: "grid", gap: ".35rem" }}>
                {dayPulse.recovery.drivers.map((d) => (
                  <div key={d.key} className="split-row" style={{ fontSize: ".82rem" }}>
                    <span>
                      <strong>{d.label}</strong>{" "}
                      <span style={{ color: "var(--muted)" }}>
                        {d.valueText}
                        {d.baselineText ? ` (base ${d.baselineText})` : ""}
                      </span>
                    </span>
                    <span className={`pill ${d.tone === "good" ? "teal-soft" : d.tone === "bad" ? "danger-soft" : d.tone === "warn" ? "amber-soft" : ""}`}>
                      {d.impactPts >= 0 ? `+${d.impactPts}` : d.impactPts} pts
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {dayPulse && dayPulse.healthMonitor.availableCount > 0 && (
            <section className="card" style={{ display: "grid", gap: ".55rem" }}>
              <div className="split-row">
                <span className="eyebrow">5-Vital Health Monitor</span>
                <span className={`pill ${dayPulse.healthMonitor.status === "elevated" ? "danger-soft" : dayPulse.healthMonitor.status === "watch" ? "amber-soft" : dayPulse.healthMonitor.status === "nominal" ? "teal-soft" : ""}`}>
                  {dayPulse.healthMonitor.status}
                </span>
              </div>
              <p style={{ fontSize: ".78rem", margin: 0 }}>{dayPulse.healthMonitor.note}</p>
              <div style={{ display: "grid", gap: ".3rem" }}>
                {dayPulse.healthMonitor.vitals.map((v) => (
                  <div key={v.key} className="split-row" style={{ fontSize: ".8rem" }}>
                    <span>{v.label}</span>
                    <span className="num">
                      <strong>{v.valueText}</strong>
                      {v.rangeText ? <span style={{ color: "var(--muted)" }}> · {v.rangeText}</span> : <span style={{ color: "var(--muted)" }}> · {v.status === "calibrating" ? "Calibrating baseline" : "No observation"}</span>}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {dayPulse?.forecast.predictedScore != null && (
            <section className="card" style={{ display: "grid", gap: ".3rem" }}>
              <div className="split-row">
                <span className="eyebrow">Future readiness scenario</span>
                <strong className="num" style={{ color: "var(--accent)" }}>
                  {dayPulse.forecast.predictedScore}% ({dayPulse.forecast.low}–{dayPulse.forecast.high}%)
                </strong>
              </div>
              <p style={{ fontSize: ".78rem", margin: 0 }}>{dayPulse.forecast.summary}</p>
            </section>
          )}
        </>
      );
    }

    if (page.kind === "activities") {
      const daysList = historyDaysByRange[historyRange] ?? [];
      const rows = [...daysList]
        .sort((a, b) => b.day.localeCompare(a.day))
        .flatMap((d) =>
          (d.activities ?? [])
            .filter((act) => act.kind !== "walking" || act.walkingDetail?.totalSteps != null)
            .filter((act) => activityFilter === "all" || act.kind === activityFilter)
            .map((act) => ({ day: d.day, act })),
        );
      const workoutRows = rows.filter((r) => r.act.kind !== "walking");
      const totalSecs = rows.reduce((s, r) => s + (r.act.durationSeconds ?? 0), 0);
      const strengthCnt = rows.filter((r) => r.act.kind === "strength").length;
      const cardioCnt = rows.filter((r) => r.act.kind === "cardio").length;
      return (
        <>
          {backHeader("Activities History", <span className="pill">{rows.length}</span>)}
          <div className="segments" role="group" aria-label="Activity history range">
            {([14, 30, 90] as const).map((r) => (
              <button key={r} type="button" aria-pressed={historyRange === r} onClick={() => setHistoryRange(r)}>
                {r}D
              </button>
            ))}
          </div>
          <div className="pill-tabs" role="tablist" aria-label="Filter activities">
            {([["all", "All"], ["strength", "Strength"], ["cardio", "Cardio"], ["walking", "Walking"]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={activityFilter === k} onClick={() => setActivityFilter(k)}>
                {label}
              </button>
            ))}
          </div>
          {rows.length > 0 && (
            <>
              <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                <div className="energy-cell"><span>Workouts</span><strong className="num">{workoutRows.length}</strong></div>
                <div className="energy-cell"><span>Total Time</span><strong className="num">{fmtDur(totalSecs)}</strong></div>
                <div className="energy-cell"><span>Strength / Cardio</span><strong className="num">{strengthCnt} / {cardioCnt}</strong></div>
              </div>
              <div className="chart-takeaway is-info">
                {rows.length} recorded sessions over {historyRange}d · tap any row for HR, zones &amp; sets
              </div>
            </>
          )}
          <section className="card" style={{ display: "grid", gap: ".2rem" }}>
            {historyBusy && !daysList.length ? (
              <p className="empty">Loading {historyRange}D activities…</p>
            ) : rows.length === 0 ? (
              <p className="empty">No matching activities in the last {historyRange} days.</p>
            ) : (
              rows.map(({ day, act }) => {
                const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
                  timeZone: "UTC", weekday: "short", day: "numeric", month: "short",
                });
                return (
                  <button
                    key={`${day}-${act.id}`}
                    type="button"
                    className="compact-row-btn"
                    onClick={() => setPage({ kind: "activity", id: act.id, activity: act, day, fromHistory: true })}
                  >
                    <div>
                      <div className="meal-title-row">
                        <span className={`pill ${act.kind === "strength" ? "protein-soft" : act.kind === "cardio" ? "teal-soft" : "accent-soft"}`}>
                          {act.kind === "strength" ? <FlameBurnIcon size={12} /> : act.kind === "cardio" ? <FitbitPulseIcon size={12} /> : <FootstepsIcon size={12} />}
                          {act.source}
                        </span>
                        <strong>{act.title}</strong>
                      </div>
                      <div className="meal-meta" style={{ marginTop: ".2rem" }}>
                        <span>{dayLabel}</span>
                        {act.durationSeconds != null && <span>{fmtDur(act.durationSeconds)}</span>}
                        {act.avgHrBpm != null && <span className="num">Avg {act.avgHrBpm} bpm</span>}
                        {act.mRaw > 0 && <span className="num">Muscular {act.mRaw}</span>}
                        {act.kind === "walking" && act.walkingDetail?.totalSteps != null && (
                          <span className="num">{act.walkingDetail.totalSteps.toLocaleString("en-GB")} steps</span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: ".35rem" }}>
                      <strong className="num">{act.kind === "walking" && act.status === "incomplete" ? "—" : `+${act.overallPointsContribution.toFixed(1)}`}</strong>
                      <ChevronRight size={16} style={{ color: "var(--muted)" }} />
                    </div>
                  </button>
                );
              })
            )}
          </section>
        </>
      );
    }

    if (page.kind === "activity") {
      const act = page.activity ?? dayActivities.find((a) => a.id === page.id);
      const goBack = () => setPage(page.fromHistory ? { kind: "activities" } : null);
      const actDateLabel = page.day
        ? new Date(`${page.day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
        : formattedDate;
      if (act?.kind === "walking") {
        const steps = act.walkingDetail;
        return <>
          {backHeader("Daily Walking", undefined, goBack)}
          <section className="card" aria-label="Daily steps" style={{ display: "grid", gap: ".55rem" }}>
            <div className="split-row">
              <span>{actDateLabel}</span>
              {steps?.totalSteps != null && <small>{act.source}</small>}
            </div>
            {steps?.totalSteps == null ? <p className="metric-provenance">No step data for this day.</p> : <>
              <div className="reading" style={{ margin: 0 }}>{steps.totalSteps.toLocaleString("en-GB")} <small>total steps</small></div>
              {steps.excludedWorkoutSteps != null && steps.excludedWorkoutSteps > 0 && <div className="split-row">
                <span>Workout steps excluded from Strain</span>
                <strong className="num">{steps.excludedWorkoutSteps.toLocaleString("en-GB")}</strong>
              </div>}
              <div className="split-row">
                <span>Steps eligible for Strain</span>
                <strong className="num">{steps.eligibleSteps?.toLocaleString("en-GB") ?? "—"}</strong>
              </div>
              {act.status === "complete" ? <div className="split-row">
                <span>Walking Strain threshold</span>
                <strong className="num">{steps.threshold.toLocaleString("en-GB")}</strong>
              </div> : <p className="metric-provenance">{act.status === "disabled" ? "Walking Strain is turned off." : "Workout step data is missing, so eligible steps are unavailable."}</p>}
            </>}
          </section>
          {walkingChart}
        </>;
      }
      if (act) {
        const groupedExercises = new Map<string, NonNullable<StrainActivityBreakdown["sets"]>>();
        for (const s of act.sets ?? []) {
          const list = groupedExercises.get(s.exerciseTitle) ?? [];
          list.push(s);
          groupedExercises.set(s.exerciseTitle, list);
        }
        return (
          <>
            {backHeader(act.title, <span className="pill teal-soft">+{act.overallPointsContribution.toFixed(1)} pts</span>, goBack)}
            <section className="card" style={{ display: "grid", gap: ".75rem" }}>
              <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                <div className="energy-cell">
                  <span>Duration</span>
                  <strong className="num">{fmtDur(act.durationSeconds)}</strong>
                </div>
                <div className="energy-cell">
                  <span>Muscular</span>
                  <strong className="num">{act.mRaw > 0 ? act.mRaw : "—"}</strong>
                </div>
                <div className="energy-cell">
                  <span>Cardio TRIMP</span>
                  <strong className="num">{act.cRaw > 0 ? act.cRaw : "—"}</strong>
                </div>
              </div>

              {act.hrSeries && act.hrSeries.length > 1 && (
                <div>
                  <span className="eyebrow">Heart Rate ({act.avgHrBpm != null ? `Avg ${act.avgHrBpm} bpm` : "Timeline"})</span>
                  <div className="chart" style={{ height: 170, marginTop: ".35rem" }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={act.hrSeries.map((p) => ({ time: new Date(p.recordedAt).toLocaleTimeString("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }), bpm: p.bpm }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                        <YAxis domain={["dataMin - 10", "dataMax + 10"]} tick={{ fontSize: 10 }} width={32} />
                        <Tooltip />
                        <Area type="monotone" dataKey="bpm" stroke="var(--danger-fg)" fill="var(--danger-bg)" strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {act.trimpZones && act.trimpZones.some((z) => z.minutes > 0) && (
                <div className="energy-strip" style={{ marginTop: 0 }}>
                  {act.trimpZones.map((z) => (
                    <div className="energy-cell" key={z.zone}>
                      <span>Z{z.zone}</span>
                      <strong className="num">{z.minutes.toFixed(0)}m</strong>
                    </div>
                  ))}
                </div>
              )}

              {dayPulse?.workoutHrrById[act.id] && (() => {
                const hrr = dayPulse.workoutHrrById[act.id];
                return (
                  <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                    <div className="energy-cell">
                      <span>HRR 1m</span>
                      <strong className="num" style={{ color: "var(--recovery-color)" }}>
                        {hrr.after1Minute != null ? `−${hrr.after1Minute} bpm` : "—"}
                      </strong>
                    </div>
                    <div className="energy-cell">
                      <span>HRR 2m</span>
                      <strong className="num">
                        {hrr.after2Minutes != null ? `−${hrr.after2Minutes} bpm` : "—"}
                      </strong>
                    </div>
                    <div className="energy-cell">
                      <span>Peak End HR</span>
                      <strong className="num">{hrr.endHr} bpm</strong>
                    </div>
                  </div>
                );
              })()}

              {act.notes.map((n, idx) => (
                <p key={idx} style={{ fontSize: ".76rem", color: "var(--muted)", margin: 0 }}>{n}</p>
              ))}
            </section>

            {groupedExercises.size > 0 && (
              <section className="card" style={{ display: "grid", gap: ".55rem" }}>
                <h2 style={{ fontSize: "1rem", margin: 0 }}>Hevy Exercises</h2>
                {[...groupedExercises.entries()].map(([exTitle, sets]) => (
                  <div key={exTitle} style={{ borderTop: "1px solid var(--border)", paddingTop: ".45rem" }}>
                    <strong style={{ fontSize: ".88rem" }}>{exTitle}</strong>
                    <div style={{ display: "grid", gap: ".2rem", marginTop: ".25rem", fontSize: ".78rem", color: "var(--muted)" }}>
                      {sets.map((s, i) => (
                        <div key={i} className="split-row">
                          <span>Set {s.setIndex + 1} · {s.setType}</span>
                          <span className="num" style={{ color: "var(--text)" }}>
                            {s.weightKg != null ? `${s.weightKg} kg` : "Load unknown / bodyweight"} × {s.reps ?? "—"}
                            {s.rpe != null ? ` · RPE ${s.rpe}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </>
        );
      }
    }
  }

  // ===========================================================================
  // MAIN TRAINING OVERVIEW (Sleek, Tappable Bevel Cards → Full-Page Drill-Downs)
  // ===========================================================================
  const recoveryPending = effectiveRecovery == null;
  const hasHevyData = Boolean(hevy.connected || hevy.workoutCount > 0);
  const wearableConnected = Boolean(google?.connected || openWearables?.connected);
  const isNoWearable = wearableProfile === "none";
  const showRecoveryCard = wearableProfile === "full";
  const showCardioLoad = !isNoWearable;
  const showStrainHero = !isNoWearable || hasHevyData;
  const showWalkingChart = !isNoWearable || phoneStepsEnabled;

  return (
    <>
      {/* Clean Header */}
      <div className="page-header" style={{ marginBottom: ".15rem" }}>
        <div className="page-header-title">
          <h1 style={{ fontSize: "1.45rem", letterSpacing: "-0.03em" }}>Training &amp; Strain</h1>
          <div className="page-sub">
            <span>{formattedDate}</span>
            {showRecoveryCard && (
              <span className={`pill ${inZone ? "teal-soft" : overZone ? "amber-soft" : ""}`}>
                {effectiveRecovery == null ? "Readiness unavailable" : `Guide ${target.min}–${target.max}`}
              </span>
            )}
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="secondary compact"
            disabled={busy || loading}
            onClick={() => onRecomputeDay(selectedDay)}
            aria-label="Recalculate strain"
          >
            <RefreshCw size={14} />
          </button>
          <button
            type="button"
            className="secondary compact"
            onClick={() => onOpenSettings()}
            aria-label="Walking and strain settings"
          >
            <SlidersHorizontal size={14} />
          </button>
        </div>
      </div>

      {/* Compact Date Navigation */}
      <section className="card" style={{ padding: ".6rem .75rem" }} aria-label="Training date navigation">
        <div className="date-nav">
          <button
            type="button"
            className="secondary compact"
            aria-label="Previous training day"
            onClick={() => onSelectDay(addDays(selectedDay, -1))}
          >
            <ChevronLeft size={18} />
          </button>
          <label style={{ flex: 1, minWidth: 0 }}>
            <span className="sr-only">Select training date</span>
            <input
              type="date"
              aria-label="Select training date"
              value={selectedDay}
              max={today}
              onChange={(e) => {
                if (e.target.value) onSelectDay(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="secondary compact"
            aria-label="Next training day"
            disabled={selectedDay >= today}
            onClick={() => onSelectDay(addDays(selectedDay, 1))}
          >
            <ChevronRight size={18} />
          </button>
          {selectedDay !== today && (
            <button type="button" className="secondary compact" onClick={() => onSelectDay(today)}>
              Today
            </button>
          )}
        </div>
      </section>

      {loadError && <p className="metric-provenance" role="alert">{loadError}. Change date or recalculate to retry.</p>}

      {/* Recovery Insights Card (Only shown when user wears a watch while sleeping) */}
      {showRecoveryCard && (
      <div className="unlock-gate">
        <section
          className={`card unlock-gate-content ${Boolean(google) && !wearableConnected ? "is-locked" : ""}`}
          aria-label="Recovery Insights"
          style={{ padding: recoveryPending ? ".65rem .9rem" : undefined }}
        >
          <button
            type="button"
            className="compact-row-btn"
            style={{ padding: 0, borderTop: 0 }}
            onClick={() => setPage({ kind: "recovery" })}
          >
            <div>
              <span className="eyebrow">Recovery</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: ".45rem", marginTop: ".1rem" }}>
                <strong className="num" style={{ fontSize: "1.2rem", color: effectiveRecovery == null ? "var(--muted-2)" : undefined }}>
                  {effectiveRecovery != null ? `${Math.round(effectiveRecovery)}%` : "—"}
                </strong>
                <span style={{ fontSize: ".78rem", color: recoveryPending ? "var(--muted-2)" : "var(--muted)" }}>
                  {recoveryPending
                    ? selectedDay < today
                      ? "No sleep recorded"
                      : recoveryStateLabel
                    : `${fmtSleep(dayRecovery?.metrics.sleepMinutes ?? null)} sleep${
                        dayRecovery?.metrics.restingHrBpm != null
                          ? ` · ${Math.round(dayRecovery.metrics.restingHrBpm)} bpm RHR`
                          : ""
                      }`}
                </span>
              </div>
            </div>
            <ChevronRight size={17} style={{ color: "var(--muted)" }} />
          </button>
        </section>
        {google && !wearableConnected && (
          <div className="unlock-overlay">
            <h3>Unlock Recovery Insights</h3>
            <p>Connect Google Health or a wearable in Settings to unlock Sleep, Resting HR, and HRV readiness.</p>
            {canStartGoogleLink(google) ? (
              <GoogleConnectLink className="unlock-btn" href="/api/integrations/google/connect">
                Connect Google Health
              </GoogleConnectLink>
            ) : (
              <button type="button" className="unlock-btn" onClick={() => onOpenSettings()}>
                {google.available ? "Google Health access in Settings" : "Configure in Settings"}
              </button>
            )}
          </div>
        )}
      </div>
      )}

      {/* Clean info card when user has No Wearable & no Hevy */}
      {isNoWearable && !hasHevyData && (
        <section className="card" style={{ display: "grid", gap: ".55rem" }} aria-label="No wearable training setup">
          <span className="eyebrow">Training (No Wearable mode)</span>
          <ul className="settings-compact-bullets" style={{ margin: 0 }}>
            <li>Watch Recovery, Sleep, and Cardio HR are hidden so nothing sits empty or locked.</li>
            <li>Link <strong>Hevy</strong> below for Muscular Strain &amp; your Muscle Map, or enable <strong>Phone Steps</strong> in Settings.</li>
          </ul>
          <div className="button-row">
            <button type="button" className="secondary compact" onClick={onOpenSettings}>
              Open Connected Apps &amp; Wearables
            </button>
          </div>
        </section>
      )}

      {/* Overall Strain Hero Ring */}
      {showStrainHero && (
      <section className="card" aria-label="Overall Strain summary">
        <div className="ring-layout" style={{ alignItems: "center" }}>
          <BevelScoreRing
            label={isNoWearable ? "Muscular Strain" : "Overall Strain"}
            value={isNoWearable ? (dayStrain?.muscularStrain ?? null) : overall}
            displayText={
              isNoWearable
                ? (dayStrain?.muscularStrain == null ? "—" : dayStrain.muscularStrain.toFixed(1))
                : (overall == null ? "—" : overall.toFixed(1))
            }
            pct={isNoWearable ? (dayStrain?.muscularStrain ?? 0) : (overall ?? 0)}
            color="var(--strain-color)"
            targetRange={showRecoveryCard && effectiveRecovery != null ? [target.min, target.max] : null}
            size={110}
            strokeWidth={9.5}
            sublabel={
              isNoWearable
                ? "Hevy lifting sessions"
                : !showRecoveryCard
                  ? "Daytime watch"
                  : effectiveRecovery == null
                    ? "Needs readiness inputs"
                    : `Estimated · ${target.label}`
            }
          />
          <div className="hero-stats">
            <div className="hero-figures">
              <div className="stat-mini">
                <span>Muscular</span>
                <strong className="num" style={{ color: "var(--purple)" }}>
                  {dayStrain?.muscularStrain == null ? "—" : dayStrain.muscularStrain.toFixed(1)}
                </strong>
              </div>
              {showCardioLoad && (
                <div className="stat-mini">
                  <span>Cardio</span>
                  <strong className="num" style={{ color: "var(--blue)" }}>
                    {dayStrain?.cardioStrain == null ? "—" : dayStrain.cardioStrain.toFixed(1)}
                  </strong>
                </div>
              )}
              {showWalkingChart && (
                <div className="stat-mini">
                  <span>Walking Strain</span>
                  <strong className="num" style={{ color: "var(--teal)" }}>
                    {walkingActivity && walkingActivity.status !== "incomplete" ? `+${walkingActivity.overallPointsContribution.toFixed(1)}` : "—"}
                  </strong>
                </div>
              )}
            </div>
            {showRecoveryCard && (
              <p style={{ fontSize: ".76rem", color: "var(--muted)", margin: 0 }}>{effectiveRecovery == null ? (wearableConnected ? "No sleep recorded for strain guidance." : "Sync sleep & vitals in Settings to unlock strain guidance.") : target.guidance}</p>
            )}
            {(() => {
              const m = dayStrain?.muscularStrain ?? 0;
              const c = showCardioLoad ? (dayStrain?.cardioStrain ?? 0) : 0;
              const w = showWalkingChart && walkingActivity && walkingActivity.status !== "incomplete" ? walkingActivity.overallPointsContribution : 0;
              const total = m + c + w;
              if (total <= 0) return null;
              const pct = (v: number) => Math.round((v / total) * 100);
              return (
                <>
                  <div className="strain-split-bar" role="img" aria-label={`Muscular ${pct(m)}%, Cardio ${pct(c)}%, Walking ${pct(w)}%`}>
                    <i style={{ width: `${(m / total) * 100}%`, background: "var(--purple)" }} />
                    {showCardioLoad && <i style={{ width: `${(c / total) * 100}%`, background: "var(--blue)" }} />}
                    {showWalkingChart && <i style={{ width: `${(w / total) * 100}%`, background: "var(--teal)" }} />}
                  </div>
                  <div className="strain-split-legend">
                    <span>Muscular {pct(m)}%</span>
                    {showCardioLoad && <span>Cardio {pct(c)}%</span>}
                    {showWalkingChart && <span>Walking {pct(w)}%</span>}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </section>
      )}

      {showWalkingChart && walkingChart}

      {/* Long-Term Cardio & Muscular Load Cards (Percentage display → Full-Page Drill-Down) */}
      {(() => {
        const cPct = loadPercent(loads?.latestCardio, loads?.cardioStatus, 70);
        const mPct = loadPercent(loads?.latestMuscular, loads?.muscularStatus, 9);
        return (
          <section className={showCardioLoad ? "two-col" : undefined} aria-label="Long-term training loads">
            {showCardioLoad && (
            <div className="unlock-gate">
              <button
                type="button"
                className={`card card-interactive unlock-gate-content ${Boolean(google) && !wearableConnected ? "is-locked" : ""}`}
                onClick={() => setPage({ kind: "cardio" })}
                style={{ width: "100%", textAlign: "left" }}
              >
                <div className="split-row">
                  <span className="eyebrow">Cardio Load</span>
                  {loads?.cardioStatus ? (
                    <span className={`pill ${statusPillClass(loads.cardioStatus.tone)}`}>
                      {loads.cardioStatus.label}
                    </span>
                  ) : (
                    <span className="pill teal-soft">%</span>
                  )}
                </div>
                <div className="split-row" style={{ marginTop: ".45rem", alignItems: "baseline" }}>
                  <strong className="num" style={{ fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
                    {loadsBusy && !loads ? "…" : cPct.pct != null ? `${cPct.pct}%` : "—"}
                  </strong>
                  <span style={{ fontSize: ".74rem", color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: ".2rem" }}>
                    {cPct.subtitle} <ChevronRight size={14} />
                  </span>
                </div>
              </button>
              {google && !wearableConnected && (
                <div className="unlock-overlay">
                  <h3>Unlock Cardio Load</h3>
                  <p>Connect Google Health or a wearable in Settings to track heart-rate load.</p>
                  {canStartGoogleLink(google) ? (
                    <GoogleConnectLink className="unlock-btn" href="/api/integrations/google/connect">
                      Connect Google Health
                    </GoogleConnectLink>
                  ) : (
                    <button type="button" className="unlock-btn" onClick={() => onOpenSettings()}>
                      {google.available ? "Google Health access in Settings" : "Open Settings"}
                    </button>
                  )}
                </div>
              )}
            </div>
            )}

            <div className="unlock-gate">
              <button
                type="button"
                className={`card card-interactive unlock-gate-content ${!hasHevyData ? "is-locked" : ""}`}
                onClick={() => setPage({ kind: "muscular" })}
                style={{ width: "100%", textAlign: "left" }}
              >
                <div className="split-row">
                  <span className="eyebrow">Muscular Load</span>
                  {loads?.muscularStatus ? (
                    <span className={`pill ${statusPillClass(loads.muscularStatus.tone)}`}>
                      {loads.muscularStatus.label}
                    </span>
                  ) : (
                    <span className="pill protein-soft">%</span>
                  )}
                </div>
                <div className="split-row" style={{ marginTop: ".45rem", alignItems: "baseline" }}>
                  <strong className="num" style={{ fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
                    {loadsBusy && !loads ? "…" : mPct.pct != null ? `${mPct.pct}%` : "—"}
                  </strong>
                  <span style={{ fontSize: ".74rem", color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: ".2rem" }}>
                    {mPct.subtitle} <ChevronRight size={14} />
                  </span>
                </div>
              </button>
              {!hasHevyData && (
                <div className="unlock-overlay">
                  <h3>Unlock Muscular Load</h3>
                  <p>Connect Hevy to track set-level Muscular Load and training status.</p>
                  {hevy.oauthAvailable ? (
                    <a className="unlock-btn" href="/api/integrations/hevy/connect">
                      Connect Hevy to Unlock
                    </a>
                  ) : (
                    <label className="unlock-btn" style={{ cursor: "pointer" }}>
                      <Upload size={14} /> Import Hevy CSV / JSON
                      <input type="file" accept=".csv,.json,text/csv,application/json" style={{ display: "none" }} onChange={handleFileImport} />
                    </label>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* Inline Anatomical Muscle Training Map */}
      <div className="unlock-gate">
        <section
          className={`card unlock-gate-content ${!hasHevyData ? "is-locked" : ""}`}
          style={{ display: "grid", gap: ".65rem" }}
          aria-label="Muscle Training Map"
        >
          <div className="split-row">
            <div>
              <span className="eyebrow">Muscle Training Map</span>
              <div style={{ fontSize: ".78rem", color: "var(--muted)", marginTop: ".15rem" }}>
                {loadsBusy && !loads
                  ? "Loading Hevy muscle map…"
                  : loadError ?? muscleSubtitle}
              </div>
            </div>
            <span className="pill">
              Recorded training
            </span>
          </div>

          {loadsBusy && !loads ? (
            <p className="empty" style={{ padding: "1.25rem 0" }}>Loading muscle training history…</p>
          ) : (
            <MuscleFreshnessMap
              entries={loads?.muscleFreshness ?? []}
              compact
              onExpandAll={() => setPage({ kind: "muscles" })}
            />
          )}
        </section>
        {!hasHevyData && (
          <div className="unlock-overlay">
            <h3>Unlock Muscle Training</h3>
            <p>Connect Hevy to view recorded training by muscle group.</p>
            {hevy.oauthAvailable ? (
              <a className="unlock-btn" href="/api/integrations/hevy/connect">
                Connect Hevy to Unlock
              </a>
            ) : (
              <button type="button" className="unlock-btn" onClick={() => onOpenSettings()}>
                Configure Hevy in Settings
              </button>
            )}
          </div>
        )}
      </div>

      {/* Daily Strain Breakdown (Tap any activity → Full-Page Workout Detail, or History → all past activities) */}
      <section className="card" aria-label="Daily Strain Breakdown" style={{ display: "grid", gap: ".2rem" }}>
        <div className="split-row" style={{ marginBottom: ".25rem" }}>
          <h2 style={{ fontSize: "1rem", margin: 0 }}>{selectedDay === today ? "Today's Activities" : `Activities · ${formattedDate}`}</h2>
          <button type="button" className="silk-chip-btn" onClick={() => setPage({ kind: "activities" })}>
            History ({dayActivities.filter((activity) => activity.kind !== "walking" || activity.walkingDetail?.totalSteps != null).length}) <ChevronRight size={13} />
          </button>
        </div>

        {loading ? (
          <p className="empty">Loading activities…</p>
        ) : dayActivities.length === 0 ? (
          <p className="empty" style={{ padding: ".5rem 0" }}>
            No workouts or steps recorded for {formattedDate}. Missing records do not confirm a rest day.
          </p>
        ) : (
          dayActivities.map((act: StrainActivityBreakdown) => (
            <button
              key={act.id}
              type="button"
              className="compact-row-btn"
              onClick={() => setPage({ kind: "activity", id: act.id })}
            >
              <div>
                <div className="meal-title-row">
                  <span className={`pill ${act.kind === "strength" ? "protein-soft" : act.kind === "cardio" ? "teal-soft" : "accent-soft"}`}>
                    {act.kind === "strength" ? <FlameBurnIcon size={12} /> : act.kind === "cardio" ? <FitbitPulseIcon size={12} /> : <FootstepsIcon size={12} />}
                    {act.source}
                  </span>
                  <strong>{act.title}</strong>
                </div>
                <div className="meal-meta" style={{ marginTop: ".2rem" }}>
                  {act.durationSeconds != null && <span>{fmtDur(act.durationSeconds)}</span>}
                  {act.avgHrBpm != null && <span className="num">Avg {act.avgHrBpm} bpm</span>}
                  {dayPulse?.workoutHrrById[act.id]?.after1Minute != null && (
                    <span className="pill teal-soft num" style={{ fontSize: ".68rem", minHeight: "20px", padding: ".05rem .45rem" }}>
                      HRR 1m −{dayPulse.workoutHrrById[act.id].after1Minute} bpm
                    </span>
                  )}
                  {act.mRaw > 0 && <span className="num">Muscular {act.mRaw}</span>}
                  {act.kind === "walking" && (
                    <span className="num">{act.walkingDetail?.totalSteps == null ? "No step data" : `${act.walkingDetail.totalSteps.toLocaleString("en-GB")} total steps`}</span>
                  )}
                </div>
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: ".35rem" }}>
                <strong className="num">{act.kind === "walking" && act.status === "incomplete" ? "—" : `+${act.overallPointsContribution.toFixed(1)}`}</strong>
                <ChevronRight size={16} style={{ color: "var(--muted)" }} />
              </div>
            </button>
          ))
        )}
      </section>

      {/* Auto Habit Impact on Next-Day Recovery */}
      {showRecoveryCard && dayPulse && dayPulse.behaviorImpacts.length > 0 && (
        <section className="card" style={{ display: "grid", gap: ".45rem" }} aria-label="Habit associations with recovery">
          <div className="split-row">
            <span className="eyebrow">Habit associations with recovery</span>
            <span className="pill">Exploratory</span>
          </div>
          <p className="metric-provenance">Small observational samples; association does not establish cause.</p>
          <div style={{ display: "grid", gap: ".35rem" }}>
            {dayPulse.behaviorImpacts.map((b) => (
              <div key={b.key} className="split-row" style={{ fontSize: ".8rem" }}>
                <span>
                  <strong>{b.label}</strong>{" "}
                  <span style={{ color: "var(--muted)" }}>({b.withCount}d vs {b.withoutCount}d)</span>
                </span>
                <span className={`pill num ${b.deltaRecovery >= 0 ? "teal-soft" : "danger-soft"}`}>
                  {b.deltaRecovery >= 0 ? `+${b.deltaRecovery}` : b.deltaRecovery} pts
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Quiet Hevy Sync Footer */}
      {hevy.connected && (
        <section className="bevel-awaiting-strip" aria-label="Hevy Strength Sync">
          <span>
            <strong>Hevy</strong>
            {hevy.accountLabel ? ` · ${hevy.accountLabel}` : ""} · {hevy.workoutCount} workouts
            {hevy.lastSync ? ` · ${fmtRelativeSync(hevy.lastSync)}` : ""}
          </span>
          <button
            type="button"
            className="secondary compact"
            style={{ minHeight: "30px", padding: ".2rem .6rem", fontSize: ".74rem" }}
            disabled={busy}
            onClick={() => void onSyncHevy()}
          >
            <RefreshCw size={12} /> Sync
          </button>
        </section>
      )}
    </>
  );
}
