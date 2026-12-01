import { DEFAULT_ENERGY_PRIORITY, pickSourceRow } from "./source-priority";
import type { SourceRule } from "./data-source-settings";

export const metrics = [
  { key: "waist", label: "Waist", metric: "waist", side: "none", unit: "cm" },
  { key: "left-bicep", label: "Left bicep", metric: "bicep", side: "left", unit: "cm" },
  { key: "right-bicep", label: "Right bicep", metric: "bicep", side: "right", unit: "cm" },
  { key: "chest", label: "Chest", metric: "chest", side: "none", unit: "cm" },
  { key: "hips", label: "Hips", metric: "hips", side: "none", unit: "cm" },
  { key: "left-thigh", label: "Left thigh", metric: "thigh", side: "left", unit: "cm" },
  { key: "right-thigh", label: "Right thigh", metric: "thigh", side: "right", unit: "cm" },
  { key: "neck", label: "Neck", metric: "neck", side: "none", unit: "cm" },
  { key: "weight", label: "Weight", metric: "weight", side: "none", unit: "kg" },
] as const;

export type Metric = (typeof metrics)[number];
export type Reading = { id: string; metric: string; side: string; date: string; value: number; note: string };
export type Units = "metric" | "imperial";
export type WeightSourceDay = {
  day: string;
  energy?: { weightKg?: number | null } | null;
  weightSources?: { source: string; value: number }[];
};

export function readingsFor(readings: Reading[], metric: Metric) {
  return readings.filter((r) => r.metric === metric.metric && r.side === metric.side);
}

