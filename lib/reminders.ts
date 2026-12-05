import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import webpush from "web-push";
import { z } from "zod";
import type { AuthDatabase } from "./auth";
import { googleAccessMode } from "./google-early-access";
import { GOOGLE_RECONNECT_REQUIRED, seal, unseal } from "./google-health";
import { addDays, localDay, localTime, resolveLocalDateTime } from "./nutrition-model";
import { loadStreaks } from "./streaks";
import { googleAccessNotice, googleAccessRequest, healthIntegration, nutritionPreference, pushSubscription, reminderDelivery, reminderPreference, scheduledNotification } from "./schema";

const reminderTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const safeUrl = z.string().max(200).refine((v) => v.startsWith("/") && !v.startsWith("//"), "Relative app path required.").default("/");
export const sendNotificationInput = z.object({
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(200),
  url: safeUrl,
});
export const scheduleNotificationInput = z.object({
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(200),
  day: z.iso.date().optional(),
  time: reminderTime,
  repeat: z.enum(["once", "daily", "weekdays", "weekends"]).default("once"),
  url: safeUrl,
});
export const streakReminderInput = z.object({ enabled: z.boolean(), time: reminderTime });
export const reminderInput = z.object({ enabled: z.boolean(), times: z.array(reminderTime).min(1).max(4).refine((times) => new Set(times).size === times.length, "Choose distinct reminder times.") });
export const subscriptionInput = z.object({ endpoint: z.url().max(2000).refine((raw) => {
  const url = new URL(raw);
  return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") &&
    (url.hostname === "fcm.googleapis.com" || url.hostname === "updates.push.services.mozilla.com" || url.hostname.endsWith(".push.apple.com"));
}, "This browser push provider is not supported."), keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}={0,2}$/) }) });
function encryptionKey() { return createHash("sha256").update(`fitnesstrackr-push:${process.env.BETTER_AUTH_SECRET ?? ""}`).digest("hex"); }
export const pushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.BETTER_AUTH_SECRET);
export async function reminderSettings(db: AuthDatabase, userId: string) {
  const [[pref], [tz], devices] = await Promise.all([
    db.select().from(reminderPreference).where(eq(reminderPreference.userId, userId)),
    db.select({ timezone: nutritionPreference.timezone }).from(nutritionPreference).where(eq(nutritionPreference.userId, userId)),
    db.select({ id: pushSubscription.id }).from(pushSubscription).where(eq(pushSubscription.userId, userId)),
  ]);
  return { enabled: pref?.enabled ?? false, times: (pref?.times ?? ["18:30"]) as string[], timezone: tz?.timezone ?? "Europe/London", deviceCount: devices.length,
    streakEnabled: pref?.streakEnabled ?? false, streakTime: pref?.streakTime ?? "18:30",
    available: pushConfigured(), publicKey: process.env.VAPID_PUBLIC_KEY ?? null };
}
export async function saveReminderSettings(db: AuthDatabase, userId: string, raw: z.input<typeof reminderInput>) {
  const input = reminderInput.parse(raw);
  await db.insert(reminderPreference).values({ userId, ...input }).onConflictDoUpdate({ target: reminderPreference.userId, set: { ...input, updatedAt: new Date() } });
  return reminderSettings(db, userId);
}
export async function saveStreakReminder(db: AuthDatabase, userId: string, raw: z.input<typeof streakReminderInput>) {
  const input = streakReminderInput.parse(raw);
  const settings = { streakEnabled: input.enabled, streakTime: input.time };
  await db.insert(reminderPreference).values({ userId, ...settings }).onConflictDoUpdate({
    target: reminderPreference.userId, set: { ...settings, updatedAt: new Date() },
  });
  return reminderSettings(db, userId);
}
export async function registerPush(db: AuthDatabase, userId: string, raw: unknown) {
  if (!pushConfigured()) throw new Error("Phone notifications are not configured yet.");
  const subscription = subscriptionInput.parse(raw);
  const endpointHash = createHash("sha256").update(subscription.endpoint).digest("hex");
  // A device can belong to only one signed-in account. Switching accounts atomically reassigns it.
  await db.insert(pushSubscription).values({ id: randomUUID(), userId, endpointHash, credential: seal(subscription, userId, encryptionKey()) })
    .onConflictDoUpdate({ target: pushSubscription.endpointHash, set: { userId, credential: seal(subscription, userId, encryptionKey()) } });
  return reminderSettings(db, userId);
}
export async function unregisterPush(db: AuthDatabase, userId: string, endpoint: string) {
  await db.delete(pushSubscription).where(and(eq(pushSubscription.userId, userId), eq(pushSubscription.endpointHash, createHash("sha256").update(endpoint).digest("hex"))));
}
export function dueTimes(times: string[], now: Date, timezone: string) {
  const current = localTime(now, timezone); const minutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
  return times.filter((time) => minutes(current) >= minutes(time) && minutes(current) - minutes(time) <= 90);
}
function streakMessage({ foodDays, alcoholFreeDays }: Awaited<ReturnType<typeof loadStreaks>>) {
  const food = foodDays ? `${foodDays} ${foodDays === 1 ? "day" : "days"} of food logging` : null;
  const alcohol = alcoholFreeDays ? `${alcoholFreeDays} alcohol-free ${alcoholFreeDays === 1 ? "day" : "days"}` : null;
  const counts = [food, alcohol].filter(Boolean).join(" · ");
  return counts ? `${counts}. Keep it going!` : "Log food or add an alcohol check-in to start a streak.";
}

