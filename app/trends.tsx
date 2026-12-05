"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { displayUnit, displayValue, metrics, movingAverage, readingsFor, shiftDate, summary, type Reading, type Units } from "../lib/metrics";

import { WeightTrendChart } from "./weight-trend";

const num = new Intl.NumberFormat("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function TrendChart({ readings, weights, today, units, height, initialMetric }: { readings: Reading[]; weights: Reading[]; today: string; units: Units; height: number | null; initialMetric?: string }) {
  const hasData = (key: string) => {
    const metric = metrics.find((item) => item.key === key);
    if (!metric) return false;
    return (key === "weight" ? weights : readingsFor(readings, metric)).filter((r) => ("date" in r ? r.date : "") <= today).length > 0;
  };
  const [metricKey, setMetric] = useState<string>(() => {
    if (initialMetric && metrics.some((m) => m.key === initialMetric)) return initialMetric;
    if (weights.length > 0) return "weight";
    return metrics.find((m) => hasData(m.key))?.key ?? "weight";
  });
  const [period, setPeriod] = useState(() => {
    const metric = metrics.find((item) => item.key === metricKey);
    const rows = metric ? (metric.key === "weight" ? weights : readingsFor(readings, metric)) : [];
    const recent = rows.some((r) => r.date <= today && r.date >= shiftDate(today, -27));
    return rows.length > 0 && !recent ? 0 : 28;
  });
  const [mode, setMode] = useState<"line" | "bar">("line");
  const metric = metrics.find((item) => item.key === metricKey)!;
  const chart = useMemo(() => movingAverage(readingsFor(readings, metric))
    .filter((row) => row.date <= today && (!period || row.date >= shiftDate(today, 1 - period)))
    .map((row) => ({ ...row, value: displayValue(row.value, metric, units), average: displayValue(row.average, metric, units) })),
  [readings, metric, period, today, units]);

  const stats = useMemo(() => {
    if (!chart.length) return null;
    const unit = displayUnit(metric, units);
    const latest = chart[chart.length - 1];
    const first = chart[0];
    const change = chart.length >= 2 ? latest.average - first.average : null;
    const weekly = summary(readingsFor(readings, metric), today).weekly;
    return { unit, latest: latest.value, weekly: weekly == null ? null : displayValue(weekly, metric, units), change };
  }, [chart, metric, units, readings, today]);

  const takeaway = stats?.change == null ? null
    : Math.abs(stats.change) < 0.05 ? `${metric.label} holding steady over this range.`
      : `${metric.label} ${stats.change < 0 ? "down" : "up"} ${num.format(Math.abs(stats.change))} ${stats.unit} over this range.`;

  return <section className="card chart-card">
    <div className="pill-tabs" role="tablist" aria-label="Trend metric">
      {metrics.map((m) => <button key={m.key} type="button" role="tab" aria-selected={metricKey === m.key} onClick={() => setMetric(m.key)}>
        {hasData(m.key) && <span className="tab-dot" aria-hidden="true" />}{m.label}</button>)}
    </div>
    <div className="chart-controls">
      <div className="segments" aria-label="Date range">{[[28, "4w"], [84, "12w"], [0, "All"]].map(([value, label]) =>
        <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(Number(value))}>{label}</button>)}</div>
      {metric.key !== "weight" && <div className="segments" aria-label="Chart type">{(["line", "bar"] as const).map((value) =>
        <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>{value === "line" ? "Line" : "Bars"}</button>)}</div>}
    </div>
    {metric.key === "weight" ? <WeightTrendChart readings={weights} through={today}
      from={period ? shiftDate(today, 1 - period) : undefined} units={units} /> : chart.length === 0 ? <p className="empty">No {metric.label.toLowerCase()} measurements in this range. Try All, or log one from the Body tab.</p> :
      <>
        {stats && <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
          <div className="energy-cell"><span>Latest</span><strong className="num">{num.format(stats.latest)} {stats.unit}</strong></div>
          <div className="energy-cell"><span>7d avg</span><strong className="num">{stats.weekly == null ? "—" : `${num.format(stats.weekly)} ${stats.unit}`}</strong></div>
          <div className="energy-cell"><span>Change</span><strong className="num">{stats.change == null ? "—" : `${stats.change > 0 ? "+" : ""}${num.format(stats.change)}`}</strong></div>
        </div>}
        {takeaway && <div className="chart-takeaway is-info">{takeaway}</div>}
        <div className="chart" role="img" aria-label={`${metric.label} raw data and 7-day moving average in ${displayUnit(metric, units)}`}>
          <ResponsiveContainer width="100%" height={280}>
            {mode === "bar" ? <BarChart data={chart} margin={{ left: -15, right: 12, top: 20 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="date" tickFormatter={(date) => date.slice(5)} stroke="var(--muted)" tick={{ fontSize: 11 }} />
              <YAxis width={56} domain={["auto", "auto"]} stroke="var(--muted)" tick={{ fontSize: 11 }} />
              <Tooltip formatter={(value) => value == null ? "" : `${Number(value).toFixed(1)} ${displayUnit(metric, units)}`}
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--border-strong)", borderRadius: 12, color: "var(--text)" }} />
              {metric.key === "waist" && height && <ReferenceLine ifOverflow="extendDomain" y={displayValue(height / 2, metric, units)} stroke="var(--amber)" strokeDasharray="5 5" />}
              <Bar name="Raw" dataKey="value" fill="var(--accent)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart> : <LineChart data={chart} margin={{ left: -15, right: 12, top: 20 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="date" tickFormatter={(date) => date.slice(5)} stroke="var(--muted)" tick={{ fontSize: 11 }} />
              <YAxis width={56} domain={["auto", "auto"]} stroke="var(--muted)" tick={{ fontSize: 11 }} />
              <Tooltip formatter={(value) => value == null ? "" : `${Number(value).toFixed(1)} ${displayUnit(metric, units)}`}
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--border-strong)", borderRadius: 12, color: "var(--text)" }} />
              {metric.key === "waist" && height && <ReferenceLine ifOverflow="extendDomain" y={displayValue(height / 2, metric, units)} stroke="var(--amber)" strokeDasharray="5 5" />}
              <Line name="Raw" type="linear" dataKey="value" stroke="var(--accent-2)" strokeWidth={1.7} dot={{ r: 3 }} isAnimationActive={false} />
              <Line name="7-day average" type="linear" dataKey="average" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </LineChart>}
          </ResponsiveContainer>
        </div>
        <div className="chart-legend">
          <span style={{ color: "var(--accent-2)" }}>Raw · {displayUnit(metric, units)}</span>
          {mode === "line" && <span style={{ color: "var(--accent)" }}>7-day average</span>}
          {metric.key === "waist" && height && <span style={{ color: "var(--amber)" }}>Waist reference</span>}
        </div>
      </>}
  </section>;
}
