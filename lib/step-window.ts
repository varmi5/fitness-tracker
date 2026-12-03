import { sql } from "drizzle-orm";
import type { AuthDatabase } from "./auth";
import {
  DEFAULT_TIMEZONE,
  addDays,
  isValidTimezone,
  resolveLocalDateTime,
  resolveLocalDayStart,
} from "./nutrition-model";

export function resolveDayStepCutoff(
  day: string,
  sleepStart: Date | string | null | undefined,
  timezone: string,
): { midnight: Date; cutoff: Date } {
  const midnight = resolveLocalDayStart(day, timezone);

  if (sleepStart != null) {
    const start = sleepStart instanceof Date ? sleepStart : new Date(sleepStart);
    if (!Number.isNaN(start.getTime())) {
      if (start <= midnight) {
        return { midnight, cutoff: midnight };
      }
      const maxLateBedtime = resolveLocalDateTime(day, "08:00", timezone);
      if (start <= maxLateBedtime) {
        return { midnight, cutoff: start };
      }
    }
  }

  const fallback4am = resolveLocalDateTime(day, "04:00", timezone);
  return { midnight, cutoff: fallback4am > midnight ? fallback4am : midnight };
}

export async function loadPostMidnightStepShifts(
  db: AuthDatabase,
  userId: string,
  days: string[],
  timezone: string,
  sleepStartByDay: Map<string, Date | string | null | undefined>,
): Promise<Map<string, Map<string, number>>> {
  const shifts = new Map<string, Map<string, number>>();
  const safeTz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  const uniqueDays = [...new Set(days)];
  const windows: { day: string; midnight: Date; cutoff: Date }[] = [];

  for (const day of uniqueDays) {
    const { midnight, cutoff } = resolveDayStepCutoff(day, sleepStartByDay.get(day), safeTz);
    if (cutoff.getTime() > midnight.getTime()) {
      windows.push({ day, midnight, cutoff });
    }
  }

  if (windows.length === 0) return shifts;

  const valueTuples = windows.map(
    (w) => sql`(${w.day}::date, ${w.midnight.toISOString()}::timestamptz, ${w.cutoff.toISOString()}::timestamptz)`,
  );

  const res = await db.execute(sql`
    WITH windows(day, win_start, win_end) AS (
      VALUES ${sql.join(valueTuples, sql`, `)}
    )
    SELECT
      w.day::text AS day,
      s.source AS source,
      COALESCE(ROUND(SUM(
        s.steps * GREATEST(0::double precision,
          EXTRACT(EPOCH FROM (LEAST(s.end_time, w.win_end) - GREATEST(s.start_time, w.win_start)))
        ) / NULLIF(EXTRACT(EPOCH FROM (s.end_time - s.start_time)), 0)
      )), 0)::int AS late_steps
    FROM windows w
    INNER JOIN step_interval s
      ON s.user_id = ${userId}
     AND s.day BETWEEN w.day - 1 AND w.day
     AND s.start_time < w.win_end
     AND s.end_time > w.win_start
    WHERE s.steps > 0
      AND s.end_time > s.start_time
    GROUP BY w.day, s.source
  `);

  const rows = (
    Array.isArray(res) ? res : ((res as { rows?: unknown[] }).rows ?? [])
  ) as { day?: unknown; source?: unknown; late_steps?: unknown }[];

  for (const row of rows) {
    const day = typeof row.day === "string" ? row.day : String(row.day ?? "").slice(0, 10);
    const source = typeof row.source === "string" ? row.source : "";
    const lateSteps = Number(row.late_steps ?? 0);
    if (!day || !source || !Number.isFinite(lateSteps) || lateSteps <= 0) continue;
    let bySource = shifts.get(day);
    if (!bySource) {
      bySource = new Map<string, number>();
      shifts.set(day, bySource);
    }
    bySource.set(source, Math.round(lateSteps));
  }

  return shifts;
}

export function adjustDaySteps(
  baseSteps: number | null | undefined,
  day: string,
  source: string,
  shifts: Map<string, Map<string, number>>,
): number | null {
  if (baseSteps == null) return null;
  const sub = shifts.get(day)?.get(source) ?? 0;
  const add = shifts.get(addDays(day, 1))?.get(source) ?? 0;
  return Math.max(0, Math.round(baseSteps - sub + add));
}