function sendDeviceNotification(
  device: typeof pushSubscription.$inferSelect,
  payload: { title: string; body: string; url: string; tag: string },
  send: typeof webpush.sendNotification,
) {
  const subscription = subscriptionInput.parse(unseal(device.credential, device.userId, encryptionKey()));
  const supportEmail = process.env.APP_SUPPORT_EMAIL?.trim();
  return send(subscription, JSON.stringify(payload), {
    vapidDetails: {
      subject: process.env.VAPID_SUBJECT?.trim() || (supportEmail ? `mailto:${supportEmail}` : "mailto:admin@localhost"),
      publicKey: process.env.VAPID_PUBLIC_KEY!,
      privateKey: process.env.VAPID_PRIVATE_KEY!,
    },
    TTL: 3600, timeout: 8000, urgency: "normal",
  });
}

async function googleNoticeIsCurrent(db: AuthDatabase, notice: typeof googleAccessNotice.$inferSelect) {
  const linked = await db.select({ id: healthIntegration.connectionId, status: healthIntegration.status }).from(healthIntegration)
    .where(and(eq(healthIntegration.userId, notice.userId), eq(healthIntegration.provider, "google")));
  if (notice.kind === "reconnect") {
    return linked[0]?.status === GOOGLE_RECONNECT_REQUIRED && notice.eventKey === `reconnect:${linked[0].id}`;
  }
  if (linked.length || googleAccessMode() !== "invite-only") return false;
  const [request] = await db.select({ revision: googleAccessRequest.revision, status: googleAccessRequest.status })
    .from(googleAccessRequest).where(eq(googleAccessRequest.userId, notice.userId));
  return request?.status === "approved" && notice.eventKey === `approved:${request.revision}`;
}

