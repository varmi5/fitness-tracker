"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, TrendingUp } from "lucide-react";
import { BevelScoreRing, CalorieSlider } from "../components/bevel-widgets";
import { MealCategoryIcon } from "../components/icons";
import type { DailyNutritionView, MealRecord } from "../lib/nutrition-data";
import { addDays, isCalorieGoalMet, newestMealsFirst } from "../lib/nutrition-model";
import { computeTargetStrain } from "../lib/strain-engine";
import { formatSourceLabel } from "../lib/source-priority";
import { metrics, summary, weightReadingsThrough } from "../lib/metrics";
import { EnergyCard } from "./energy-card";
import type { TrendMetricKind } from "./metric-trends-modal";
import {
  CATEGORY_LABELS,
  fmtGram,
  recoveryAvailabilityLabel,
  sleepAttribution,
  fmtKcal,
  type AppTab,
  type DailyStrainView,
  type GoogleIntegrationStatus,
  type NutritionHistory,
  type NutritionSettings,
  type PulseInsightsView,
  type RecoveryInsightView,
  type TrackerSnapshot,
} from "./types";

interface HomeViewProps {
  calendarToday: string;
  activeDay: string;
  viewDay: string;
  showSleep: boolean;
  daily: DailyNutritionView;
  history30: NutritionHistory;
  tracker: TrackerSnapshot;
  google: GoogleIntegrationStatus;
  settings: NutritionSettings;
  strain?: DailyStrainView;
  recoveryInsights?: RecoveryInsightView;
  pulseInsights?: PulseInsightsView | null;
  hevyConnected?: boolean;
  stepGoal?: number;
  busy: boolean;
  onSelectHomeDay: (day: string) => void;
  onOpenTraining?: (day: string) => void;
  onOpenTrends: (metric: TrendMetricKind) => void;
  onEditMeal: (meal: MealRecord) => void;
  onSyncGoogle: () => void;
  onNavigate: (tab: AppTab) => void;
}

function formatDurationMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatDurationSeconds(seconds: number | null): string | null {
  if (seconds == null || seconds <= 0) return null;
  return formatDurationMinutes(Math.round(seconds / 60));
}

