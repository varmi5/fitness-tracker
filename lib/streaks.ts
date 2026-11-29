import { and, eq, isNotNull, lte } from "drizzle-orm";
import { z } from "zod";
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
  const [food, alcohol] = await Promise.all([
    db.selectDistinct({ day: meal.localDay }).from(meal)
      .innerJoin(mealItem, and(eq(mealItem.mealId, meal.id), eq(mealItem.userId, userId)))
      .where(and(eq(meal.userId, userId), lte(meal.localDay, today), isNotNull(mealItem.calories))),
    db.select({ day: alcoholCheckin.day, drank: alcoholCheckin.drank }).from(alcoholCheckin)
      .where(and(eq(alcoholCheckin.userId, userId), lte(alcoholCheckin.day, today))),
  ]);
  const logged = new Set(food.map((row) => row.day));
  const checkins = new Map(alcohol.map((row) => [row.day, row.drank]));
  const lastDrink = alcohol.reduce<string | null>((latest, row) =>
    row.drank && (latest == null || row.day > latest) ? row.day : latest, null);
  return {
    today,
    selectedDay,
    selectedDrink: checkins.get(selectedDay) ?? null,
    loggedToday: logged.has(today),
    foodDays: countStreak(today, (day) => logged.has(day), logged.has(today)),
    alcoholFreeDays: countStreak(today, (day) => checkins.get(day) === false, checkins.has(today)),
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
