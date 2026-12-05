"use client";

import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { displayUnit, displayValue, metrics, weeklyWeightTrend, type Reading, type Units } from "../lib/metrics";

const weight = metrics.find((metric) => metric.key === "weight")!;
const dayMs = 86_400_000;
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const monthDate = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const weightNumber = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function weightTicks(values: number[], units: Units) {
  const min = values.reduce((a, b) => Math.min(a, b));
  const max = values.reduce((a, b) => Math.max(a, b));
  const span = max - min;
  const minimumSpan = units === "metric" ? 0.5 : 1;
  const pad = Math.max(span * 0.12, (minimumSpan - span) / 2);
  const interval = (span + 2 * pad) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(interval));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((size) => size >= interval) ?? 10 * magnitude;
  const first = Math.floor((min - pad) / step);
  const last = Math.ceil((max + pad) / step);
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toFixed(3)));
}

export function WeightTrendChart({ readings, through, from, units }: { readings: Reading[]; through: string; from?: string; units: Units }) {
  const { points, latest } = useMemo(() => weeklyWeightTrend(readings, through, from), [readings, through, from]);
  const valid = points.filter((point): point is typeof point & { average: number } => point.average != null);
  const latestAverage = valid.at(-1);

  if (!latestAverage) return <p className="empty">No weigh-ins in this range. Choose a longer range or log your weight.</p>;

  const unit = displayUnit(weight, units);
  const valueText = (kg: number) => `${weightNumber.format(displayValue(kg, weight, units))} ${unit}`;
  const chart = points.map((point) => ({
    ...point,
    time: Date.parse(`${point.date}T00:00:00Z`),
    trend: point.average == null ? null : displayValue(point.average, weight, units),
  }));
  const firstTime = chart[0].time;
  const lastTime = chart[chart.length - 1].time;
  const dateFormat = lastTime - firstTime >= 150 * dayMs ? monthDate : shortDate;
  const xDomain: [number, number] = [firstTime - dayMs / 2, lastTime + dayMs / 2];
  const yTicks = weightTicks(valid.map((point) => displayValue(point.average, weight, units)), units);
  const changeKg = valid.length >= 2 ? latestAverage.average - valid[0].average : null;
  const change = changeKg == null ? null : Math.round(displayValue(changeKg, weight, units) * 10) / 10 || 0;
  const spanWeeks = valid.length >= 2 ? (Date.parse(valid[valid.length - 1].date) - Date.parse(valid[0].date)) / (7 * dayMs) : 0;
  const perWeek = change != null && spanWeeks >= 1 ? change / spanWeeks : null;
  const pace = perWeek == null ? null
    : Math.abs(perWeek) < 0.1 ? `Holding steady (±${weightNumber.format(Math.abs(perWeek))} ${unit}/wk)`
      : `Trending ${perWeek < 0 ? "down −" : "up +"}${weightNumber.format(Math.abs(perWeek))} ${unit}/wk over ${Math.round(spanWeeks)} weeks`;

  return (
    <section className="weight-history" aria-label="Weight history">
      <div className="weight-history-stats">
        <div>
          <span>Latest weigh-in</span>
          <strong>{latest?.value == null ? "—" : valueText(latest.value)}</strong>
          {latest && <small>{shortDate.format(Date.parse(latest.date))}</small>}
        </div>
        <div>
          <span>Weekly average</span>
          <strong>{valueText(latestAverage.average)}</strong>
          <small>Week of {shortDate.format(Date.parse(latestAverage.date))}</small>
        </div>
        <div>
          <span>Trend change</span>
          <strong>{change == null ? "—" : `${change > 0 ? "+" : ""}${weightNumber.format(change)} ${unit}`}</strong>
          {change != null && <small>First to last week</small>}
        </div>
      </div>
      {pace && <div className="chart-takeaway is-info">{pace}</div>}
      <div className="weight-history-plot">
        <ResponsiveContainer width="100%" height={238}>
          <LineChart data={chart} margin={{ top: 12, right: 18, left: 0, bottom: 2 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            <XAxis dataKey="time" type="number" domain={xDomain} scale="utc" tickCount={5} minTickGap={20}
              ticks={firstTime === lastTime ? [firstTime] : undefined}
              tickMargin={8} tickFormatter={(value: number) => dateFormat.format(value)} stroke="var(--muted)" tick={{ fontSize: 11 }} />
            <YAxis width={47} domain={[yTicks[0], yTicks.at(-1)!]} ticks={yTicks} stroke="var(--muted)" tick={{ fontSize: 11 }} />
            <Tooltip cursor={{ stroke: "var(--border-strong)" }} content={({ active, payload }) => {
              const row = payload?.[0]?.payload as (typeof chart)[number] | undefined;
              if (!active || row?.average == null) return null;
              return <div className="weight-history-tooltip">
                <strong>{fullDate.formatRange(Date.parse(from && row.date < from ? from : row.date), Date.parse(row.through))}</strong>
                <span>{valueText(row.average)} · {row.count} {row.count === 1 ? "weigh-in" : "weigh-ins"}</span>
              </div>;
            }} />
            <Line name="Weekly average" type="linear" dataKey="trend" stroke="var(--accent)" strokeWidth={2.6}
              dot={{ r: valid.length > 30 ? 2 : 3.5, stroke: "none", fill: "var(--accent)" }} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="weight-history-legend">
        <span><i aria-hidden="true" /> Weekly average · {unit}</span>
      </div>
      <p className="weight-history-note">One average per Monday–Sunday week, using weigh-ins in this range.</p>
    </section>
  );
}
