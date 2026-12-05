import { and, eq, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { alcoholDrinkName, alcoholNameExclusion } from "./alcohol-diary";
import type { AuthDatabase } from "./auth";
import { addDays, localDay } from "./nutrition-model";
import { alcoholCheckin, meal, mealItem, nutritionPreference } from "./schema";

export const alcoholCheckinInput = z.object({ day: z.iso.date(), drank: z.boolean().nullable() });

export function countStreak(today: string, includes: (day: string) => boolean, todayIsRecorded: boolean) {
  let day = todayIsRecorded ? today : addDays(today, -1);
  let days = 0;
  while (includes(day)) {
    days++;
    day = addDays(day, -1);
  }
  return days;
}

async function streakDay(db: AuthDatabase, userId: string, now: Date) {
  const [prefs] = await db.select({ timezone: nutritionPreference.timezone }).from(nutritionPreference)
    .where(eq(nutritionPreference.userId, userId));
  return localDay(now, prefs?.timezone ?? "Europe/London");
}

export async function loadStreaks(db: AuthDatabase, userId: string, today: string, selectedDay = today) {
  const [diary, alcohol] = await Promise.all([
    db.select({
      day: meal.localDay,
      hasCalories: sql<boolean>`bool_or(${mealItem.calories} IS NOT NULL)`,
      hasAlcohol: sql<boolean>`bool_or(${mealItem.name} ~* ${alcoholDrinkName.source} AND ${mealItem.name} !~* ${alcoholNameExclusion.source})`,
    }).from(meal)
      .innerJoin(mealItem, and(eq(mealItem.mealId, meal.id), eq(mealItem.userId, userId)))
      .where(and(eq(meal.userId, userId), lte(meal.localDay, today)))
      .groupBy(meal.localDay),
    db.select({ day: alcoholCheckin.day, drank: alcoholCheckin.drank }).from(alcoholCheckin)
      .where(and(eq(alcoholCheckin.userId, userId), lte(alcoholCheckin.day, today))),
  ]);
  const logged = new Set(diary.filter((row) => row.hasCalories).map((row) => row.day));
  const diaryAlcohol = new Set(diary.filter((row) => row.hasAlcohol).map((row) => row.day));
  const manualCheckins = new Map(alcohol.map((row) => [row.day, row.drank]));
  const statusByDay = new Map<string, boolean>();
  // Finished days (before today) with logged food and no alcoholic drinks auto-count as alcohol-free.
  for (const day of logged) {
    if (day < today) statusByDay.set(day, false);
  }
  for (const [day, drank] of manualCheckins) statusByDay.set(day, drank);
  for (const day of diaryAlcohol) statusByDay.set(day, true);
  let lastDrink: string | null = null;
  for (const [day, drank] of statusByDay) {
    if (drank && (lastDrink == null || day > lastDrink)) lastDrink = day;
  }
  const selectedDrinkSource = diaryAlcohol.has(selectedDay)
    ? "diary-alcohol" as const
    : manualCheckins.has(selectedDay)
      ? "manual" as const
      : selectedDay < today && logged.has(selectedDay)
        ? "diary-auto" as const
        : null;
  return {
    today,
    selectedDay,
    selectedDrink: statusByDay.get(selectedDay) ?? null,
    selectedDrinkFromDiary: diaryAlcohol.has(selectedDay),
    selectedDrinkSource,
    loggedToday: logged.has(today),
    foodDays: countStreak(today, (day) => logged.has(day), logged.has(today)),
    alcoholFreeDays: countStreak(today, (day) => statusByDay.get(day) === false, statusByDay.has(today)),
    lastDrink,
    daysSinceDrink: lastDrink ? Math.round((Date.parse(today) - Date.parse(lastDrink)) / 86_400_000) : null,
  };
}

export async function streaksForAccount(db: AuthDatabase, userId: string, day?: string, now = new Date()) {
  return loadStreaks(db, userId, await streakDay(db, userId, now), day);
}

export async function saveAlcoholCheckin(db: AuthDatabase, userId: string, input: z.infer<typeof alcoholCheckinInput>, now = new Date()) {
  const today = await streakDay(db, userId, now);
  if (input.day > today) return null;
  if (input.drank == null) {
    await db.delete(alcoholCheckin).where(and(eq(alcoholCheckin.userId, userId), eq(alcoholCheckin.day, input.day)));
  } else {
    await db.insert(alcoholCheckin).values({ userId, ...input, drank: input.drank })
      .onConflictDoUpdate({ target: [alcoholCheckin.userId, alcoholCheckin.day], set: { drank: input.drank } });
  }
  return loadStreaks(db, userId, today, input.day);
}