export async function processGoogleAccessNotices(db: AuthDatabase, now = new Date(), send = webpush.sendNotification) {
  if (!pushConfigured()) return { sent: 0 };
  const ready = and(isNull(googleAccessNotice.attemptedAt), lte(googleAccessNotice.nextAttemptAt, now),
    or(isNull(googleAccessNotice.leaseUntil), lte(googleAccessNotice.leaseUntil, now)));
  const pending = await db.select().from(googleAccessNotice).where(ready).orderBy(asc(googleAccessNotice.nextAttemptAt)).limit(20);
  let sent = 0;
  for (const notice of pending) {
    const own = and(eq(googleAccessNotice.userId, notice.userId), eq(googleAccessNotice.eventKey, notice.eventKey));
    const leaseUntil = new Date(Date.now() + 120000);
    const [claimed] = await db.update(googleAccessNotice).set({ leaseUntil }).where(and(own, ready)).returning();
    if (!claimed) continue;
    const claim = and(own, eq(googleAccessNotice.leaseUntil, leaseUntil));
    const [optIn] = await db.select({ userId: reminderPreference.userId }).from(reminderPreference).where(and(
      eq(reminderPreference.userId, notice.userId), or(eq(reminderPreference.enabled, true), eq(reminderPreference.streakEnabled, true)),
    ));
    let delivered = false;
    let retry = false;
    if (optIn && await googleNoticeIsCurrent(db, notice)) {
      const devices = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, notice.userId)).limit(8);
      for (const device of devices) {
        const current = await db.select().from(pushSubscription).where(and(eq(pushSubscription.id, device.id), eq(pushSubscription.userId, notice.userId)));
        if (!current[0]) continue;
        try {
          await sendDeviceNotification(current[0], {
            title: notice.kind === "approved" ? "Google Health access is ready" : "Reconnect Google Health",
            body: notice.kind === "approved" ? "Open FitnessTrackr to connect your approved Google account." : "Sign in again to resume wearable sync.",
            url: "/?tab=Settings&integration=google", tag: `google-access-${notice.eventKey}`,
          }, send);
          delivered = true;
          break;
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await db.delete(pushSubscription).where(and(eq(pushSubscription.id, device.id), eq(pushSubscription.userId, notice.userId)));
          } else {
            retry = true;
          }
        }
      }
    }
    if (delivered) sent++;
    if (!delivered && retry && notice.attempts < 3) {
      await db.update(googleAccessNotice).set({
        leaseUntil: null, attempts: notice.attempts + 1, nextAttemptAt: new Date(now.getTime() + 300000),
      }).where(claim);
    } else {
      await db.update(googleAccessNotice).set({
        leaseUntil: null, attemptedAt: now, deliveredAt: delivered ? now : null,
      }).where(claim);
    }
  }
  return { sent };
}

