"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Camera, ChevronRight, Plus, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "../components/ui/button";
import {
  displayUnit,
  displayValue,
  metrics,
  readingsFor,
  weightReadingsThrough,
  weightTrend,
  recomp,
  summary,
  type Metric,
} from "../lib/metrics";
import type { DailyNutritionView } from "../lib/nutrition-data";
import { addDays } from "../lib/nutrition-model";
import { formatSourceLabel } from "../lib/source-priority";
import type { TrendMetricKind } from "./metric-trends-modal";
import { PhysiqueCheckinView } from "./physique-checkin-view";
import type { NutritionHistory, NutritionSettings, PulseInsightsView, TrackerSnapshot } from "./types";

const TrendChart = dynamic(() => import("./trends").then((m) => m.TrendChart), {
  ssr: false,
  loading: () => <p className="empty">Loading chart…</p>,
});

const numFmt = new Intl.NumberFormat("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const readout = (value: number | null | undefined, metric: Metric, units: "metric" | "imperial") =>
  value == null ? "—" : numFmt.format(displayValue(value, metric, units));

interface MeasurementsViewProps {
  snapshot: TrackerSnapshot;
  nutritionSettings?: NutritionSettings;
  history30?: NutritionHistory;
  daily?: DailyNutritionView;
  pulseInsights?: PulseInsightsView | null;
  today: string;
  busy: boolean;
  initialSubPage?: "physique" | null;
  onClearInitialSubPage?: () => void;
  onOpenTrends: (metric: TrendMetricKind) => void;
  onOpenSettings?: () => void;
  onSaveTracker: (action: object, successMessage: string) => Promise<void>;
  onMessage: (msg: string) => void;
}

type MeasurePage = null | "trends" | "log" | "physique" | "bodyfat" | "vo2";

export function MeasurementsView({
  snapshot,
  nutritionSettings,
  history30,
  daily,
  pulseInsights,
  today,
  busy,
  initialSubPage,
  onClearInitialSubPage,
  onOpenTrends,
  onOpenSettings,
  onSaveTracker,
  onMessage,
}: MeasurementsViewProps) {
  const [page, setPage] = useState<MeasurePage>(initialSubPage ?? null);
  const [date, setDate] = useState(today);
  const [localMsg, setLocalMsg] = useState("");
  const [bioExpanded, setBioExpanded] = useState(false);
  const [trendMetric, setTrendMetric] = useState<string | undefined>(undefined);
  const { readings, settings } = snapshot;

  useEffect(() => {
    if (initialSubPage) {
      setPage(initialSubPage);
      onClearInitialSubPage?.();
    }
  }, [initialSubPage, onClearInitialSubPage]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page]);

  const isFitbitMode =
    (nutritionSettings?.trackingMode ?? history30?.trackingMode ?? daily?.trackingMode) === "fitbit" &&
    (nutritionSettings?.wearableProfile ?? "full") !== "none";
  const showBiologicalAge = isFitbitMode && (nutritionSettings?.wearableProfile ?? "full") === "full";
  const recoveryRecords = [
    ...(daily?.recovery ? [daily.recovery] : []),
    ...[...(history30?.days ?? [])]
      .reverse()
      .map((d) => d.recovery)
      .filter((r): r is NonNullable<typeof r> => r != null),
  ].filter((record) => record.day <= today).sort((a, b) => b.day.localeCompare(a.day));
  const dayPulse = pulseInsights?.day === today ? pulseInsights : null;
  const vo2Record = recoveryRecords.find((record) => record.vo2Max != null) ?? null;
  const latestBodyFat = isFitbitMode
    ? (recoveryRecords.find((r) => r.bodyFatPct != null)?.bodyFatPct ?? null)
    : null;
  const latestVo2Max = isFitbitMode
    ? (recoveryRecords.find((r) => r.vo2Max != null)?.vo2Max ?? null)
    : null;

  const weightMetric = metrics.find((m) => m.key === "weight")!;
  const weightReadings = weightReadingsThrough(readings, snapshot.weightHistory ?? [...(history30?.days ?? []), ...(daily ? [daily] : [])], today, nutritionSettings?.sourceSettings?.weight);
  const weightSummary = summary(weightReadings, today);
  const latestWeightKg = weightSummary.latest?.value ?? null;
  const sparkFrom = addDays(today, -13);
  const recentTrend = weightTrend(weightReadings, today, sparkFrom);
  const trendValues = recentTrend.flatMap((point) => point.average == null ? [] : [point.average]);
  const minWeight = Math.min(...trendValues);
  const weightSpan = Math.max(...trendValues) - minWeight;
  let penDown = false;
  const weightSparkPath = trendValues.length < 2 ? "" : recentTrend.map(({ date, average }) => {
    if (average == null) { penDown = false; return ""; }
    const x = 3 + (Date.parse(date) - Date.parse(sparkFrom)) / (13 * 86_400_000) * 124;
    const y = weightSpan > 0 ? 30 - (average - minWeight) / weightSpan * 24 : 17;
    const command = penDown ? "L" : "M";
    penDown = true;
    return `${command}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const selected = readings.filter((r) => r.date === date);
  const [waistMetric, leftMetric, rightMetric] = metrics;
  const [waist, left, right] = [waistMetric, leftMetric, rightMetric].map(
    (m) => summary(readingsFor(readings, m), today).latest?.value,
  );
  const ratio = (val: number | undefined, base: number | null | undefined) =>
    val != null && base != null && base > 0 ? (val / base).toFixed(2) : "—";

  const recentDates = [...new Set(readings.map((r) => r.date))]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 12);

  function submitLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalMsg("");
    const form = new FormData(event.currentTarget);
    const values = metrics.flatMap((metric) => {
      const raw = String(form.get(metric.key) ?? "").trim();
      if (raw === "") return [];
      const value = /^\d+(?:[.,]\d+)?$/.test(raw) ? Number(raw.replace(",", ".")) : NaN;
      return [{ key: metric.key, value: value / displayValue(1, metric, settings.units) }];
    });
    if (!values.length) {
      setLocalMsg("Enter at least one measurement.");
      return;
    }
    if (values.some(({ value }) => !Number.isFinite(value) || value <= 0)) {
      setLocalMsg("Enter positive numbers for measurements.");
      return;
    }
    const note = String(form.get("note") ?? "");
    void onSaveTracker(
      {
        action: "log",
        data: { date, values, note: note || (form.get("clearNotes") ? "" : undefined) },
      },
      "Measurements saved.",
    ).then(() => setPage(null));
  }

  if (page === "physique") {
    return (
      <PhysiqueCheckinView
        today={today}
        latestWeight={latestWeightKg}
        latestBodyFat={latestBodyFat}
        onBack={() => setPage(null)}
        onMessage={onMessage}
      />
    );
  }

  if (page === "bodyfat" || page === "vo2") {
    const isFat = page === "bodyfat";
    const series = [...recoveryRecords]
      .filter((r) => (isFat ? r.bodyFatPct != null : r.vo2Max != null))
      .reverse()
      .map((r) => ({ day: r.day.slice(5), value: Number((isFat ? r.bodyFatPct! : r.vo2Max!).toFixed(1)) }));
    const latest = series.at(-1)?.value ?? null;
    const avg = series.length ? Number((series.reduce((s, d) => s + d.value, 0) / series.length).toFixed(1)) : null;
    const delta = series.length >= 2 ? Number((series.at(-1)!.value - series[0].value).toFixed(1)) : null;
    const unit = isFat ? "%" : "ml/kg/min";
    return (
      <>
        <div className="page-header sticky-subpage-header" style={{ marginBottom: ".2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button type="button" className="secondary compact" onClick={() => setPage(null)} style={{ minHeight: "36px" }}>
              <ArrowLeft size={16} /> Back
            </button>
            <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
              {isFat ? "Body Fat % Trend" : "VO₂ Max Trend"}
            </h1>
            <div style={{ minWidth: "56px" }} />
          </div>
        </div>
        <section className="card chart-card">
          {series.length === 0 ? (
            <p className="empty">No synced {isFat ? "body fat" : "VO₂ max"} history in the last 30 days.</p>
          ) : (
            <>
              <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                <div className="energy-cell"><span>Latest</span><strong className="num">{latest} {unit}</strong></div>
                <div className="energy-cell"><span>Period avg</span><strong className="num">{avg} {unit}</strong></div>
                <div className="energy-cell"><span>Change</span><strong className="num">{delta == null ? "—" : `${delta > 0 ? "+" : ""}${delta}`}</strong></div>
              </div>
              {delta != null && (
                <div className="chart-takeaway is-info">
                  {Math.abs(delta) < 0.2
                    ? `${isFat ? "Body fat" : "VO₂ max"} steady over ${series.length} observations.`
                    : `${isFat ? "Body fat" : "VO₂ max"} ${delta > 0 ? "up +" : "down −"}${Math.abs(delta).toFixed(1)} ${unit}.`}
                </div>
              )}
              <div className="chart" style={{ height: 240, marginTop: ".65rem" }}>
                <ResponsiveContainer width="100%" height="100%">
                  {isFat ? (
                    <LineChart data={series} margin={{ left: -12, right: 10, top: 10 }}>
                      <CartesianGrid vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                      <YAxis width={44} domain={["auto", "auto"]} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v) => `${v}%`} />
                      <Line type="monotone" dataKey="value" name="Body fat (%)" stroke="var(--amber)" strokeWidth={2.4} dot={{ r: 3 }} isAnimationActive={false} />
                    </LineChart>
                  ) : (
                    <BarChart data={series} margin={{ left: -12, right: 10, top: 10 }}>
                      <CartesianGrid vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                      <YAxis width={44} domain={["dataMin - 2", "dataMax + 2"]} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v) => `${v} ml/kg/min`} />
                      <Bar dataKey="value" name="VO₂ max" fill="var(--teal)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </>
          )}
        </section>
      </>
    );
  }

  if (page === "trends") {
    return (
      <>
        <div className="page-header sticky-subpage-header" style={{ marginBottom: ".2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button type="button" className="secondary compact" onClick={() => setPage(null)} style={{ minHeight: "36px" }}>
              <ArrowLeft size={16} /> Back
            </button>
            <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
              Measurement Trends
            </h1>
            <button type="button" className="compact" onClick={() => setPage("log")} style={{ minHeight: "36px" }}>
              <Plus size={15} /> Log
            </button>
          </div>
        </div>
        <TrendChart key={trendMetric ?? "auto"} initialMetric={trendMetric} readings={readings} weights={weightReadings} today={today} units={settings.units} height={settings.heightCm} />
      </>
    );
  }

  if (page === "log") {
    return (
      <>
        <div className="page-header sticky-subpage-header" style={{ marginBottom: ".2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button type="button" className="secondary compact" onClick={() => setPage(null)} style={{ minHeight: "36px" }}>
              <ArrowLeft size={16} /> Back
            </button>
            <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
              Log Measurement
            </h1>
            <div style={{ minWidth: "56px" }} />
          </div>
        </div>

        <form className="card" key={date + JSON.stringify(selected)} onSubmit={submitLog} method="post" style={{ display: "grid", gap: ".75rem" }}>
          <label>
            Date
            <input
              type="date"
              required
              value={date}
              max={today}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
          </label>
          <div className="input-grid">
            {metrics.map((metric) => {
              const value = readingsFor(selected, metric)[0]?.value;
              return (
                <label key={metric.key}>
                  {metric.label} ({displayUnit(metric, settings.units)})
                  <input
                    name={metric.key}
                    inputMode="decimal"
                    placeholder="—"
                    defaultValue={
                      value == null ? "" : String(Number(displayValue(value, metric, settings.units).toFixed(4)))
                    }
                  />
                </label>
              );
            })}
          </div>
          <label>
            Notes
            <input
              name="note"
              type="text"
              placeholder="Optional note (e.g. morning fasted)"
              defaultValue={selected.find((r) => r.note)?.note ?? ""}
            />
          </label>
          {localMsg && <p role="alert" style={{ color: "var(--danger-fg)", fontSize: ".82rem", margin: 0 }}>{localMsg}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save measurements"}
          </Button>
        </form>

        {recentDates.length > 0 && (
          <section className="card" style={{ display: "grid", gap: ".2rem" }}>
            <h2 style={{ fontSize: "1rem", margin: "0 0 .25rem" }}>Recent Entries</h2>
            {recentDates.map((d) => {
              const dayReadings = readings.filter((r) => r.date === d);
              return (
                <button
                  key={d}
                  type="button"
                  className="compact-row-btn"
                  onClick={() => setDate(d)}
                >
                  <div>
                    <strong className="num" style={{ fontSize: ".86rem" }}>{d}</strong>
                    <div style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                      {dayReadings
                        .slice(0, 3)
                        .map((r) => {
                          const m = metrics.find((x) => x.key === r.metric);
                          return m ? `${m.label}: ${readout(r.value, m, settings.units)} ${displayUnit(m, settings.units)}` : "";
                        })
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <ChevronRight size={15} style={{ color: "var(--muted)" }} />
                </button>
              );
            })}
          </section>
        )}
      </>
    );
  }

  return (
    <>
      <div className="page-header" style={{ marginBottom: ".1rem" }}>
        <div className="page-header-title">
          <h1 style={{ fontSize: "1.45rem", letterSpacing: "-0.03em" }}>Body</h1>
        </div>
        <div className="header-actions">
          <button type="button" className="compact" onClick={() => setPage("log")}>
            <Plus size={15} /> Log
          </button>
        </div>
      </div>

      {/* Uniform compact 2-column Body Metrics grid — every tile opens its chart */}
      <div className="body-metric-grid" aria-label="Body metrics">
        <button type="button" className="card card-interactive body-metric-tile" onClick={() => onOpenTrends("weight")}>
          <div className="split-row">
            <span className="eyebrow">Weight</span>
            <ChevronRight size={14} style={{ color: "var(--muted)" }} />
          </div>
          <div className="body-metric-val num">
            {latestWeightKg != null ? numFmt.format(displayValue(latestWeightKg, weightMetric, settings.units)) : "—"}{" "}
            <small>{displayUnit(weightMetric, settings.units)}</small>
          </div>
          <div className="body-metric-sub">
            <span>7d {readout(weightSummary.weekly, weightMetric, settings.units)}</span>
            {weightSparkPath ? (
              <svg width="56" height="16" viewBox="0 0 130 34" aria-hidden="true">
                <path fill="none" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" d={weightSparkPath} />
              </svg>
            ) : (
              <TrendingUp size={12} />
            )}
          </div>
        </button>

        {isFitbitMode && latestBodyFat != null && (
          <button type="button" className="card card-interactive body-metric-tile" onClick={() => setPage("bodyfat")}>
            <div className="split-row">
              <span className="eyebrow">Body Fat</span>
              <ChevronRight size={14} style={{ color: "var(--muted)" }} />
            </div>
            <div className="body-metric-val num">{Number(latestBodyFat.toFixed(1))}<small>%</small></div>
            <div className="body-metric-sub"><span>Wearable trend</span><TrendingUp size={12} /></div>
          </button>
        )}

        {isFitbitMode && latestVo2Max != null && (
          <button type="button" className="card card-interactive body-metric-tile" onClick={() => setPage("vo2")}>
            <div className="split-row">
              <span className="eyebrow">VO₂ Max</span>
              <ChevronRight size={14} style={{ color: "var(--muted)" }} />
            </div>
            <div className="body-metric-val num">{Number(latestVo2Max.toFixed(1))} <small>ml/kg</small></div>
            <div className="body-metric-sub"><span>{dayPulse?.fitnessLevel.category ?? "Synced"}</span><TrendingUp size={12} /></div>
          </button>
        )}

        {(() => {
          const wearableCount = (isFitbitMode && latestBodyFat != null ? 1 : 0) + (isFitbitMode && latestVo2Max != null ? 1 : 0);
          const list = metrics.filter((metric, index) => metric.key !== "weight" && (index < 4 || readingsFor(readings, metric).length > 0));
          if ((1 + wearableCount + list.length) % 2 === 1) {
            const extra = metrics.find((metric) => metric.key !== "weight" && !list.some((m) => m.key === metric.key));
            if (extra) list.push(extra);
          }
          return list.map((metric) => {
            const { latest, change, weekly } = summary(readingsFor(readings, metric), today);
            return (
              <button
                type="button"
                className="card card-interactive body-metric-tile"
                key={metric.key}
                onClick={() => { setTrendMetric(metric.key); setPage("trends"); }}
              >
                <div className="split-row">
                  <span className="eyebrow">{metric.label}</span>
                  <ChevronRight size={14} style={{ color: "var(--muted)" }} />
                </div>
                <div className="body-metric-val num">
                  {readout(latest?.value, metric, settings.units)}{" "}
                  <small>{displayUnit(metric, settings.units)}</small>
                </div>
                <div className="body-metric-sub">
                  <span>7d {readout(weekly, metric, settings.units)}</span>
                  <span className="num" style={{ fontWeight: 650, color: change != null && change < 0 ? "var(--status-good)" : "var(--text)" }}>
                    {change != null && change > 0 ? "+" : ""}{readout(change, metric, settings.units)}
                  </span>
                </div>
              </button>
            );
          });
        })()}
      </div>

      {/* Ratios & Recomp */}
      <section className="card" style={{ display: "grid", gap: ".45rem" }} aria-label="Body insights">
        <div className="split-row">
          <span className="eyebrow">Ratios &amp; Recomp</span>
          <button type="button" className="silk-chip-btn" onClick={() => setPage("trends")}>
            <TrendingUp size={12} /> All charts
          </button>
        </div>
        <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
          <div className="energy-cell"><span>Waist/Height</span><strong className="num">{ratio(waist, settings.heightCm)}</strong></div>
          <div className="energy-cell"><span>Arm/Waist</span><strong className="num">{ratio(left == null || right == null ? undefined : (left + right) / 2, waist)}</strong></div>
          <div className="energy-cell"><span>4-Wk Trend</span><strong style={{ fontSize: ".8rem" }}>{recomp(readings, today)}</strong></div>
        </div>
      </section>

      {/* Physique Check-in & Timelapse */}
      <button type="button" className="card card-interactive" onClick={() => setPage("physique")} style={{ padding: ".72rem .85rem" }}>
        <div className="split-row">
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem" }}>
            <span className="brand-badge" style={{ width: 34, height: 34, borderRadius: 10 }}>
              <Camera size={16} />
            </span>
            <div>
              <strong style={{ fontSize: ".9rem" }}>Physique Check-in &amp; Timelapse</strong>
              <div style={{ fontSize: ".73rem", color: "var(--muted)" }}>Encrypted progress photos &amp; timelapse</div>
            </div>
          </div>
          <ChevronRight size={16} style={{ color: "var(--muted)" }} />
        </div>
      </button>

      {/* Biological Age & Healthspan Card (Body tab only) */}
      {showBiologicalAge && dayPulse && (
        <section className="card" style={{ display: "grid", gap: ".55rem" }} aria-label="Biological Age and Healthspan">
          <div className="split-row">
            <span className="eyebrow">Biological Age &amp; Healthspan</span>
            {dayPulse.biologicalAge.deltaYears != null && (
              <span
                className={`pill num ${dayPulse.biologicalAge.deltaYears <= 0 ? "teal-soft" : "amber-soft"}`}
              >
                {dayPulse.biologicalAge.deltaYears <= 0
                  ? `${Math.abs(dayPulse.biologicalAge.deltaYears).toFixed(1)} yrs younger`
                  : `+${dayPulse.biologicalAge.deltaYears.toFixed(1)} yrs`}
              </span>
            )}
          </div>

          {dayPulse.biologicalAge.status === "needs_profile" ? (
            <div className="bevel-awaiting-strip">
              <span>Add Birth Date &amp; Sex in Settings to unlock Biological Age &amp; VO₂ percentile.</span>
              {onOpenSettings && (
                <button
                  type="button"
                  className="secondary compact"
                  style={{ minHeight: "30px", fontSize: ".74rem" }}
                  onClick={onOpenSettings}
                >
                  Open Settings
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                <div className="energy-cell">
                  <span>Biological Age</span>
                  <strong className="num" style={{ color: "var(--recovery-color)" }}>
                    {dayPulse.biologicalAge.biologicalAge != null
                      ? `${dayPulse.biologicalAge.biologicalAge.toFixed(1)}y`
                      : "—"}
                  </strong>
                </div>
                <div className="energy-cell">
                  <span>Pace of Aging</span>
                  <strong className="num">
                    {dayPulse.biologicalAge.paceOfAging != null
                      ? `${dayPulse.biologicalAge.paceOfAging.toFixed(2)}x`
                      : "—"}
                  </strong>
                </div>
                <div className="energy-cell">
                  <span>VO₂ Percentile</span>
                  <strong className="num" style={{ color: "var(--accent)" }}>
                    {dayPulse.fitnessLevel.percentile != null
                      ? `${dayPulse.fitnessLevel.percentile}th`
                      : "—"}
                  </strong>
                </div>
              </div>

              {(dayPulse.fitnessLevel.category || latestVo2Max != null) && (
                <div style={{ fontSize: ".76rem", color: "var(--muted)" }}>
                  Cardio Fitness:{" "}
                  <strong style={{ color: "var(--text)", textTransform: "capitalize" }}>
                    {dayPulse.fitnessLevel.category ?? "Recorded"}
                  </strong>
                  {latestVo2Max != null ? ` (${Number(latestVo2Max.toFixed(1))} ml/kg/min` : ""}
                  {vo2Record ? ` · ${formatSourceLabel(vo2Record.source)} ${vo2Record.day})` : latestVo2Max != null ? ")" : ""}
                </div>
              )}

              {dayPulse.biologicalAge.status === "provisional" && (
                <div style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                  Early estimate ({dayPulse.biologicalAge.activeDays}d synced) — stabilizes after 20+ days.
                </div>
              )}

              {dayPulse.biologicalAge.contributors.length > 0 && (
                <>
                  <button
                    type="button"
                    className="secondary compact"
                    style={{ minHeight: "32px", fontSize: ".74rem" }}
                    onClick={() => setBioExpanded((v) => !v)}
                  >
                    {bioExpanded ? "Hide factor breakdown" : `View ${dayPulse.biologicalAge.contributors.length} healthspan factors`}
                  </button>
                  {bioExpanded && (
                    <div style={{ display: "grid", gap: ".3rem" }}>
                      {dayPulse.biologicalAge.contributors.map((c) => (
                        <div key={c.key} className="split-row" style={{ fontSize: ".78rem" }}>
                          <span>
                            <strong>{c.label}</strong>{" "}
                            <span style={{ color: "var(--muted)" }}>({c.valueText})</span>
                          </span>
                          <span className={`pill num ${c.deltaYears <= 0 ? "teal-soft" : "amber-soft"}`}>
                            {c.deltaYears > 0 ? `+${c.deltaYears}` : c.deltaYears} y
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
