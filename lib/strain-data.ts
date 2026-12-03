import { and, asc, desc, eq, gt, gte, inArray, lt, lte } from "drizzle-orm";
import type { z } from "zod";
import type { AuthDatabase } from "./auth";
import { dedupeHevyWorkouts, findMatchingGoogleWorkout } from "./hevy";
import { metricPreference } from "./data-source-settings";
import { MUSCLE_GROUPS, type MuscleGroup } from "./muscle-map";
import { addDays, dayRange, resolveLocalDayStart } from "./nutrition-model";
import {
  DEFAULT_RECOVERY_PRIORITY,
  DEFAULT_WORKOUT_PRIORITY,
  dedupeWorkoutsAcrossSources,
  isSourceVisible,
  pickSourceRow,
  formatSourceLabel,
  pickStepSource,
  selectHrSamplesForWindow,
} from "./source-priority";
import { adjustDaySteps, loadPostMidnightStepShifts, resolveDayStepCutoff } from "./step-window";
import {
  dailyEnergy,
  dailySleep,
  dailyStrain,
  dailyWorkout,
  heartRateSample,
  hevySet,
  hevyWorkout,
  nutritionPreference,
  stepInterval,
  trainingPreference,
} from "./schema";
import {
  buildExerciseStrengthReferences,
  computeCompositeStrain,
  computeEdwardsTrimp,
  computeMuscularWorkload,
  computeWalkingContribution,
  DEFAULT_STRAIN_SETTINGS,
  STRAIN_ALGORITHM_VERSION,
  STRENGTH_CARDIO_FACTOR,
  trainingPreferenceInput,
  type StrainSettings,
  type TrimpZoneBreakdown,
  type WalkingSensitivity,
} from "./strain-engine";

export interface StrainActivityBreakdown {
  id: string;
  kind: "strength" | "cardio" | "walking";
  title: string;
  source: string;
  startTime: string | null;
  endTime: string | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  caloriesKcal: number | null;
  avgHrBpm: number | null;
  cRaw: number;
  mRaw: number;
  overallPointsContribution: number;
  status: "complete" | "partial" | "incomplete" | "disabled";
  notes: string[];
  trimpZones?: TrimpZoneBreakdown[];
  hrSeries?: { recordedAt: string; bpm: number }[];
  sets?: {
    exerciseTitle: string;
    setIndex: number;
    setType: string;
    weightKg: number | null;
    reps: number | null;
    rpe: number | null;
    notes: string;
  }[];
  walkingDetail?: {
    totalSteps: number | null;
    excludedWorkoutSteps: number | null;
    eligibleSteps: number | null;
    threshold: number;
    excessSteps: number;
    walkingPoints: number;
    sensitivity: WalkingSensitivity;
    maxPoints: number;
  };
}

export interface DailyStrainView {
  day: string;
  algorithmVersion: string;
  overallStrain: number | null;
  cardioStrain: number | null;
  muscularStrain: number | null;
  cRaw: number;
  mRaw: number;
  walkingPoints: number;
  totalSteps: number | null;
  excludedWorkoutSteps: number | null;
  eligibleSteps: number | null;
  excessSteps: number | null;
  confidence: "complete" | "partial" | "incomplete" | "rest";
  muscleLoads: Record<MuscleGroup, number>;
  activities: StrainActivityBreakdown[];
  settingsSnapshot: StrainSettings;
  computedAt: string;
}