export async function processReminders(db: AuthDatabase, now = new Date(), send = webpush.sendNotification) {
  if (!pushConfigured()) return { sent: 0 };
  const preferences = await db.select({
    userId: reminderPreference.userId, enabled: reminderPreference.enabled, times: reminderPreference.times,
    streakEnabled: reminderPreference.streakEnabled, streakTime: reminderPreference.streakTime, timezone: nutritionPreference.timezone,
  }).from(reminderPreference).leftJoin(nutritionPreference, eq(nutritionPreference.userId, reminderPreference.userId))
    .where(or(eq(reminderPreference.enabled, true), eq(reminderPreference.streakEnabled, true)));
  let sent = 0;
  for (const pref of preferences) {
    const timezone = pref.timezone ?? "Europe/London";
    const day = localDay(now, timezone);
    const due = [
      ...(pref.enabled ? dueTimes(pref.times as string[], now, timezone).map((time) => ({ kind: "meal", time })) : []),
      ...(pref.streakEnabled ? dueTimes([pref.streakTime], now, timezone).map((time) => ({ kind: "streak", time })) : []),
    ];
    if (!due.length) continue;
    const devices = await db.select({ id: pushSubscription.id }).from(pushSubscription).where(eq(pushSubscription.userId, pref.userId));
    let streak: string | undefined;
    for (const { kind, time } of due) for (const device of devices) {
      await db.insert(reminderDelivery).values({ userId: pref.userId, day, time, kind, subscriptionId: device.id, nextAttemptAt: now }).onConflictDoNothing();
      const own = and(
        eq(reminderDelivery.userId, pref.userId), eq(reminderDelivery.day, day), eq(reminderDelivery.kind, kind),
        eq(reminderDelivery.subscriptionId, device.id), kind === "meal" ? eq(reminderDelivery.time, time) : undefined,
      );
      const [claimed] = await db.update(reminderDelivery).set({ leasedUntil: new Date(now.getTime() + 60000) }).where(and(own,
        eq(reminderDelivery.state, "pending"), lte(reminderDelivery.nextAttemptAt, now), or(isNull(reminderDelivery.leasedUntil), lte(reminderDelivery.leasedUntil, now)),
      )).returning();
      if (!claimed) continue;
      // Recheck ownership and settings before sending a claimed notification.
      const [current] = await db.select().from(pushSubscription).where(and(eq(pushSubscription.id, device.id), eq(pushSubscription.userId, pref.userId)));
      const [enabled] = await db.select().from(reminderPreference).where(eq(reminderPreference.userId, pref.userId));
      const active = kind === "streak"
        ? enabled?.streakEnabled && enabled.streakTime === time
        : enabled?.enabled && (enabled.times as string[]).includes(time);
      if (!current || !active) continue;
      try {
        if (kind === "streak") streak ??= streakMessage(await loadStreaks(db, pref.userId, day));
        await sendDeviceNotification(current, {
          title: kind === "streak" ? "Your FitnessTrackr streaks" : "FitnessTrackr",
          body: kind === "streak" ? streak : "Ready to log a meal? Open your diary when you have a moment.",
          url: "/?tab=Nutrition",
          tag: kind === "streak" ? `streak-reminder-${day}` : `meal-reminder-${day}-${time}`,
        }, send);
        await db.update(reminderDelivery).set({ state: "sent", leasedUntil: null }).where(own);
        sent++;
      } catch (error) {
        const status = (error as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) await db.delete(pushSubscription).where(and(eq(pushSubscription.id, current.id), eq(pushSubscription.userId, pref.userId)));
        else await db.update(reminderDelivery).set({ leasedUntil: null, attempts: sql`${reminderDelivery.attempts} + 1`, nextAttemptAt: new Date(now.getTime() + 300000) }).where(own);
      }
    }
  }
  const scheduled = await processScheduledNotifications(db, now, send);
  return { sent: sent + scheduled.sent };
}

function matchesRepeat(day: string, repeat: "once" | "daily" | "weekdays" | "weekends") {
  if (repeat === "daily" || repeat === "once") return true;
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  return repeat === "weekdays" ? dow >= 1 && dow <= 5 : dow === 0 || dow === 6;
}

function nextOccurrence(fromDay: string, time: string, repeat: "once" | "daily" | "weekdays" | "weekends", timezone: string, after: Date) {
  for (let offset = 0; offset < 14; offset++) {
    const candidateDay = addDays(fromDay, offset);
    if (!matchesRepeat(candidateDay, repeat)) continue;
    const candidate = resolveLocalDateTime(candidateDay, time, timezone);
    if (candidate > after) return candidate;
  }
  return resolveLocalDateTime(addDays(fromDay, 1), time, timezone);
}

export async function sendImmediateNotification(
  db: AuthDatabase,
  userId: string,
  raw: z.input<typeof sendNotificationInput>,
  send = webpush.sendNotification,
) {
  const input = sendNotificationInput.parse(raw);
  if (!pushConfigured()) {
    return { sent: 0, deviceCount: 0, note: "Phone push notifications are not configured on this server." };
  }
  const devices = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId));
  if (!devices.length) {
    return { sent: 0, deviceCount: 0, note: "No subscribed devices found. Enable phone alerts in Settings → Reminders & Streaks first." };
  }
  let sent = 0;
  for (const device of devices) {
    try {
      await sendDeviceNotification(device, { title: input.title, body: input.body, url: input.url, tag: `mcp-now-${randomUUID()}` }, send);
      sent++;
    } catch (error) {
      const status = (error as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) await db.delete(pushSubscription).where(and(eq(pushSubscription.id, device.id), eq(pushSubscription.userId, userId)));
    }
  }
  return { sent, deviceCount: devices.length };
}

