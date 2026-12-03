import assert from "node:assert/strict";
import { test } from "node:test";
import { calorieCalendarStatus, isRunningWorkout, proteinCalendarStatus, stepCalendarStatus } from "../lib/consistency-calendar";

test("calorie status honours the target, a 50 kcal margin, bulk mode and missing intake", () => {
  assert.equal(calorieCalendarStatus(1950, 1950, false), "good");
  assert.equal(calorieCalendarStatus(2000, 1950, false), "near");
  assert.equal(calorieCalendarStatus(2001, 1950, false), "bad");
  assert.equal(calorieCalendarStatus(2100, 1950, true), "good");
  assert.equal(calorieCalendarStatus(1900, 1950, true), "near");
  assert.equal(calorieCalendarStatus(1899, 1950, true), "bad");
  assert.equal(calorieCalendarStatus(null, 1950, false), "none");
});

test("protein uses the recorded date's goal and the running filter excludes walks and other cardio", () => {
  assert.equal(proteinCalendarStatus(90, 100), "near");
  assert.equal(proteinCalendarStatus(90, 110), "bad");
  assert.equal(proteinCalendarStatus(null, 100), "none");
  assert.equal(isRunningWorkout("Evening jog"), true);
  assert.equal(isRunningWorkout("Treadmill walk"), false);
  assert.equal(isRunningWorkout("Indoor cycling"), false);
});

test("the step goal goes green at 97% and keeps missing readings unknown", () => {
  assert.equal(stepCalendarStatus(9699, 10000), "bad");
  assert.equal(stepCalendarStatus(9700, 10000), "good");
  assert.equal(stepCalendarStatus(10000, 10000), "good");
  assert.equal(stepCalendarStatus(7759, 8000), "bad");
  assert.equal(stepCalendarStatus(7760, 8000), "good");
  assert.equal(stepCalendarStatus(9700, 10001), "bad");
  assert.equal(stepCalendarStatus(9701, 10001), "good");
  assert.equal(stepCalendarStatus(0, 0), "good");
  assert.equal(stepCalendarStatus(null, 10000), "none");
});