export function overlapStepsForWindows(
  intervals: { startTime: Date; endTime: Date; steps: number }[],
  windows: { startTime: Date; endTime: Date }[],
): number | null {
  if (windows.length === 0) return 0;
  if (intervals.length === 0) return null;

  const sorted = windows.map((window) => ({ start: window.startTime.getTime(), end: window.endTime.getTime() }))
    .filter((window) => Number.isFinite(window.start) && Number.isFinite(window.end) && window.end > window.start)
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const window of sorted) {
    const previous = merged.at(-1);
    if (previous && window.start <= previous.end) previous.end = Math.max(previous.end, window.end);
    else merged.push({ ...window });
  }
  let excluded = 0;
  let observed = false;
  for (const interval of intervals) {
    const start = interval.startTime.getTime();
    const end = interval.endTime.getTime();
    const duration = end - start;
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(interval.steps) || interval.steps < 0) continue;
    const overlap = merged.reduce((sum, window) => sum + Math.max(0, Math.min(end, window.end) - Math.max(start, window.start)), 0);
    if (overlap > 0) observed = true;
    // Uniform-within-interval allocation is an estimate. Union first so two
    // disjoint sessions both count, while overlapping sessions count once.
    excluded += interval.steps * Math.min(1, overlap / duration);
  }
  return observed ? Math.round(excluded) : null;
}

const STRENGTH_KEYWORDS =
  /\b(strength|weightlifting|weight[_\s-]?training|weights|resistance|calisthenics|powerlifting|bodybuilding|crossfit|gym|hevy|barbell|dumbbell|kettlebell|push\b|pull\b|legs?\b|upper\b|lower\b|full[\s-]?body|chest\b|back\b|shoulders?\b|arms?\b|hypertrophy)\b/i;

export function isStrengthGoogleWorkout(title: string, exerciseType: string): boolean {
  return STRENGTH_KEYWORDS.test(exerciseType) || STRENGTH_KEYWORDS.test(title);
}

export function estimateMuscularFromGoogleStrength(
  title: string,
  durationSeconds: number | null,
): { mRaw: number; muscleLoads: Record<MuscleGroup, number>; estimatedSets: number } {
  // Duration/title alone cannot establish working sets, load, effort, or
  // affected muscles. Keep the session and its observed cardio data separately.
  void title;
  void durationSeconds;
  return {
    mRaw: 0,
    muscleLoads: Object.fromEntries(MUSCLE_GROUPS.map((m) => [m, 0])) as Record<MuscleGroup, number>,
    estimatedSets: 0,
  };
}