export async function scheduleCustomNotification(
  db: AuthDatabase,
  userId: string,
  raw: z.input<typeof scheduleNotificationInput>,
  now = new Date(),
) {
  const input = scheduleNotificationInput.parse(raw);
  const [[tz], existing] = await Promise.all([
    db.select({ timezone: nutritionPreference.timezone }).from(nutritionPreference).where(eq(nutritionPreference.userId, userId)),
    db.select({ id: scheduledNotification.id }).from(scheduledNotification).where(and(eq(scheduledNotification.userId, userId), eq(scheduledNotification.enabled, true))),
  ]);
  if (existing.length >= 20) throw new Error("Maximum of 20 active scheduled notifications reached.");
  const timezone = tz?.timezone ?? "Europe/London";
  const baseDay = input.day ?? localDay(now, timezone);
  let sendAt = resolveLocalDateTime(baseDay, input.time, timezone);
  if (sendAt <= now) {
    if (input.day && input.repeat === "once") throw new Error("Scheduled date and time must be in the future.");
    sendAt = nextOccurrence(baseDay, input.time, input.repeat, timezone, now);
  }
  const id = randomUUID();
  await db.insert(scheduledNotification).values({
    id, userId, title: input.title, body: input.body, url: input.url, sendAt, repeat: input.repeat, localTime: input.time, enabled: true,
  });
  return { id, title: input.title, body: input.body, sendAt: sendAt.toISOString(), repeat: input.repeat, localTime: input.time, timezone };
}

export async function listScheduledNotifications(db: AuthDatabase, userId: string) {
  const rows = await db.select().from(scheduledNotification)
    .where(and(eq(scheduledNotification.userId, userId), eq(scheduledNotification.enabled, true)))
    .orderBy(asc(scheduledNotification.sendAt));
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, sendAt: r.sendAt.toISOString(), repeat: r.repeat, localTime: r.localTime, url: r.url }));
}

export async function cancelScheduledNotification(db: AuthDatabase, userId: string, id: string) {
  const removed = await db.delete(scheduledNotification)
    .where(and(eq(scheduledNotification.id, id), eq(scheduledNotification.userId, userId)))
    .returning({ id: scheduledNotification.id });
  return { deleted: removed.length > 0 };
}

export async function processScheduledNotifications(db: AuthDatabase, now = new Date(), send = webpush.sendNotification) {
  if (!pushConfigured()) return { sent: 0 };
  const due = await db.select().from(scheduledNotification)
    .where(and(eq(scheduledNotification.enabled, true), lte(scheduledNotification.sendAt, now)))
    .orderBy(asc(scheduledNotification.sendAt))
    .limit(30);
  let sent = 0;
  for (const job of due) {
    const [tzRow, devices] = await Promise.all([
      db.select({ timezone: nutritionPreference.timezone }).from(nutritionPreference).where(eq(nutritionPreference.userId, job.userId)),
      db.select().from(pushSubscription).where(eq(pushSubscription.userId, job.userId)),
    ]);
    const timezone = tzRow[0]?.timezone ?? "Europe/London";
    const claimNext = job.repeat === "once" || !job.localTime
      ? { enabled: false, lastSentAt: now }
      : { sendAt: nextOccurrence(localDay(now, timezone), job.localTime, job.repeat, timezone, now), lastSentAt: now };
    const [claimed] = await db.update(scheduledNotification).set(claimNext)
      .where(and(eq(scheduledNotification.id, job.id), eq(scheduledNotification.userId, job.userId), eq(scheduledNotification.enabled, true), lte(scheduledNotification.sendAt, now)))
      .returning();
    if (!claimed) continue;
    for (const device of devices) {
      try {
        await sendDeviceNotification(device, { title: job.title, body: job.body, url: job.url, tag: `sched-${job.id}` }, send);
        sent++;
      } catch (error) {
        const status = (error as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) await db.delete(pushSubscription).where(and(eq(pushSubscription.id, device.id), eq(pushSubscription.userId, job.userId)));
      }
    }
  }
  return { sent };
}
