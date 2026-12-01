"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { displayUnit, displayValue, metrics, type Units, type WeightTrendPoint } from "../lib/metrics";

const weight = metrics.find((metric) => metric.key === "weight")!;
const dayMs = 86_400_000;
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const monthDate = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const weightNumber = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function WeightTrendChart({ points, units }: { points: WeightTrendPoint[]; units: Units }) {
  const observed = points.filter((point) => point.value != null);
  const valid = points.filter((point) => point.average != null);
  const latest = observed.at(-1);
  const latestAverage = valid.at(-1);

  if (!latestAverage) return <p className="empty">No weigh-ins in this range. Choose a longer range or log your weight.</p>;

  const unit = displayUnit(weight, units);
  const valueText = (kg: number) => `${weightNumber.format(displayValue(kg, weight, units))} ${unit}`;
  const chart = points.map((point) => ({
    ...point,
    time: Date.parse(`${point.date}T00:00:00Z`),
    raw: point.value == null ? null : displayValue(point.value, weight, units),
    trend: point.average == null ? null : displayValue(point.average, weight, units),
  }));
  const firstTime = chart[0].time;
  const lastTime = chart[chart.length - 1].time;
  const dateFormat = lastTime - firstTime >= 150 * dayMs ? monthDate : shortDate;
  const xDomain: [number, number] = firstTime === lastTime
    ? [firstTime - dayMs / 2, lastTime + dayMs / 2]
    : [firstTime, lastTime];
  const changeKg = observed.length >= 2 ? latestAverage.average! - valid[0].average! : null;
  const change = changeKg == null ? null : Math.round(displayValue(changeKg, weight, units) * 10) / 10 || 0;

  return (
    <section className="weight-history" aria-label="Weight history">
      <div className="weight-history-stats">
        <div>
          <span>Latest weigh-in</span>
          <strong>{latest?.value == null ? "—" : valueText(latest.value)}</strong>
          {latest && <small>{shortDate.format(Date.parse(latest.date))}</small>}
        </div>
        <div>
          <span>7-day average</span>
          <strong>{valueText(latestAverage.average!)}</strong>
          <small>{shortDate.format(Date.parse(latestAverage.date))} · {latestAverage.count} {latestAverage.count === 1 ? "weigh-in" : "weigh-ins"}</small>
        </div>
        <div>
          <span>Trend change</span>
          <strong>{change == null ? "—" : `${change > 0 ? "+" : ""}${weightNumber.format(change)} ${unit}`}</strong>
          {change != null && <small>In this range</small>}
        </div>
      </div>
      <div className="weight-history-plot">
        <ResponsiveContainer width="100%" height={238}>
          <LineChart data={chart} margin={{ top: 12, right: 18, left: 0, bottom: 2 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            <XAxis dataKey="time" type="number" domain={xDomain} scale="time" tickCount={5} minTickGap={20}
              tickMargin={8} tickFormatter={(value: number) => dateFormat.format(value)} stroke="var(--muted)" tick={{ fontSize: 11 }} />
            <YAxis width={47} domain={["dataMin - 0.5", "dataMax + 0.5"]} tickCount={5} stroke="var(--muted)"
              tick={{ fontSize: 11 }} tickFormatter={(value: number) => Number(value.toFixed(1)).toString()} />
            <Tooltip cursor={{ stroke: "var(--border-strong)" }} content={({ active, payload }) => {
              const row = payload?.[0]?.payload as (typeof chart)[number] | undefined;
              if (!active || !row) return null;
              return <div className="weight-history-tooltip">
                <strong>{fullDate.format(row.time)}</strong>
                {row.value != null && <span>Weigh-in {valueText(row.value)}</span>}
                {row.average != null && <span>7-day average {valueText(row.average)} · {row.count} {row.count === 1 ? "weigh-in" : "weigh-ins"}</span>}
              </div>;
            }} />
            <Line name="7-day average" type="linear" dataKey="trend" stroke="var(--accent)" strokeWidth={2.6}
              dot={valid.length === 1 ? { r: 4, fill: "var(--accent)" } : false} connectNulls={false} isAnimationActive={false} />
            <Line name="Weigh-in" dataKey="raw" stroke="none" dot={{ r: observed.length > 180 ? 2 : 3, stroke: "none", fill: "var(--accent-2)" }}
              activeDot={{ r: 5, stroke: "var(--surface)", fill: "var(--accent-2)" }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="weight-history-legend">
        <span><i aria-hidden="true" /> 7-day average</span>
        <span><i aria-hidden="true" /> Weigh-ins · {unit}</span>
      </div>
      <p className="weight-history-note">Each point averages weigh-ins from that day and the six days before it. Gaps mark windows with no weigh-ins.</p>
    </section>
  );
}
