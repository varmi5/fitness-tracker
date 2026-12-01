import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { AuthDatabase } from "./auth";
import { dailyEnergy, measurement, profile, user } from "./schema";
import { metrics, type Units } from "./metrics";
import { z } from "zod";

export const logInput = z.object({
  date: z.iso.date(),
  note: z.string().max(1000).optional(),
  values: z.array(z.object({
    key: z.enum(metrics.map((m) => m.key)),
    value: z.number().positive().max(1000),
  })).min(1).max(metrics.length).refine((values) => new Set(values.map((v) => v.key)).size === values.length),
});

export const profileInput = z.object({
  heightCm: z.number().positive().max(300).nullable(),
  units: z.enum(["metric", "imperial"]),
  goals: z.string().max(2000),
  birthDate: z.iso.date().nullable().optional(),
  biologicalSex: z.enum(["male", "female"]).nullable().optional(),
});

export function trackerData(db: AuthDatabase, userId: string) {
  if (!userId) throw new Error("A session user ID is required.");
  return {
    async snapshot() {
      const [rows, settings, weightRows] = await Promise.all([
        db.select({
          id: measurement.id, metric: measurement.metric, side: measurement.side,
          date: measurement.date, value: measurement.value, note: measurement.note,
        }).from(measurement).where(eq(measurement.userId, userId)).orderBy(desc(measurement.date)),
        db.select({
          heightCm: profile.heightCm,
          units: profile.units,
          goals: profile.goals,
          birthDate: profile.birthDate,
          biologicalSex: profile.biologicalSex,
        }).from(profile).where(eq(profile.userId, userId)),
        db.select({ day: dailyEnergy.day, source: dailyEnergy.source, value: dailyEnergy.weightKg })
          .from(dailyEnergy).where(and(eq(dailyEnergy.userId, userId), isNotNull(dailyEnergy.weightKg)))
          .orderBy(asc(dailyEnergy.day)),
      ]);
      const weightHistory = new Map<string, { source: string; value: number }[]>();
      for (const { day, source, value } of weightRows) {
        if (value == null) continue;
        const sources = weightHistory.get(day) ?? [];
        sources.push({ source, value });
        weightHistory.set(day, sources);
      }
      const settingsRow = settings[0];
      return {
        readings: rows,
        weightHistory: [...weightHistory].map(([day, weightSources]) => ({ day, weightSources })),
        settings: {
          heightCm: settingsRow?.heightCm ?? null,
          goals: settingsRow?.goals ?? "",
          units: (settingsRow?.units ?? "metric") as Units,
          birthDate: settingsRow?.birthDate ?? null,
          biologicalSex: (settingsRow?.biologicalSex === "male" || settingsRow?.biologicalSex === "female"
            ? settingsRow.biologicalSex
            : null) as "male" | "female" | null,
        },
      };
    },
    async saveLog(input: z.infer<typeof logInput>) {
      await db.transaction(async (tx) => {
        for (const entry of input.values) {
          const metric = metrics.find((item) => item.key === entry.key)!;
          const note = input.note ?? (metric.metric === "weight"
            ? sql`CASE WHEN ${measurement.note} LIKE 'Synced%' OR ${measurement.note} LIKE 'Imported%' THEN '' ELSE ${measurement.note} END`
            : undefined);
          await tx.insert(measurement).values({
            id: randomUUID(), userId, metric: metric.metric, side: metric.side,
            date: input.date, value: entry.value, note: input.note ?? "",
          }).onConflictDoUpdate({
            target: [measurement.userId, measurement.metric, measurement.side, measurement.date],
            set: { value: entry.value, note },
          });
        }
      });
    },
    async deleteReading(id: string) {
      const rows = await db.delete(measurement)
        .where(and(eq(measurement.userId, userId), eq(measurement.id, id))).returning({ id: measurement.id });
      return rows.length > 0;
    },
    async saveSettings(input: z.infer<typeof profileInput>) {
      const patch = {
        heightCm: input.heightCm,
        units: input.units,
        goals: input.goals,
        ...(input.birthDate !== undefined ? { birthDate: input.birthDate } : {}),
        ...(input.biologicalSex !== undefined ? { biologicalSex: input.biologicalSex } : {}),
      };
      await db.insert(profile).values({ userId, ...patch }).onConflictDoUpdate({
        target: profile.userId, set: patch,
      });
    },
    async deleteAccount() {
      await db.delete(user).where(eq(user.id, userId));
    },
  };
}