export function strainData(db: AuthDatabase, userId: string) {
  if (!userId) throw new Error("A session user ID is required.");

  async function getSettings(): Promise<StrainSettings> {
    const [row] = await db
      .select()
      .from(trainingPreference)
      .where(eq(trainingPreference.userId, userId));
    if (!row) return { ...DEFAULT_STRAIN_SETTINGS };
    return {
      maxHrBpm: row.maxHrBpm,
      age: row.age,
      maxHrIsEstimated: row.maxHrIsEstimated,
      walkingEnabled: row.walkingEnabled,
      walkingStepThreshold: row.walkingStepThreshold,
      walkingSensitivity: (row.walkingSensitivity as WalkingSensitivity) || "normal",
      walkingMaxPoints: row.walkingMaxPoints,
    };
  }

  async function updateSettings(raw: z.input<typeof trainingPreferenceInput>): Promise<StrainSettings> {
    const input = trainingPreferenceInput.parse(raw);
    const current = await getSettings();

    let nextMaxHr = input.maxHrBpm ?? current.maxHrBpm;
    let nextAge = input.age !== undefined ? input.age : current.age;
    let nextEstimated = input.maxHrIsEstimated ?? current.maxHrIsEstimated;

    if (input.age !== undefined && input.age != null && input.maxHrBpm === undefined) {
      nextMaxHr = Math.max(120, Math.min(230, 220 - input.age));
      nextEstimated = true;
    } else if (input.maxHrBpm !== undefined && input.maxHrIsEstimated === undefined) {
      nextEstimated = false;
    }

    const next: StrainSettings = {
      maxHrBpm: nextMaxHr,
      age: nextAge,
      maxHrIsEstimated: nextEstimated,
      walkingEnabled: input.walkingEnabled ?? current.walkingEnabled,
      walkingStepThreshold: input.walkingStepThreshold ?? current.walkingStepThreshold,
      walkingSensitivity: input.walkingSensitivity ?? current.walkingSensitivity,
      walkingMaxPoints: input.walkingMaxPoints ?? current.walkingMaxPoints,
    };

    await db
      .insert(trainingPreference)
      .values({
        userId,
        ...next,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: trainingPreference.userId,
        set: { ...next, updatedAt: new Date() },
      });

    return next;
  }

  async function computeDay(day: string, settingsOverride?: StrainSettings): Promise<DailyStrainView> {
    const settings = settingsOverride ?? (await getSettings());

    const [rawHevyRows, rawWorkoutRows, hrRows, energyRows, navPrefRows] = await Promise.all([
      db
        .select()
        .from(hevyWorkout)
        .where(and(eq(hevyWorkout.userId, userId), eq(hevyWorkout.day, day)))
        .orderBy(asc(hevyWorkout.startTime)),
      db
        .select()
        .from(dailyWorkout)
        .where(and(eq(dailyWorkout.userId, userId), eq(dailyWorkout.day, day)))
        .orderBy(asc(dailyWorkout.startTime)),
      db
        .select()
        .from(heartRateSample)
        .where(and(eq(heartRateSample.userId, userId), eq(heartRateSample.day, day)))
        .orderBy(asc(heartRateSample.recordedAt)),
      db
        .select()
        .from(dailyEnergy)
        .where(and(eq(dailyEnergy.userId, userId), eq(dailyEnergy.day, day))),
      db
        .select({
          primaryWorkoutSource: nutritionPreference.primaryWorkoutSource,
          primaryRecoverySource: nutritionPreference.primaryRecoverySource,
          sourceSettings: nutritionPreference.sourceSettings,
          stepDayMode: nutritionPreference.stepDayMode,
          timezone: nutritionPreference.timezone,
        })
        .from(nutritionPreference)
        .where(eq(nutritionPreference.userId, userId))
        .limit(1),
    ]);
    const sourceSettings = navPrefRows[0]?.sourceSettings ?? {};
    const workoutPreference = metricPreference(sourceSettings, "workouts", navPrefRows[0]?.primaryWorkoutSource);
    const hevyRows = isSourceVisible(workoutPreference, "hevy") ? dedupeHevyWorkouts(rawHevyRows) : [];
    const hrPreference = sourceSettings.heartRate;
    const googleWorkoutRows = dedupeWorkoutsAcrossSources(rawWorkoutRows, workoutPreference);

    const hevyIds = hevyRows.map((h) => h.hevyId);
    const setRows = hevyIds.length
      ? await db
          .select()
          .from(hevySet)
          .where(and(eq(hevySet.userId, userId), inArray(hevySet.hevyId, hevyIds)))
          .orderBy(asc(hevySet.exerciseIndex), asc(hevySet.setIndex))
      : [];

    // Personal references are same-exercise, prior-session, high-effort sets.
    // They are used only when today's RPE is missing, never as global kg scaling.
    const referenceRows = hevyRows.length ? await db.select({
      exerciseTitle: hevySet.exerciseTitle, weightKg: hevySet.weightKg, reps: hevySet.reps,
      rpe: hevySet.rpe, setType: hevySet.setType,
    }).from(hevySet).innerJoin(hevyWorkout,
      and(eq(hevySet.hevyId, hevyWorkout.hevyId), eq(hevyWorkout.userId, userId)))
      .where(and(eq(hevySet.userId, userId), gte(hevyWorkout.day, addDays(day, -90)), lte(hevyWorkout.day, addDays(day, -1)))) : [];
    const references = buildExerciseStrengthReferences(referenceRows);

    const setsByHevy = new Map<string, (typeof setRows)[number][]>();
    for (const s of setRows) {
      const list = setsByHevy.get(s.hevyId) ?? [];
      list.push(s);
      setsByHevy.set(s.hevyId, list);
    }

    const matchedWorkoutIds = new Set<string>();

    const activities: StrainActivityBreakdown[] = [];
    const workoutWindows: { startTime: Date; endTime: Date }[] = [];
    const totalMuscleLoads = Object.fromEntries(MUSCLE_GROUPS.map((m) => [m, 0])) as Record<MuscleGroup, number>;
    let totalCRaw = 0;
    let totalMRaw = 0;
    let hasIncompleteWorkout = false;

    for (const hw of hevyRows) {
      const sets = setsByHevy.get(hw.hevyId) ?? [];
      const matchedG = findMatchingGoogleWorkout(
        hw.startTime.toISOString(),
        hw.endTime.toISOString(),
        googleWorkoutRows.filter((row) => !matchedWorkoutIds.has(`${row.source}:${row.sessionId}`)),
      );
      if (matchedG) matchedWorkoutIds.add(`${matchedG.source}:${matchedG.sessionId}`);
      const primary = pickSourceRow(
        [{ ...hw, source: "hevy" }, ...(matchedG ? [matchedG] : [])], workoutPreference, ["hevy", ...DEFAULT_WORKOUT_PRIORITY], () => true,
      );
      const start = primary?.startTime ?? hw.startTime;
      const end = primary?.endTime ?? hw.endTime;
      const startMs = start.getTime();
      const endMs = end.getTime();
      workoutWindows.push({ startTime: start, endTime: end });

      const matchedHrRows = selectHrSamplesForWindow(
        hrRows,
        startMs,
        endMs,
        hrPreference ?? matchedG?.source ?? navPrefRows[0]?.primaryWorkoutSource,
      );
      const windowHr = matchedHrRows.map((s) => ({
        recordedAt: s.recordedAt.toISOString(),
        bpm: s.bpm,
      }));

      const trimp = computeEdwardsTrimp(windowHr, settings.maxHrBpm, {
        fallbackActiveZoneMinutes: matchedG && isSourceVisible(hrPreference, matchedG.source) ? matchedG.activeZoneMinutes : null,
        maxHrIsEstimated: settings.maxHrIsEstimated,
      });
      const muscular = computeMuscularWorkload(sets.map((set) => ({ ...set, reference1RmKg: references.get(set.exerciseTitle.trim().toLowerCase()) })));
      // Resistance HR is not equivalent to continuous aerobic work. The 0.30
      // conversion is an app-specific heuristic, not a validated aerobic equivalent.
      const effectiveCRaw = Math.round(trimp.cRaw * STRENGTH_CARDIO_FACTOR * 100) / 100;

      totalCRaw += effectiveCRaw;
      totalMRaw += muscular.mRaw;
      for (const g of MUSCLE_GROUPS) totalMuscleLoads[g] += muscular.muscleLoads[g];

      const notes: string[] = [trimp.note];
      if (trimp.cRaw > 0) {
        notes.push(
          `Strength HR weighted at ${Math.round(STRENGTH_CARDIO_FACTOR * 100)}% aerobic equivalent (${trimp.cRaw} raw HR TRIMP → ${effectiveCRaw} Cardio TRIMP) (app-specific heuristic; not validated aerobic equivalence).`,
        );
      }
      notes.push(muscular.modelNote);
      if (muscular.unmappedSetCount > 0) notes.push(`${muscular.unmappedSetCount} set(s) have unmapped muscle groups; no anatomical load attributed.`);
      if (muscular.assumedRpeSetCount > 0) {
        notes.push(`${muscular.assumedRpeSetCount} set(s) lack RPE; ${muscular.relativeIntensitySetCount} set(s) have a personal same-exercise intensity reference. Other missing efforts use a provisional default, so workload is uncertain.`);
      }
      if (trimp.status === "unavailable") hasIncompleteWorkout = true;

      const avgHr =
        windowHr.length > 0
          ? Math.round((windowHr.reduce((a, b) => a + b.bpm, 0) / windowHr.length) * 10) / 10
          : matchedG && isSourceVisible(hrPreference, matchedG.source) ? matchedG.avgHrBpm : hrPreference ? null : hw.avgHrBpm;

      activities.push({
        id: `hevy:${hw.hevyId}`,
        kind: "strength",
        title: primary?.title ?? hw.title,
        source: matchedG ? `Hevy + ${formatSourceLabel(matchedG.source)}` : "Hevy",
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        durationSeconds: primary?.durationSeconds ?? hw.durationSeconds,
        distanceMeters: matchedG?.distanceMeters ?? null,
        caloriesKcal: matchedG?.caloriesKcal ?? null,
        avgHrBpm: avgHr,
        cRaw: effectiveCRaw,
        mRaw: muscular.mRaw,
        overallPointsContribution: 0,
        status: trimp.status === "unavailable" ? "partial" : "complete",
        notes,
        trimpZones: trimp.zones,
        hrSeries: windowHr,
        sets: sets.map((s) => ({
          exerciseTitle: s.exerciseTitle,
          setIndex: s.setIndex,
          setType: s.setType,
          weightKg: s.weightKg,
          reps: s.reps,
          rpe: s.rpe,
          notes: s.notes,
        })),
      });
    }

    for (const gw of googleWorkoutRows) {
      if (matchedWorkoutIds.has(`${gw.source}:${gw.sessionId}`)) continue;
      if (gw.startTime && gw.endTime) {
        workoutWindows.push({ startTime: gw.startTime, endTime: gw.endTime });
      }
      const startMs = gw.startTime?.getTime() ?? 0;
      const endMs = gw.endTime?.getTime() ?? startMs + (gw.durationSeconds ?? 0) * 1000;
      const matchedHrRows =
        gw.startTime != null ? selectHrSamplesForWindow(hrRows, startMs, endMs, hrPreference ?? gw.source) : [];
      const windowHr = matchedHrRows.map((s) => ({
        recordedAt: s.recordedAt.toISOString(),
        bpm: s.bpm,
      }));

      const isStrength = isStrengthGoogleWorkout(gw.title, gw.exerciseType);
      const trimp = computeEdwardsTrimp(windowHr, settings.maxHrBpm, {
        fallbackActiveZoneMinutes: isSourceVisible(hrPreference, gw.source) ? gw.activeZoneMinutes : null,
        maxHrIsEstimated: settings.maxHrIsEstimated,
      });
      const effectiveCRaw = isStrength
        ? Math.round(trimp.cRaw * STRENGTH_CARDIO_FACTOR * 100) / 100
        : trimp.cRaw;
      totalCRaw += effectiveCRaw;
      if (trimp.status === "unavailable") hasIncompleteWorkout = true;

      const avgHr =
        windowHr.length > 0
          ? Math.round((windowHr.reduce((a, b) => a + b.bpm, 0) / windowHr.length) * 10) / 10
          : isSourceVisible(hrPreference, gw.source) ? gw.avgHrBpm : null;

      const durSec =
        gw.durationSeconds ?? (endMs > startMs ? Math.round((endMs - startMs) / 1000) : null);
      const strengthEst = isStrength ? estimateMuscularFromGoogleStrength(gw.title, durSec) : null;
      if (strengthEst) {
        totalMRaw += strengthEst.mRaw;
        for (const g of MUSCLE_GROUPS) totalMuscleLoads[g] += strengthEst.muscleLoads[g];
      }

      const sourceLabel = formatSourceLabel(gw.source);
      const gwNotes = [trimp.note];
      if (isStrength && trimp.cRaw > 0) {
        gwNotes.push(
          `Strength HR weighted at ${Math.round(STRENGTH_CARDIO_FACTOR * 100)}% aerobic equivalent (${trimp.cRaw} raw HR TRIMP → ${effectiveCRaw} Cardio TRIMP).`,
        );
      }
      if (strengthEst) {
        gwNotes.push(
          `Muscular load unavailable: ${sourceLabel} session duration does not establish sets, resistance or effort. Sync Hevy set details for an estimated set-based load.`,
        );
      }

      activities.push({
        id: `${gw.source}:${gw.sessionId}`,
        kind: isStrength ? "strength" : "cardio",
        title: gw.title,
        source: isStrength ? `${sourceLabel} (Strength)` : sourceLabel,
        startTime: gw.startTime?.toISOString() ?? null,
        endTime: gw.endTime?.toISOString() ?? null,
        durationSeconds: durSec,
        distanceMeters: gw.distanceMeters,
        caloriesKcal: gw.caloriesKcal,
        avgHrBpm: avgHr,
        cRaw: effectiveCRaw,
        mRaw: strengthEst ? strengthEst.mRaw : 0,
        overallPointsContribution: 0,
        status:
          trimp.status === "unavailable"
            ? strengthEst
              ? "partial"
              : "incomplete"
            : trimp.status === "estimated_azm" || strengthEst
              ? "partial"
              : "complete",
        notes: gwNotes,
        trimpZones: trimp.zones,
        hrSeries: windowHr,
      });
    }

    const selectedEnergy = pickStepSource(energyRows, sourceSettings.steps);
    let totalSteps = selectedEnergy?.steps ?? null;
    const nextDay = addDays(day, 1);
    const tz = navPrefRows[0]?.timezone ?? "Europe/London";
    let walkingStart = resolveLocalDayStart(day, tz);
    let walkingEnd = resolveLocalDayStart(nextDay, tz);
    if (navPrefRows[0]?.stepDayMode === "sleep" && selectedEnergy?.steps != null) {
      const sleepRowsForWindow = await db
        .select({ day: dailySleep.day, source: dailySleep.source, sleepStart: dailySleep.sleepStart })
        .from(dailySleep)
        .where(and(eq(dailySleep.userId, userId), inArray(dailySleep.day, [day, nextDay])));
      const sleepPref = metricPreference(sourceSettings, "sleep", navPrefRows[0]?.primaryRecoverySource);
      const sleepStartByDay = new Map<string, Date | null>();
      for (const d of [day, nextDay]) {
        const picked = pickSourceRow(
          sleepRowsForWindow.filter((r) => r.day === d),
          sleepPref,
          DEFAULT_RECOVERY_PRIORITY,
          () => true,
        );
        sleepStartByDay.set(d, picked?.sleepStart ?? null);
      }
      walkingStart = resolveDayStepCutoff(day, sleepStartByDay.get(day), tz).cutoff;
      walkingEnd = resolveDayStepCutoff(nextDay, sleepStartByDay.get(nextDay), tz).cutoff;
      const shifts = await loadPostMidnightStepShifts(db, userId, [day, nextDay], tz, sleepStartByDay);
      totalSteps = adjustDaySteps(selectedEnergy.steps, day, selectedEnergy.source, shifts);
    }
    const walkingWorkoutWindows = workoutWindows.map(({ startTime, endTime }) => ({
      startTime: startTime < walkingStart ? walkingStart : startTime,
      endTime: endTime > walkingEnd ? walkingEnd : endTime,
    })).filter(({ startTime, endTime }) => endTime > startTime);
    const stepRows = selectedEnergy && walkingWorkoutWindows.length ? await db.select().from(stepInterval).where(and(
      eq(stepInterval.userId, userId), eq(stepInterval.source, selectedEnergy.source),
      inArray(stepInterval.day, [addDays(day, -1), day, nextDay]),
      lt(stepInterval.startTime, walkingEnd), gt(stepInterval.endTime, walkingStart),
    )) : [];
    const verifiedWorkoutSteps = overlapStepsForWindows(stepRows, walkingWorkoutWindows);
    const walking = computeWalkingContribution(
      {
        totalSteps,
        verifiedWorkoutSteps,
        hasWorkoutOnDay: walkingWorkoutWindows.length > 0,
      },
      settings,
    );

    const hasAnyActivity = activities.length > 0;
    const hasAnyData = hasAnyActivity || totalSteps != null || hrRows.length > 0;

    const composite = computeCompositeStrain(totalCRaw, totalMRaw, walking.cWalk);

    // Attribute overall points proportionally to each activity + walking
    const totalRawActivityScore = activities.reduce(
      (sum, a) => sum + a.cRaw / 100 + a.mRaw / 12,
      0,
    );
    const activityPointsPool = composite.attribution.cardioPoints + composite.attribution.muscularPoints;
    for (const act of activities) {
      const share =
        totalRawActivityScore > 0 ? (act.cRaw / 100 + act.mRaw / 12) / totalRawActivityScore : 0;
      act.overallPointsContribution = Math.round(activityPointsPool * share * 10) / 10;
    }

    activities.push({
      id: `walking:${day}`,
      kind: "walking",
      title: "Daily Walking",
      source: selectedEnergy ? formatSourceLabel(selectedEnergy.source) : "Steps",
      startTime: null,
      endTime: null,
      durationSeconds: null,
      distanceMeters: selectedEnergy?.distanceMeters ?? null,
      caloriesKcal: null,
      avgHrBpm: null,
      cRaw: 0,
      mRaw: 0,
      overallPointsContribution: composite.attribution.walkingPoints,
      status: walking.status === "measured" ? "complete" : walking.status === "disabled" ? "disabled" : "incomplete",
      notes: [walking.note],
      walkingDetail: {
        totalSteps: walking.totalSteps,
        excludedWorkoutSteps: walking.excludedWorkoutSteps,
        eligibleSteps: walking.eligibleSteps,
        threshold: walking.threshold,
        excessSteps: walking.excessSteps,
        walkingPoints: composite.attribution.walkingPoints,
        sensitivity: settings.walkingSensitivity,
        maxPoints: settings.walkingMaxPoints,
      },
    });

    let confidence: DailyStrainView["confidence"] = "rest";
    if (!hasAnyData) {
      confidence = "incomplete";
    } else if (!hasAnyActivity && totalSteps != null) {
      confidence = walking.walkingPoints > 0 ? "complete" : "rest";
    } else if (hasIncompleteWorkout || walking.status === "incomplete") {
      confidence = "partial";
    } else {
      confidence = "complete";
    }

    for (const g of MUSCLE_GROUPS) {
      totalMuscleLoads[g] = Math.round(totalMuscleLoads[g] * 100) / 100;
    }

    const view: DailyStrainView = {
      day,
      algorithmVersion: STRAIN_ALGORITHM_VERSION,
      overallStrain: hasAnyData ? composite.overallStrain : null,
      cardioStrain: hasAnyData ? composite.cardioStrain : null,
      muscularStrain: hasAnyData ? composite.muscularStrain : null,
      cRaw: Math.round(totalCRaw * 100) / 100,
      mRaw: Math.round(totalMRaw * 100) / 100,
      walkingPoints: composite.attribution.walkingPoints,
      totalSteps: walking.totalSteps,
      excludedWorkoutSteps: walking.excludedWorkoutSteps,
      eligibleSteps: walking.eligibleSteps,
      excessSteps: walking.excessSteps,
      confidence,
      muscleLoads: totalMuscleLoads,
      activities,
      settingsSnapshot: settings,
      computedAt: new Date().toISOString(),
    };

    await db
      .insert(dailyStrain)
      .values({
        userId,
        day,
        algorithmVersion: view.algorithmVersion,
        overallStrain: view.overallStrain,
        cardioStrain: view.cardioStrain,
        muscularStrain: view.muscularStrain,
        cRaw: view.cRaw,
        mRaw: view.mRaw,
        walkingPoints: view.walkingPoints,
        totalSteps: view.totalSteps,
        excludedWorkoutSteps: view.excludedWorkoutSteps,
        eligibleSteps: view.eligibleSteps,
        excessSteps: view.excessSteps,
        confidence: view.confidence,
        muscleLoadsJson: view.muscleLoads,
        activitiesJson: view.activities,
        settingsSnapshotJson: view.settingsSnapshot,
        computedAt: new Date(view.computedAt),
      })
      .onConflictDoUpdate({
        target: [dailyStrain.userId, dailyStrain.day],
        set: {
          algorithmVersion: view.algorithmVersion,
          overallStrain: view.overallStrain,
          cardioStrain: view.cardioStrain,
          muscularStrain: view.muscularStrain,
          cRaw: view.cRaw,
          mRaw: view.mRaw,
          walkingPoints: view.walkingPoints,
          totalSteps: view.totalSteps,
          excludedWorkoutSteps: view.excludedWorkoutSteps,
          eligibleSteps: view.eligibleSteps,
          excessSteps: view.excessSteps,
          confidence: view.confidence,
          muscleLoadsJson: view.muscleLoads,
          activitiesJson: view.activities,
          settingsSnapshotJson: view.settingsSnapshot,
          computedAt: new Date(view.computedAt),
        },
      });

    return view;
  }

  async function recomputeRange(from: string, to: string) {
    const settings = await getSettings();
    const days = dayRange(from, to);
    const results: DailyStrainView[] = [];
    for (const d of days) {
      results.push(await computeDay(d, settings));
    }
    return results;
  }

  async function history(from: string, to: string): Promise<DailyStrainView[]> {
    const [rows, hevyDays, googleDays] = await Promise.all([
      db
        .select()
        .from(dailyStrain)
        .where(and(eq(dailyStrain.userId, userId), gte(dailyStrain.day, from), lte(dailyStrain.day, to)))
        .orderBy(asc(dailyStrain.day)),
      db
        .select({ day: hevyWorkout.day, syncedAt: hevyWorkout.syncedAt })
        .from(hevyWorkout)
        .where(and(eq(hevyWorkout.userId, userId), gte(hevyWorkout.day, from), lte(hevyWorkout.day, to))),
      db
        .select({
          day: dailyWorkout.day,
          syncedAt: dailyWorkout.syncedAt,
          title: dailyWorkout.title,
          exerciseType: dailyWorkout.exerciseType,
        })
        .from(dailyWorkout)
        .where(and(eq(dailyWorkout.userId, userId), gte(dailyWorkout.day, from), lte(dailyWorkout.day, to))),
    ]);

    const byDay = new Map(rows.map((r) => [r.day, r]));
    const latestSourceSyncByDay = new Map<string, number>();
    const hasStrengthByDay = new Set<string>();

    for (const h of hevyDays) {
      hasStrengthByDay.add(h.day);
      const t = h.syncedAt.getTime();
      if (t > (latestSourceSyncByDay.get(h.day) ?? 0)) latestSourceSyncByDay.set(h.day, t);
    }
    for (const g of googleDays) {
      const t = g.syncedAt.getTime();
      if (t > (latestSourceSyncByDay.get(g.day) ?? 0)) latestSourceSyncByDay.set(g.day, t);
    }

    const settings = await getSettings();
    const out: DailyStrainView[] = [];
    for (const d of dayRange(from, to)) {
      const existing = byDay.get(d);
      const latestSync = latestSourceSyncByDay.get(d) ?? 0;
      const isStale =
        !existing ||
        existing.algorithmVersion !== STRAIN_ALGORITHM_VERSION ||
        latestSync > existing.computedAt.getTime() ||
        (hasStrengthByDay.has(d) && existing.mRaw === 0);

      if (!isStale && existing) {
        out.push({
          day: existing.day,
          algorithmVersion: existing.algorithmVersion,
          overallStrain: existing.overallStrain,
          cardioStrain: existing.cardioStrain,
          muscularStrain: existing.muscularStrain,
          cRaw: existing.cRaw,
          mRaw: existing.mRaw,
          walkingPoints: existing.walkingPoints,
          totalSteps: existing.totalSteps,
          excludedWorkoutSteps: existing.excludedWorkoutSteps,
          eligibleSteps: existing.eligibleSteps,
          excessSteps: existing.excessSteps,
          confidence: existing.confidence as DailyStrainView["confidence"],
          muscleLoads: existing.muscleLoadsJson as Record<MuscleGroup, number>,
          activities: existing.activitiesJson as StrainActivityBreakdown[],
          settingsSnapshot: existing.settingsSnapshotJson as StrainSettings,
          computedAt: existing.computedAt.toISOString(),
        });
      } else {
        out.push(await computeDay(d, settings));
      }
    }
    return out;
  }

  return {
    getSettings,
    updateSettings,
    computeDay,
    recomputeRange,
    history,
  };
}
