import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchGarminPersonal } from "../lib/garmin-personal";
import { parseMyFitnessPalNutrition } from "../lib/myfitnesspal";
import { dedupeWorkoutsAcrossSources, DEFAULT_ENERGY_PRIORITY, pickSourceRow } from "../lib/source-priority";

test("MyFitnessPal summaries have stable IDs, preserve missing nutrients, and read quoted notes", () => {
  const csv = 'Date,Meal,Calories,Protein (g),Fiber (g),Notes\r\n2026-11-30,Lunch,450,32,,"Meal prep, Monday\r\nSecond line"';
  const [meal] = parseMyFitnessPalNutrition(csv);
  assert.equal(meal.day, "2026-11-30");
  assert.equal(meal.items[0].proteinG, 32);
  assert.equal(meal.items[0].fibreG, null);
  assert.equal(meal.notes, "Meal prep, Monday\r\nSecond line");
  assert.equal(meal.idempotencyKey, parseMyFitnessPalNutrition(csv.replace("450", "490"))[0].idempotencyKey);
  assert.throws(() => parseMyFitnessPalNutrition("Date,Weight\n2026-11-30,72"), /Nutrition CSV/);
});

test("Garmin Personal authenticates separately, preserves provider dates and deduplicates overlapping workouts", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url);
    assert.equal(path.hostname, "personal.connectapi.garmin.com");
    const authorization = new Headers(init.headers).get("Authorization");
    if (path.pathname.endsWith("/personal-api-key/token")) {
      assert.equal(authorization, "ApiKey synthetic");
      assert.equal(init.method, "POST");
      return new Response("test.header.signature\n");
    }
    assert.equal(authorization, "Bearer test.header.signature");
    assert.equal(path.searchParams.get("startDate"), "2026-11-26");
    if (path.pathname.endsWith("/activities")) return Response.json([{
      activityId: 123, activityName: "Run", activityType: { typeKey: "running" },
      startTimeLocal: "2026-11-30 19:00:00", startTimeGMT: "2026-11-30 18:00:00", duration: 1800, elapsedDuration: 2000,
    }]);
    if (path.pathname.endsWith("/dailysummaries")) return Response.json({ data: [
      { calendarDate: "2026-11-30", source: "garmin", movement: { steps: { value: 4200 } } },
      { calendarDate: "2026-11-30", source: "fitbit", movement: { steps: { value: 8000 } } },
    ] });
    if (path.pathname.endsWith("/dailySleepSummariesByDate")) return Response.json([{
      calendarDate: "2026-11-30", sleepWindowConfirmed: true, sleepTimeSeconds: 28800,
    }]);
    throw new Error("Unexpected request");
  });
  const data = await fetchGarminPersonal("synthetic", "2026-11-26", "2026-12-01");
  assert.equal(data.energyEntries[0]?.steps, 4200);
  assert.equal(data.energyEntries.length, 1);
  assert.equal(data.sleepEntries[0].minutesAsleep, 480);
  const [workout] = data.workoutEntries;
  assert.equal(workout.startTime, "2026-11-30T18:00:00.000Z");
  assert.equal(workout.source, "garmin_personal");
  const window = { ...workout, durationSeconds: workout.durationSeconds ?? null,
    startTime: new Date(workout.startTime!), endTime: new Date(workout.endTime!) };
  const deduped = dedupeWorkoutsAcrossSources([
    window,
    { ...window, source: "garmin", sessionId: "open-wearables-run" },
    { ...window, source: "apple", sessionId: "apple-health-run" },
    { ...window, source: "google", sessionId: "google-health-run" },
    { ...window, source: "google", sessionId: "separate-run", startTime: new Date("2026-11-30T22:00:00Z"), endTime: new Date("2026-11-30T22:30:00Z") },
  ], { priority: ["garmin_personal"], hidden: [] });
  assert.deepEqual(deduped.map((entry) => entry.sessionId), ["garmin:123", "separate-run"]);
  const rule = { priority: ["garmin_personal", "google"], hidden: [] };
  const streams = [{ source: "garmin_personal", steps: 4200 }, { source: "google", steps: 4300 }, { source: "apple", steps: 4100 }];
  assert.equal(pickSourceRow(streams, rule, DEFAULT_ENERGY_PRIORITY, () => true)?.steps, 4200);
  assert.equal(pickSourceRow(streams.slice(1), rule, DEFAULT_ENERGY_PRIORITY, () => true)?.steps, 4300);
});
