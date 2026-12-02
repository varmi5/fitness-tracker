import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { AuthDatabase } from "../lib/auth";
import { nutritionData } from "../lib/nutrition-data";
import * as schema from "../lib/schema";
import { resolveDayStepCutoff } from "../lib/step-window";
import { strainData } from "../lib/strain-data";

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as AuthDatabase;

before(async () => {
  const migrations = (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const m of migrations) {
    await pg.exec(await readFile(`migrations/${m}`, "utf8"));
  }
  await db.insert(schema.user).values({
    id: "SW-1",
    name: "Step Window User",
    email: "sw1@example.test",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
});

after(async () => pg.close());

test("resolveDayStepCutoff handles pre-midnight, post-midnight, missing sleep, daytime naps, and UK DST", () => {
  const preMidnight = resolveDayStepCutoff("2026-12-02", "2026-12-01T23:30:00Z", "Europe/London");
  assert.equal(preMidnight.midnight.toISOString(), "2026-12-02T00:00:00.000Z");
  assert.equal(preMidnight.cutoff.toISOString(), "2026-12-02T00:00:00.000Z");

  const lateNight = resolveDayStepCutoff("2026-12-02", "2026-12-02T01:45:00Z", "Europe/London");
  assert.equal(lateNight.cutoff.toISOString(), "2026-12-02T01:45:00.000Z");

  const missingSleep = resolveDayStepCutoff("2026-12-02", null, "Europe/London");
  assert.equal(missingSleep.cutoff.toISOString(), "2026-12-02T04:00:00.000Z");

  const daytimeNapOnly = resolveDayStepCutoff("2026-12-02", "2026-12-02T14:00:00Z", "Europe/London");
  assert.equal(daytimeNapOnly.cutoff.toISOString(), "2026-12-02T04:00:00.000Z");

  // Clocks fall back in Europe/London on 2026-10-25 (00:00 BST = 23:00Z, 04:00 GMT = 04:00Z).
  const dstMissing = resolveDayStepCutoff("2026-10-25", null, "Europe/London");
  assert.equal(dstMissing.midnight.toISOString(), "2026-10-24T23:00:00.000Z");
  assert.equal(dstMissing.cutoff.toISOString(), "2026-10-25T04:00:00.000Z");
});

test("sleep-to-sleep step window shifts pre-sleep and 4am-fallback steps cleanly across nutritionData and strainData without mutating DB rows", async () => {
  const service = nutritionData(db, "SW-1");
  await service.setPreferences({
    timezone: "Europe/London",
    trackingMode: "fitbit",
    preferredEnergySource: "google",
    stepDayMode: "calendar",
  });

  await db.insert(schema.dailyEnergy).values([
    { userId: "SW-1", day: "2026-12-01", source: "google", totalKcal: 2600, steps: 8000, complete: true },
    { userId: "SW-1", day: "2026-12-02", source: "google", totalKcal: 2400, steps: 5000, complete: true },
    { userId: "SW-1", day: "2026-12-03", source: "google", totalKcal: 2500, steps: 7000, complete: true },
    { userId: "SW-1", day: "2026-12-04", source: "google", totalKcal: 2300, steps: 4000, complete: true },
  ]);

  // Day 2 has sleep starting at 01:45; Day 4 has NO sleep row (uses 04:00 fallback).
  await db.insert(schema.dailySleep).values({
    userId: "SW-1",
    day: "2026-12-02",
    source: "google",
    sleepStart: new Date("2026-12-02T01:45:00Z"),
    sleepEnd: new Date("2026-12-02T09:15:00Z"),
    minutesAsleep: 430,
  });

  await db.insert(schema.stepInterval).values([
    // Pre-sleep on Day 2 (shifts to Day 1)
    {
      userId: "SW-1",
      source: "google",
      startTime: new Date("2026-12-02T00:15:00Z"),
      endTime: new Date("2026-12-02T01:30:00Z"),
      steps: 1200,
      day: "2026-12-02",
    },
    // Different source interval on Day 2 must NOT shift google steps
    {
      userId: "SW-1",
      source: "apple",
      startTime: new Date("2026-12-02T00:20:00Z"),
      endTime: new Date("2026-12-02T01:00:00Z"),
      steps: 999,
      day: "2026-12-02",
    },
    // After sleepStart on Day 2 (stays on Day 2)
    {
      userId: "SW-1",
      source: "google",
      startTime: new Date("2026-12-02T09:00:00Z"),
      endTime: new Date("2026-12-02T10:00:00Z"),
      steps: 3800,
      day: "2026-12-02",
    },
    // Missing sleep on Day 4: 600 steps before 04:00 + half of 200-step straddling 03:50-04:10 interval = 700 steps shift to Day 3
    {
      userId: "SW-1",
      source: "google",
      startTime: new Date("2026-12-04T00:30:00Z"),
      endTime: new Date("2026-12-04T02:00:00Z"),
      steps: 600,
      day: "2026-12-04",
    },
    {
      userId: "SW-1",
      source: "google",
      startTime: new Date("2026-12-04T03:50:00Z"),
      endTime: new Date("2026-12-04T04:10:00Z"),
      steps: 200,
      day: "2026-12-04",
    },
  ]);

  // Calendar mode baseline
  const calHist = await service.history("2026-12-01", "2026-12-04");
  assert.deepEqual(
    calHist.days.map((d) => d.energy?.steps),
    [8000, 5000, 7000, 4000],
  );

  // Switch to sleep-to-sleep mode
  const updatedPrefs = await service.setPreferences({ stepDayMode: "sleep" });
  assert.equal(updatedPrefs.stepDayMode, "sleep");

  const sleepHist = await service.history("2026-12-01", "2026-12-04");
  assert.deepEqual(
    sleepHist.days.map((d) => d.energy?.steps),
    [9200, 3800, 7700, 3300],
  );

  const d1 = await service.daily("2026-12-01");
  const d2 = await service.daily("2026-12-02");
  assert.equal(d1.energy?.steps, 9200);
  assert.equal(d2.energy?.steps, 3800);

  const snap = await service.homeSnapshot("2026-12-04");
  assert.equal(snap.settings.stepDayMode, "sleep");
  assert.equal(snap.history30.days.find((d) => d.day === "2026-12-01")?.energy?.steps, 9200);
  assert.equal(snap.history30.days.find((d) => d.day === "2026-12-04")?.energy?.steps, 3300);

  const strainDay1 = await strainData(db, "SW-1").computeDay("2026-12-01");
  assert.equal(strainDay1.totalSteps, 9200);

  // Toggle back to calendar: zero-copy restoration
  await service.setPreferences({ stepDayMode: "calendar" });
  const restored = await service.history("2026-12-01", "2026-12-04");
  assert.deepEqual(
    restored.days.map((d) => d.energy?.steps),
    [8000, 5000, 7000, 4000],
  );
  const strainCal1 = await strainData(db, "SW-1").computeDay("2026-12-01");
  assert.equal(strainCal1.totalSteps, 8000);
});
