import { z } from "zod";
import { NutritionError } from "./nutrition-data";
import { energyInput, recoveryInput, sleepInput, workoutInput } from "./nutrition-model";

const base = "https://personal.connectapi.garmin.com";
const rows = z.array(z.record(z.string(), z.unknown()));
const envelope = z.object({ data: rows });

function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function iso(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const timestamp = typeof value === "string" && !/(?:Z|[+-]\d\d:\d\d)$/i.test(value)
    ? new Date(value.replace(" ", "T") + "Z")
    : new Date(value);
  return Number.isFinite(timestamp.getTime()) ? timestamp.toISOString() : null;
}

function whole(value: unknown, divisor = 1) {
  const n = number(value);
  return n == null ? null : Math.round(n / divisor);
}

function unpack(schema: typeof rows | typeof envelope, payload: unknown) {
  const result = schema.safeParse(payload);
  if (!result.success) throw new NutritionError("Garmin returned an unexpected data format.", 502);
  return Array.isArray(result.data) ? result.data : result.data.data;
}

async function garminRequest(path: string, authorization: string, method = "GET") {
  const response = await fetch(base + path, {
    method, headers: { Authorization: authorization }, redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);
  if (response?.status === 401 || response?.status === 403 || (method === "POST" && response?.status === 400)) {
    throw new NutritionError("Garmin rejected the Personal API key or access token. Check that the key is active.", 502);
  }
  if (!response?.ok) throw new NutritionError("Garmin is unavailable right now. Try syncing again later.", 502);
  return response;
}

async function garminJson(path: string, authorization: string): Promise<unknown> {
  return (await garminRequest(path, authorization)).json().catch(() => null);
}

const dailyShape = z.object({
  calendarDate: z.iso.date(),
  source: z.string(),
  movement: z.object({
    steps: z.object({ value: z.number().nullable().optional(), distanceInMeters: z.number().nullable().optional() }).nullish(),
    floorsAscended: z.object({ value: z.number().nullable().optional() }).nullish(),
  }).nullish(),
  calories: z.object({ burnedTotal: z.number().nullish(), burnedActive: z.number().nullish() }).nullish(),
  heartRate: z.object({ restingValue: z.number().nullish() }).nullish(),
});

export async function fetchGarminPersonal(key: string, from: string, to: string) {
  const response = await garminRequest("/personalapitoken-service/personal-api/personal-api-key/token", `ApiKey ${key}`, "POST");
  const token = (await response.text().catch(() => "")).trim();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new NutritionError("Garmin did not return an access token.", 502);
  const auth = `Bearer ${token}`;
  const range = new URLSearchParams({ startDate: from, endDate: to });
  async function workouts() {
    const entries: z.output<typeof workoutInput>[] = [];
    const size = 99;
    for (let start = 0; start < 990; start += size) {
      const page = unpack(rows, await garminJson(`/activitylist-service/activities/search/activities?${range}&start=${start}&limit=${size}`, auth));
      for (const item of page) {
        const day = typeof item.startTimeLocal === "string" ? item.startTimeLocal.slice(0, 10) : "";
        if (day < from || day > to || !Number.isSafeInteger(item.activityId)) continue;
        const exerciseType = z.object({ typeKey: z.string() }).safeParse(item.activityType).data?.typeKey;
        const startTime = iso(item.startTimeGMT);
        if (!startTime) continue;
        const duration = whole(item.duration);
        const elapsed = whole(item.elapsedDuration) ?? duration;
        const entry = workoutInput.safeParse({
          source: "garmin_personal", day, sessionId: `garmin:${item.activityId}`,
          title: (typeof item.activityName === "string" && item.activityName.trim().slice(0, 200)) || exerciseType || "Garmin workout",
          exerciseType, startTime, endTime: elapsed == null ? null : iso(Date.parse(startTime) + elapsed * 1000),
          durationSeconds: duration, distanceMeters: number(item.distance), caloriesKcal: number(item.calories),
          avgHrBpm: number(item.averageHR) || null,
        });
        if (entry.success) entries.push(entry.data);
      }
      if (page.length < size) return entries;
    }
    throw new NutritionError("This Garmin sync window contains too many activities.", 422);
  }
  const [workoutEntries, days, sleeps] = await Promise.all([
    workouts(),
    garminJson(`/usersummary-service/v2/dailysummaries?${range}`, auth).then((value) => unpack(envelope, value)),
    garminJson(`/sleep-service/sleep/dailySleepSummariesByDate?${range}`, auth).then((value) => unpack(rows, value)),
  ]);
  const energyEntries: z.output<typeof energyInput>[] = [];
  const recoveryEntries: z.output<typeof recoveryInput>[] = [];
  for (const raw of days) {
    const { data: day } = dailyShape.safeParse(raw);
    if (!day || day.source.toLowerCase() !== "garmin" || day.calendarDate < from || day.calendarDate > to) continue;
    const totalKcal = number(day.calories?.burnedTotal);
    const activeKcal = number(day.calories?.burnedActive);
    const steps = whole(day.movement?.steps?.value);
    const distanceMeters = number(day.movement?.steps?.distanceInMeters);
    const floors = whole(day.movement?.floorsAscended?.value);
    if ([totalKcal, activeKcal, steps, distanceMeters, floors].some((value) => value != null)) {
      const energy = energyInput.safeParse({ source: "garmin_personal", day: day.calendarDate, totalKcal,
        activeKcal: activeKcal != null && totalKcal != null && activeKcal > totalKcal ? null : activeKcal,
        steps, distanceMeters, floors, complete: day.calendarDate < to && totalKcal != null });
      if (energy.success) energyEntries.push(energy.data);
    }
    const recovery = recoveryInput.safeParse({ source: "garmin_personal", day: day.calendarDate, restingHrBpm: day.heartRate?.restingValue });
    if (day.heartRate?.restingValue && recovery.success) recoveryEntries.push(recovery.data);
  }
  const sleepEntries = sleeps.flatMap((item) => {
    const minutesAsleep = whole(item.sleepTimeSeconds, 60);
    const day = item.calendarDate;
    if (!minutesAsleep || item.sleepWindowConfirmed !== true || typeof day !== "string" || day < from || day > to) return [];
    const sleep = sleepInput.safeParse({ day, source: "garmin_personal", isMainSleep: true, processed: true,
      classificationMethod: "provider", minutesAsleep, sessionId: `garmin:sleep:${day}`,
      sleepStart: iso(item.sleepStartTimestampGMT), sleepEnd: iso(item.sleepEndTimestampGMT),
      minutesAwake: whole(item.awakeSleepSeconds, 60), deepMinutes: whole(item.deepSleepSeconds, 60),
      lightMinutes: whole(item.lightSleepSeconds, 60), remMinutes: whole(item.remSleepSeconds, 60) });
    return sleep.success ? [sleep.data] : [];
  });
  return { energyEntries, recoveryEntries, sleepEntries, workoutEntries };
}