function buildSparklinePoints(values: number[], width = 104, height = 28): string {
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (width - 4) + 2;
      const y = height - 3 - ((v - min) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function HomeView({
  calendarToday,
  activeDay,
  viewDay,
  daily,
  history30,
  tracker,
  google,
  settings,
  strain,
  recoveryInsights,
  pulseInsights,
  hevyConnected = false,
  stepGoal = 10000,
  busy,
  onSelectHomeDay,
  onOpenTraining,
  onOpenTrends,
  onEditMeal,
  onSyncGoogle,
  onNavigate,
}: HomeViewProps) {
  const [sleepDetailOpen, setSleepDetailOpen] = useState(false);

  const isFitbitMode = settings.trackingMode === "fitbit";
  const wearableProfile = settings.wearableProfile ?? "full";
  const isNoWearable = wearableProfile === "none";
  const isDaytimeOnly = wearableProfile === "daytime";
  const phoneStepsOn = Boolean(settings.phoneStepsEnabled);
  const showSleepAndRecovery = isFitbitMode && wearableProfile === "full";
  const showStepsRing = isDaytimeOnly || (isNoWearable && phoneStepsOn);
  const showStrainRing = !isNoWearable || hevyConnected;
  const showHeroCard = showSleepAndRecovery || showStepsRing || showStrainRing || (isFitbitMode && !isNoWearable);
  const isBulkMode = Boolean(settings.bulkMode);

  const intake = daily.totals.calories;
  const target = daily.target;
  const calPct = intake == null || target <= 0 ? 0 : Math.round((intake / target) * 100);
  const goalMet = isCalorieGoalMet(intake, target, isBulkMode);

  const remainingLabel =
    intake == null
      ? isBulkMode
        ? `${fmtKcal(target)} to target`
        : `${fmtKcal(target)} left`
      : isBulkMode
        ? daily.remaining != null && daily.remaining > 0
          ? `${fmtKcal(daily.remaining)} under`
          : `${fmtKcal(Math.abs(daily.remaining ?? 0))} over · met`
        : daily.remaining != null && daily.remaining >= 0
          ? `${fmtKcal(daily.remaining)} left`
          : `${fmtKcal(Math.abs(daily.remaining ?? 0))} over`;

  const macroBars = [
    {
      label: "Protein",
      valueText: fmtGram(daily.totals.proteinG),
      pct:
        daily.totals.proteinG != null && daily.macroTargets.proteinG > 0
          ? Math.round((daily.totals.proteinG / daily.macroTargets.proteinG) * 100)
          : 0,
      color: "var(--macro-protein)",
    },
    {
      label: "Fibre",
      valueText: fmtGram(daily.totals.fibreG),
      pct:
        daily.totals.fibreG != null && daily.macroTargets.fibreG > 0
          ? Math.round((daily.totals.fibreG / daily.macroTargets.fibreG) * 100)
          : 0,
      color: "var(--macro-fibre)",
    },
    {
      label: "Carbs",
      valueText: fmtGram(daily.totals.carbsG),
      pct:
        daily.totals.carbsG != null && daily.macroTargets.carbsG > 0
          ? Math.round((daily.totals.carbsG / daily.macroTargets.carbsG) * 100)
          : 0,
      color: "var(--macro-carbs)",
    },
    {
      label: "Fat",
      valueText: fmtGram(daily.totals.fatG),
      pct:
        daily.totals.fatG != null && daily.macroTargets.fatG > 0
          ? Math.round((daily.totals.fatG / daily.macroTargets.fatG) * 100)
          : 0,
      color: "var(--macro-fat)",
    },
  ];

  const weightMetric = metrics.find((m) => m.key === "weight")!;
  const weightReadings = weightReadingsThrough(tracker.readings, tracker.weightHistory ?? [...history30.days, daily], viewDay, settings.sourceSettings?.weight);
  const weightSummary = summary(weightReadings, viewDay);
  const displayWeight = weightSummary.latest?.value ?? null;
  const weightChange7d = weightSummary.change;
  const weightSparkPoints = buildSparklinePoints(
    weightReadings.filter((reading) => reading.date >= addDays(viewDay, -13)).map((reading) => reading.value),
  );

  const viewDateDisplay = new Date(`${viewDay}T12:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  const yesterday = addDays(calendarToday, -1);
  const viewTitle =
    viewDay === calendarToday
      ? "Today"
      : viewDay === yesterday
        ? "Yesterday"
        : viewDateDisplay;

  const dayPulse = pulseInsights?.day === viewDay ? pulseInsights : null;
  const dayRecovery = recoveryInsights?.day === viewDay ? recoveryInsights : null;
  const daySleep = daily.day === viewDay && daily.sleep?.day === viewDay ? daily.sleep : null;
  const dayStrain = strain?.day === viewDay ? strain : null;
  const effectiveRecoveryScore = dayPulse ? dayPulse.recovery.score : (dayRecovery?.score ?? null);
  const effectiveRecoveryBand = dayPulse?.recovery.band ?? dayRecovery?.band ?? "unavailable";
  const strainTarget = dayPulse?.strainTarget ?? computeTargetStrain(effectiveRecoveryScore);
  const overallStrain = dayStrain?.overallStrain ?? null;
  const recoveryScore = effectiveRecoveryScore;
  const pulseSleep = dayPulse?.sleep;
  const sleepMinutes = pulseSleep?.totalSleepMinutes ?? daySleep?.minutesAsleep ?? dayRecovery?.metrics.sleepMinutes ?? null;
  const mainSleepMinutes = pulseSleep?.mainSleepMinutes === undefined ? daySleep?.minutesAsleep ?? null : pulseSleep.mainSleepMinutes;
  const napMinutes = pulseSleep?.napMinutes ?? 0;
  const napCount = pulseSleep?.napCount ?? 0;
  const napLabel = napCount > 1 ? `${napCount} naps` : "Nap";
  const sleepScore = pulseSleep?.score ?? null;
  const sleepPct = sleepScore;
  const recoveryStateLabel = recoveryAvailabilityLabel(dayPulse?.recovery.availability);
  const daySteps = daily.energy?.steps ?? null;
  const hasDaytimeActivity = (daySteps != null && daySteps > 0) || (overallStrain != null && overallStrain > 0) || Boolean(daily.energy?.source);
  const noSleepRecorded = showSleepAndRecovery && sleepMinutes == null && (viewDay < calendarToday || hasDaytimeActivity);
  const vitalsPending = showSleepAndRecovery && recoveryScore == null && sleepMinutes == null && !noSleepRecorded;
  const stepPct = daySteps != null && stepGoal > 0 ? Math.min(100, Math.round((daySteps / stepGoal) * 100)) : 0;

  const sameDayWorkouts = (dayStrain?.activities ?? [])
    .filter((a) => a.kind === "strength" || a.kind === "cardio")
    .slice(0, 2);
  const cappedMeals = newestMealsFirst(daily.meals).slice(0, 3);

  const openTrainingView = () => (onOpenTraining ? onOpenTraining(viewDay) : onNavigate("Training"));

  return (
    <>
      <div className="home-date-nav" style={{ justifyContent: "space-between", paddingInline: ".1rem" }}>
        <button
          type="button"
          className="secondary compact home-step-btn"
          aria-label="Previous day"
          onClick={() => onSelectHomeDay(addDays(viewDay, -1))}
        >
          <ChevronLeft size={18} />
        </button>
        <div style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: "1.4rem", letterSpacing: "-0.03em", margin: 0 }}>{viewTitle}</h1>
          <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>{viewDateDisplay}</div>
        </div>
        <button
          type="button"
          className="secondary compact home-step-btn"
          aria-label="Next day"
          disabled={viewDay >= calendarToday}
          onClick={() => onSelectHomeDay(addDays(viewDay, 1))}
        >
          <ChevronRight size={18} />
        </button>
      </div>

      {viewDay !== activeDay && (
        <div style={{ display: "flex", justifyContent: "center" }}>
          <button
            type="button"
            className="secondary compact"
            style={{ minHeight: "30px", padding: ".18rem .65rem", fontSize: ".74rem" }}
            onClick={() => onSelectHomeDay(activeDay)}
          >
            Back to {activeDay === calendarToday ? "today" : "active day"}
          </button>
        </div>
      )}

      {/* Silk Score Rings (Adapts to Full Watch / Daytime Watch / Phone Steps / Food & Body Only) */}
      {showHeroCard && (
      <section className="card triple-ring-card" aria-label="Daily score rings">
        <div className="split-row">
          <span className="eyebrow">{showSleepAndRecovery ? "Daily estimates" : showStepsRing && !showStrainRing ? "Daily movement" : "Daily summary"}</span>
          <button
            type="button"
            className="silk-chip-btn"
            onClick={() => (showStrainRing ? onOpenTrends("strain") : openTrainingView())}
            aria-label={showStrainRing ? "Open strain trends" : "Open Training and Steps"}
          >
            <TrendingUp size={12} /> {showStrainRing ? "Trends" : "Steps"} <ChevronRight size={12} />
          </button>
        </div>

        {showSleepAndRecovery ? (
          <div className="triple-ring-grid">
            <BevelScoreRing
              label="Strain"
              value={overallStrain}
              displayText={overallStrain == null ? "—" : Math.round(overallStrain).toString()}
              pct={overallStrain ?? 0}
              color="var(--strain-color)"
              targetRange={recoveryScore == null ? null : [strainTarget.min, strainTarget.max]}
              sublabel={recoveryScore == null ? "No guide" : `Guide ${strainTarget.min}–${strainTarget.max}`}
              onClick={openTrainingView}
            />
            <BevelScoreRing
              label="Recovery"
              value={recoveryScore}
              displayText={recoveryScore == null ? "—" : `${recoveryScore}%`}
              pct={recoveryScore ?? 0}
              color={recoveryScore == null ? "var(--muted-2)" : "var(--recovery-color)"}
              sublabel={
                effectiveRecoveryBand === "optimal"
                  ? "Optimal"
                  : effectiveRecoveryBand === "moderate"
                    ? "Moderate"
                    : effectiveRecoveryBand === "strained"
                      ? "Strained"
                      : noSleepRecorded
                        ? "No sleep recorded"
                        : recoveryStateLabel
              }
              onClick={openTrainingView}
            />
            <BevelScoreRing
              label="Sleep"
              value={sleepScore ?? sleepMinutes}
              displayText={
                sleepScore != null
                  ? `${sleepScore}%`
                  : sleepMinutes == null
                    ? "—"
                    : formatDurationMinutes(sleepMinutes)
              }
              pct={sleepPct ?? 0}
              color={sleepMinutes == null ? "var(--muted-2)" : "var(--sleep-color)"}
              sublabel={
                sleepMinutes == null
                  ? noSleepRecorded
                    ? "No sleep recorded"
                    : "Pending"
                  : sleepScore != null
                    ? formatDurationMinutes(sleepMinutes)
                    : "Duration only"
              }
              onClick={() => setSleepDetailOpen((v) => !v)}
              expanded={sleepDetailOpen}
              controls="home-sleep-details"
            />
          </div>
        ) : showStrainRing && showStepsRing ? (
          <div className="two-col" style={{ gap: ".65rem", justifyItems: "center" }}>
            <BevelScoreRing
              label={isNoWearable ? "Muscular Strain" : "Strain"}
              value={isNoWearable ? (dayStrain?.muscularStrain ?? null) : overallStrain}
              displayText={
                isNoWearable
                  ? (dayStrain?.muscularStrain == null ? "—" : Math.round(dayStrain.muscularStrain).toString())
                  : (overallStrain == null ? "—" : Math.round(overallStrain).toString())
              }
              pct={isNoWearable ? (dayStrain?.muscularStrain ?? 0) : (overallStrain ?? 0)}
              color="var(--strain-color)"
              sublabel={isNoWearable ? "Hevy sessions" : "Daytime watch"}
              onClick={openTrainingView}
            />
            <BevelScoreRing
              label="Steps"
              value={daySteps}
              displayText={daySteps == null ? "—" : daySteps >= 1000 ? `${(daySteps / 1000).toFixed(1)}k` : String(daySteps)}
              pct={stepPct}
              color="var(--teal)"
              sublabel={`Goal ${(stepGoal / 1000).toFixed(1).replace(/\.0$/, "")}k`}
              onClick={openTrainingView}
            />
          </div>
        ) : showStepsRing ? (
          <button
            type="button"
            className="compact-row-btn"
            aria-label="Daily steps summary"
            onClick={openTrainingView}
            style={{ padding: 0, borderTop: 0 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: ".9rem" }}>
              <BevelScoreRing
                label=""
                value={daySteps}
                displayText={daySteps == null ? "—" : daySteps >= 1000 ? `${(daySteps / 1000).toFixed(1)}k` : String(daySteps)}
                pct={stepPct}
                color="var(--teal)"
                size={76}
                strokeWidth={7.5}
              />
              <div>
                <span className="eyebrow">Phone Steps</span>
                <div style={{ fontSize: ".84rem", color: "var(--muted)", marginTop: ".15rem" }}>
                  {daySteps == null
                    ? `Target ${stepGoal.toLocaleString("en-GB")} steps/day`
                    : `${daySteps.toLocaleString("en-GB")} / ${stepGoal.toLocaleString("en-GB")} steps (${stepPct}%)`}
                </div>
              </div>
            </div>
            <ChevronRight size={18} style={{ color: "var(--muted)" }} />
          </button>
        ) : (
          <button
            type="button"
            className="compact-row-btn"
            aria-label="Overall Strain summary"
            onClick={openTrainingView}
            style={{ padding: 0, borderTop: 0 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: ".9rem" }}>
              <BevelScoreRing
                label=""
                value={isNoWearable ? (dayStrain?.muscularStrain ?? null) : overallStrain}
                displayText={
                  isNoWearable
                    ? (dayStrain?.muscularStrain == null ? "—" : Math.round(dayStrain.muscularStrain).toString())
                    : (overallStrain == null ? "—" : Math.round(overallStrain).toString())
                }
                pct={isNoWearable ? (dayStrain?.muscularStrain ?? 0) : (overallStrain ?? 0)}
                color="var(--strain-color)"
                size={76}
                strokeWidth={7.5}
              />
              <div>
                <span className="eyebrow">{isNoWearable ? "Muscular Strain" : "Overall Strain"}</span>
                <div style={{ fontSize: ".84rem", color: "var(--muted)", marginTop: ".15rem" }}>
                  {dayStrain?.muscularStrain != null
                    ? isNoWearable
                      ? `Muscular ${Math.round(dayStrain.muscularStrain)} · Tap for workouts`
                      : `Muscular ${Math.round(dayStrain.muscularStrain)} · Cardio ${dayStrain.cardioStrain != null ? Math.round(dayStrain.cardioStrain) : "—"}`
                    : "Tap to view Training & Strain"}
                </div>
              </div>
            </div>
            <ChevronRight size={18} style={{ color: "var(--muted)" }} />
          </button>
        )}

        {showSleepAndRecovery && (
          <button
            type="button"
            className="sr-only"
            aria-label="Overall Strain summary"
            onClick={openTrainingView}
          >
            Open Training &amp; Strain
          </button>
        )}

        {vitalsPending && (
          <div className="bevel-awaiting-strip">
            <span>{recoveryStateLabel}</span>
            {google.connected && (
              <button
                type="button"
                className="secondary compact"
                style={{ minHeight: "28px", padding: ".15rem .5rem", fontSize: ".72rem" }}
                disabled={busy}
                onClick={onSyncGoogle}
              >
                <RefreshCw size={11} /> Refresh
              </button>
            )}
          </div>
        )}

        {showSleepAndRecovery && (
          <p className="metric-provenance">
            {daySleep
              ? sleepAttribution(daySleep, daily.timezone, calendarToday)
              : napMinutes > 0
                ? "Nap recorded"
                : noSleepRecorded
                  ? `No sleep recorded${daily.energy?.source ? ` · Synced from ${formatSourceLabel(daily.energy.source)}` : ""}`
                  : "Awaiting sleep sync"}
            {napMinutes > 0 && ` · ${formatDurationMinutes(napMinutes)} ${napCount > 1 ? `across ${napLabel}` : "nap"}`}
          </p>
        )}

        {showSleepAndRecovery && (
          <div className="metric-detail" id="home-sleep-details" hidden={!sleepDetailOpen}>
            {sleepDetailOpen && <>
              <dl>
                <div><dt>Total sleep</dt><dd className="num">{sleepMinutes == null ? "—" : formatDurationMinutes(sleepMinutes)}</dd></div>
                <div><dt>Main sleep</dt><dd className="num">{mainSleepMinutes == null ? "—" : formatDurationMinutes(mainSleepMinutes)}</dd></div>
                {napMinutes > 0 && <div><dt>{napLabel}</dt><dd className="num">{formatDurationMinutes(napMinutes)}</dd></div>}
                {pulseSleep && <div><dt>Sleep goal</dt><dd className="num">{pulseSleep.sleepNeedHours}h</dd></div>}
                {pulseSleep?.durationPct != null && <div><dt>Duration score</dt><dd className="num">{pulseSleep.durationPct}%</dd></div>}
                {pulseSleep?.efficiencyPct != null && <div><dt>Main sleep efficiency</dt><dd className="num">{pulseSleep.efficiencyPct}%</dd></div>}
                {pulseSleep?.scheduleVariabilityMinutes != null && <div><dt>Wake-time variability</dt><dd className="num">{pulseSleep.scheduleVariabilityMinutes} min</dd></div>}
                {pulseSleep?.recommendedBedtime && <div><dt>Suggested bedtime</dt><dd className="num">{pulseSleep.recommendedBedtime}</dd></div>}
              </dl>
              {daySleep && (
                <p className="metric-provenance">Main sleep stages · Deep {daySleep.deepMinutes != null ? formatDurationMinutes(daySleep.deepMinutes) : "—"} · REM {daySleep.remMinutes != null ? formatDurationMinutes(daySleep.remMinutes) : "—"} · Light {daySleep.lightMinutes != null ? formatDurationMinutes(daySleep.lightMinutes) : "—"}</p>
              )}
              <p className="metric-provenance">
                {sleepScore == null ? "A completed main sleep is needed for a daily score."
                  : pulseSleep?.napMinutes === undefined ? "This saved estimate uses main sleep. Refresh to include completed naps."
                    : pulseSleep.efficiencyPct == null ? "The score uses total sleep against your goal, including completed naps."
                      : "The score weights duration (including completed naps) at 80% and main sleep efficiency at 20%."}
              </p>
            </>}
          </div>
        )}
      </section>
      )}

      {/* Calorie Intake Linear Slider (2nd right below rings) */}
      <CalorieSlider
        title="Calorie Intake"
        consumedText={fmtKcal(intake)}
        targetText={`${fmtKcal(target)} kcal`}
        statusText={remainingLabel}
        fillPct={calPct}
        isOnTarget={goalMet}
        isBulkMode={isBulkMode}
        macros={macroBars}
        onClick={() => onNavigate("Nutrition")}
      />

      {isFitbitMode && !isNoWearable && dayPulse && <EnergyCard key={viewDay} pulse={dayPulse} />}

      {/* Silk Health Monitor 5-Vital Baseline Strip */}
      {showSleepAndRecovery && dayPulse && dayPulse.healthMonitor.availableCount > 0 && (
        <button
          type="button"
          className="card card-interactive"
          onClick={openTrainingView}
          style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".5rem" }}
          aria-label="Health Monitor 5-vital baseline"
        >
          <div className="split-row">
            <span className="eyebrow">Health Monitor</span>
            <span
              className={`pill ${
                dayPulse.healthMonitor.status === "elevated"
                  ? "danger-soft"
                  : dayPulse.healthMonitor.status === "watch"
                    ? "amber-soft"
                    : dayPulse.healthMonitor.status === "nominal" ? "teal-soft" : ""
              }`}
              style={{ fontSize: ".68rem" }}
            >
              {dayPulse.healthMonitor.status === "calibrating" ? "Calibrating" : `${dayPulse.healthMonitor.inRangeCount}/${dayPulse.healthMonitor.vitals.filter((vital) => vital.status !== "no_data" && vital.status !== "calibrating").length} assessed in range`}
            </span>
          </div>
          <div className="health-monitor-grid">
            {dayPulse.healthMonitor.vitals.map((v) => {
              const shortLabel =
                v.key === "restingHr"
                  ? "RHR"
                  : v.key === "hrv"
                    ? "HRV"
                    : v.key === "resp"
                      ? "RR"
                      : v.key === "spo2"
                        ? "SpO₂"
                        : "Temp";
              const shortVal = v.valueText.replace(/ (bpm|ms|rpm)$/, "");
              return (
                <div key={v.key} className="health-vital-cell">
                  <span className="health-vital-label">{shortLabel}</span>
                  <span className="health-vital-val num">{shortVal}</span>
                  <span className={`health-vital-dot is-${v.status}`} aria-label={`${shortLabel} ${v.status}`} />
                </div>
              );
            })}
          </div>
        </button>
      )}

      {/* Silk Sleep Needed Formula Card */}
      {isFitbitMode && dayPulse && (
        <section
          className="card"
          style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".45rem" }}
          aria-label="Sleep Needed"
        >
          <div className="split-row">
            <span className="eyebrow">Sleep Goal &amp; Debt</span>
            <span className={`pill ${dayPulse.sleep.sleepDebtHours === 0 ? "teal-soft" : (dayPulse.sleep.sleepDebtHours ?? 0) >= 2 ? "amber-soft" : ""}`} style={{ fontSize: ".68rem" }}>
              {dayPulse.sleep.observedDays}/7 nights
            </span>
          </div>
          <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
            <div className="energy-cell">
              <span>Sleep Goal</span>
              <strong className="num" style={{ color: "var(--sleep-color)" }}>{formatDurationMinutes(Math.round(dayPulse.sleep.sleepNeedHours * 60))}</strong>
            </div>
            <div className="energy-cell">
              <span>7d Debt</span>
              <strong className="num" style={{ color: dayPulse.sleep.sleepDebtHours == null ? undefined : dayPulse.sleep.sleepDebtHours === 0 ? "var(--status-good)" : dayPulse.sleep.sleepDebtHours >= 2 ? "var(--amber)" : undefined }}>
                {dayPulse.sleep.sleepDebtHours == null ? "—" : `${dayPulse.sleep.sleepDebtHours}h`}
              </strong>
            </div>
            <div className="energy-cell">
              <span>Target Bed</span>
              <strong className="num">{dayPulse.sleep.recommendedBedtime ? `~${dayPulse.sleep.recommendedBedtime}` : "—"}</strong>
            </div>
          </div>
          <p className="metric-provenance">
            {[
              dayPulse.sleep.recommendedWakeTime ? `Wake ~${dayPulse.sleep.recommendedWakeTime}` : null,
              dayPulse.sleep.scheduleVariabilityMinutes != null ? `±${dayPulse.sleep.scheduleVariabilityMinutes}m variability` : null,
              daily.timezone,
              dayPulse.sleep.observedDays < 7 ? "unlogged nights excluded" : null,
            ].filter(Boolean).join(" · ")}
          </p>
        </section>
      )}

      {/* Weight Sparkline + Steps + Energy Balance Trends */}
      <section
        className="card"
        style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".15rem" }}
        aria-label="Weight and steps snapshot"
      >
        <button
          type="button"
          className="compact-row-btn"
          onClick={() => onOpenTrends("weight")}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ fontSize: ".92rem" }}>Body Weight</strong>
            <div style={{ fontSize: ".76rem", color: "var(--muted)", marginTop: ".1rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              <span className="num">{displayWeight != null ? `${displayWeight.toFixed(1)} kg` : "No weight logged"}</span>
              {weightChange7d != null ? ` · ${weightChange7d > 0 ? "+" : ""}${weightChange7d.toFixed(1)} kg (7d)` : ""}
            </div>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: ".5rem", flexShrink: 0 }}>
            {weightSparkPoints && (
              <svg width="104" height="28" viewBox="0 0 104 28" aria-hidden="true">
                <polyline
                  fill="none"
                  stroke="var(--accent-2)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={weightSparkPoints}
                />
              </svg>
            )}
            <ChevronRight size={16} style={{ color: "var(--muted)" }} />
          </div>
        </button>

        <button
          type="button"
          className="compact-row-btn"
          onClick={() => onOpenTrends("energy")}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ fontSize: ".92rem" }}>Energy Balance Trend</strong>
            <div style={{ fontSize: ".76rem", color: "var(--muted)", marginTop: ".1rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {daily.energy?.totalKcal != null
                ? `Burn ${fmtKcal(daily.energy.totalKcal)} kcal · 7D/30D/90D chart`
                : "7D / 30D / 90D intake vs expenditure"}
            </div>
          </div>
          <ChevronRight size={16} style={{ color: "var(--muted)", flexShrink: 0 }} />
        </button>

        {isFitbitMode && daily.energy?.steps != null && (
          <button
            type="button"
            className="compact-row-btn"
            onClick={openTrainingView}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: ".92rem" }}>Daily Steps</strong>
              <div style={{ fontSize: ".76rem", color: "var(--muted)", marginTop: ".1rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                <span className="num">{daily.energy.steps.toLocaleString("en-GB")}</span> steps
                {settings.stepDayMode === "sleep" ? " · Sleep-to-sleep" : ""}
                {daily.energy.totalKcal != null ? ` · ${fmtKcal(daily.energy.totalKcal)} kcal burn` : ""}
              </div>
            </div>
            <ChevronRight size={16} style={{ color: "var(--muted)", flexShrink: 0 }} />
          </button>
        )}
      </section>

      {/* Capped Fuel (max 3 meals) & Same-Day Workouts (max 2) */}
      <section
        className="card"
        style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: ".45rem" }}
        aria-label="Fuel and workouts"
      >
        <div className="split-row">
          <span className="eyebrow">Fuel Today</span>
          {daily.nutritionScore.grade && (
            <span className={`pill score-pill-${daily.nutritionScore.grade}`} style={{ fontSize: ".7rem" }}>
              Food heuristic {daily.nutritionScore.grade}
            </span>
          )}
        </div>

        {cappedMeals.length === 0 ? (
          <p className="empty" style={{ padding: ".45rem 0", fontSize: ".8rem" }}>
            Tap + below to quick-log a meal or scan a barcode.
          </p>
        ) : (
          <div className="fuel-meal-list">
            {cappedMeals.map((meal) => (
              <button
                key={meal.id}
                type="button"
                className="fuel-meal-row"
                onClick={() => onEditMeal(meal)}
              >
                <div className="fuel-meal-main">
                  <span className="fuel-meal-icon" aria-hidden="true">
                    <MealCategoryIcon category={meal.category} size={15} />
                  </span>
                  <div className="fuel-meal-text">
                    <div className="fuel-meal-title">{meal.name}</div>
                    <div className="fuel-meal-meta">
                      {CATEGORY_LABELS[meal.category]} · {meal.localTime}
                    </div>
                  </div>
                </div>
                <div className="fuel-meal-right">
                  {meal.qualityScore.grade && (
                    <span className={`pill score-pill-${meal.qualityScore.grade}`} style={{ fontSize: ".68rem", padding: ".05rem .4rem", minHeight: "20px" }}>
                      {meal.qualityScore.grade}
                    </span>
                  )}
                  <strong className="num" style={{ fontSize: ".84rem" }}>
                    {fmtKcal(meal.totals.calories)}{" "}
                    <span style={{ fontSize: ".7rem", fontWeight: 500, color: "var(--muted)" }}>kcal</span>
                  </strong>
                </div>
              </button>
            ))}
          </div>
        )}

        {daily.meals.length > 3 && (
          <button
            type="button"
            className="secondary compact"
            style={{ width: "100%", fontSize: ".76rem", minHeight: "34px" }}
            onClick={() => onNavigate("Nutrition")}
          >
            See all {daily.meals.length} meals in Nutrition <ChevronRight size={14} />
          </button>
        )}

        {sameDayWorkouts.length > 0 && (
          <div className="fuel-workouts-section">
            <div className="split-row fuel-workouts-header">
              <span className="eyebrow">Workouts Today</span>
              <span style={{ fontSize: ".72rem", color: "var(--muted)" }}>
                {sameDayWorkouts.length} {sameDayWorkouts.length === 1 ? "session" : "sessions"}
              </span>
            </div>
            {sameDayWorkouts.map((workout) => (
              <button
                key={workout.id}
                type="button"
                className="compact-row-btn"
                onClick={openTrainingView}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: ".45rem", minWidth: 0 }}>
                    <strong style={{ fontSize: ".9rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {workout.title}
                    </strong>
                    <span className="pill" style={{ fontSize: ".68rem", padding: ".1rem .45rem", flexShrink: 0 }}>
                      {formatSourceLabel(workout.source)}
                    </span>
                  </div>
                  <div style={{ fontSize: ".75rem", color: "var(--muted)", marginTop: ".12rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {formatDurationSeconds(workout.durationSeconds) ?? "—"}
                    {workout.mRaw > 0 ? ` · Muscular ${dayStrain?.muscularStrain != null ? Math.round(dayStrain.muscularStrain) : "—"}` : ""}
                    {workout.cRaw > 0 ? ` · Cardio ${dayStrain?.cardioStrain != null ? Math.round(dayStrain.cardioStrain) : "—"}` : ""}
                  </div>
                </div>
                <ChevronRight size={16} style={{ color: "var(--muted)", flexShrink: 0 }} />
              </button>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