// The measurement log owns same-day weights. Older imports can exist only in energy history.
export function weightReadingsThrough(
  readings: Reading[],
  energyDays: readonly WeightSourceDay[],
  through: string,
  preference?: SourceRule,
) {
  if (preference) {
    type Candidate = { source: string; reading: Reading };
    const available = new Map<string, Candidate[]>();
    for (const { day, weightSources } of energyDays) {
      if (day > through) continue;
      available.set(day, (weightSources ?? []).map((entry) => ({
        source: entry.source,
        reading: { id: day, date: day, metric: "weight", side: "none", value: entry.value, note: "" },
      })));
    }
    for (const reading of readings) {
      if (reading.metric !== "weight" || reading.side !== "none" || reading.date > through) continue;
      const source = /^Synced from|^Imported from/i.test(reading.note)
        ? (/google|fitbit/i.test(reading.note) ? "google"
          : /apple/i.test(reading.note) ? "apple"
            : DEFAULT_ENERGY_PRIORITY.find((key) => reading.note.toLowerCase().includes(key.replaceAll("_", " "))) ?? "unknown")
        : "manual";
      const day = available.get(reading.date) ?? [];
      available.set(reading.date, [{ source, reading }, ...day.filter((item) => item.source !== source)]);
    }
    return [...available.values()].flatMap((rows) => {
      const chosen = pickSourceRow(rows, preference, ["manual", ...DEFAULT_ENERGY_PRIORITY], () => true);
      return chosen ? [chosen.reading] : [];
    }).sort((a, b) => a.date.localeCompare(b.date));
  }
  const byDay = new Map<string, Reading>();
  for (const { day, energy, weightSources } of energyDays) {
    if (day > through) continue;
    const value = energy?.weightKg ?? (weightSources && pickSourceRow(weightSources, undefined, DEFAULT_ENERGY_PRIORITY, () => true)?.value);
    if (value != null) byDay.set(day, { id: day, date: day, metric: "weight", side: "none", value, note: "" });
  }
  for (const reading of readings) {
    if (reading.metric === "weight" && reading.side === "none" && reading.date <= through) {
      byDay.set(reading.date, reading);
    }
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function shiftDate(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function average(values: Reading[]) {
  return values.length ? values.reduce((sum, row) => sum + row.value, 0) / values.length : null;
}

export function movingAverage(readings: Reading[]) {
  const sorted = [...readings].sort((a, b) => a.date.localeCompare(b.date));
  let start = 0;
  let sum = 0;
  return sorted.map((row, index) => {
    sum += row.value;
    const cutoff = shiftDate(row.date, -6);
    while (sorted[start].date < cutoff) sum -= sorted[start++].value;
    return { date: row.date, value: row.value, average: sum / (index - start + 1) };
  });
}

export type WeightTrendPoint = {
  date: string;
  value: number | null;
  average: number | null;
  count: number;
};

export function weightTrend(readings: Reading[], through: string, from?: string): WeightTrendPoint[] {
  const sorted = readings.filter((reading) => reading.date <= through).sort((a, b) => a.date.localeCompare(b.date));
  const points: WeightTrendPoint[] = [];
  let start = 0;
  let sum = 0;

  for (const [index, reading] of sorted.entries()) {
    sum += reading.value;
    const nextDay = sorted[index + 1]?.date;
    // Seven days of possible contributions and one empty point to break the line.
    for (let offset = 0; offset <= 7; offset++) {
      const date = shiftDate(reading.date, offset);
      if (date > through || (nextDay && date >= nextDay)) break;
      const cutoff = shiftDate(date, -6);
      while (start <= index && sorted[start].date < cutoff) sum -= sorted[start++].value;
      const count = index - start + 1;
      if (!from || date >= from) points.push({ date, value: offset === 0 ? reading.value : null, average: count > 0 ? sum / count : null, count });
    }
  }
  return points;
}

export function weeklyWeightTrend(readings: Reading[], through: string, from?: string) {
  const inRange = readings.filter((reading) => reading.date <= through && (!from || reading.date >= from))
    .sort((a, b) => a.date.localeCompare(b.date));
  const weeks = new Map<string, Reading[]>();
  for (const reading of inRange) {
    const weekday = new Date(`${reading.date}T00:00:00Z`).getUTCDay();
    const monday = shiftDate(reading.date, -((weekday + 6) % 7));
    const week = weeks.get(monday) ?? [];
    week.push(reading);
    weeks.set(monday, week);
  }

  const points: { date: string; through: string; average: number | null; count: number }[] = [];
  for (const [monday, readings] of weeks) {
    const previous = points.at(-1);
    if (previous && shiftDate(previous.date, 7) < monday) {
      points.push({ date: shiftDate(previous.date, 7), through: shiftDate(previous.date, 13), average: null, count: 0 });
    }
    const sunday = shiftDate(monday, 6);
    points.push({ date: monday, through: sunday < through ? sunday : through, average: average(readings), count: readings.length });
  }
  return { points, latest: inRange.at(-1) };
}

export function summary(readings: Reading[], today: string) {
  const sorted = [...readings].filter((r) => r.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const latest = sorted[0];
  const prior = sorted.find((r) => r.date <= shiftDate(today, -7));
  return {
    latest,
    change: latest && prior && latest.date > prior.date ? latest.value - prior.value : null,
    weekly: average(sorted.filter((r) => r.date >= shiftDate(today, -6))),
  };
}

export function recomp(readings: Reading[], today: string) {
  const compared = metrics.slice(0, 3).map((metric) => {
    const rows = readingsFor(readings, metric);
    const recent = rows.filter((r) => r.date >= shiftDate(today, -27) && r.date <= today);
    const prior = rows.filter((r) => r.date >= shiftDate(today, -55) && r.date < shiftDate(today, -27));
    return recent.length >= 2 && prior.length >= 2 ? average(recent)! - average(prior)! : null;
  });
  const [waist, left, right] = compared;
  if (waist === null || left === null || right === null) return "Insufficient data";
  const arms = (left + right) / 2;
  if (waist <= 0.5 && arms >= -0.5) return "On track";
  if (waist > 0.5 && Math.abs(arms) <= 0.5) return "Drifting";
  return "Mixed direction";
}

export function displayValue(value: number, metric: Metric, units: Units) {
  return units === "metric" ? value : value * (metric.unit === "kg" ? 2.2046226218 : 1 / 2.54);
}

export function displayUnit(metric: Metric, units: Units) {
  return units === "metric" ? metric.unit : metric.unit === "kg" ? "lb" : "in";
}
