import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, ne, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import type { AuthDatabase } from "./auth";
import { NutritionError } from "./nutrition-error";
import { googleAccessNotice, googleAccessRequest, healthIntegration } from "./schema";

type GoogleAccessDb = Pick<AuthDatabase, "select" | "execute" | "insert" | "update">;
export type GoogleAccessMode = "invite-only" | "public" | "disabled";

export const earlyAccessEmail = z.string().trim().max(254).pipe(z.email()).transform((email) => email.toLowerCase());
export const earlyAccessAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request"), email: earlyAccessEmail }),
  z.object({ action: z.literal("invite-notice") }),
  z.object({ action: z.literal("approve"), revisions: z.array(z.uuid()).min(1).max(100) }),
  z.object({ action: z.literal("revoke"), revision: z.uuid() }),
]);

export function googleAccessMode(): GoogleAccessMode {
  const mode = process.env.GOOGLE_HEALTH_ACCESS_MODE?.trim() || "public";
  return mode === "public" || mode === "disabled" ? mode : "invite-only";
}

export async function lockGoogleAccess(db: GoogleAccessDb, userId: string) {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${"google-early-access:" + userId}))`);
}

const ownGoogleConnection = (userId: string) => and(eq(healthIntegration.userId, userId), eq(healthIntegration.provider, "google"));

export async function googleAccessRequestFor(db: GoogleAccessDb, userId: string, lock = false) {
  const query = db.select().from(googleAccessRequest).where(eq(googleAccessRequest.userId, userId));
  const [row] = lock ? await query.for("update") : await query;
  return row ?? null;
}

export async function googleAccessFor(db: AuthDatabase, userId: string) {
  const [[linked], request] = await Promise.all([
    db.select({ status: healthIntegration.status }).from(healthIntegration).where(ownGoogleConnection(userId)),
    googleAccessRequestFor(db, userId),
  ]);
  return {
    mode: googleAccessMode(),
    status: request?.status ?? null,
    email: request?.googleEmail ?? null,
    linked: Boolean(linked),
    reconnectRequired: linked?.status === "reconnect_required",
  };
}

export async function submitGoogleAccess(db: AuthDatabase, userId: string, input: string) {
  const email = earlyAccessEmail.parse(input);
  if (googleAccessMode() !== "invite-only") throw new NutritionError("Google Health invite requests are not open.", 409);
  await db.transaction(async (tx) => {
    await lockGoogleAccess(tx, userId);
    const [linked] = await tx.select({ id: healthIntegration.connectionId }).from(healthIntegration).where(ownGoogleConnection(userId));
    if (linked) throw new NutritionError("Google Health is already linked. Use Reconnect for the same account.", 409);
    const revision = randomUUID();
    await tx.insert(googleAccessRequest).values({ userId, revision, googleEmail: email }).onConflictDoUpdate({
      target: googleAccessRequest.userId,
      set: { googleEmail: email, revision, status: "pending", requestedAt: new Date(), approvedAt: null, approvedBy: null },
      setWhere: and(ne(googleAccessRequest.googleEmail, email), ne(googleAccessRequest.status, "revoked")),
    });
  });
  return googleAccessFor(db, userId);
}

export async function claimGoogleInviteNotice(db: AuthDatabase, userId: string) {
  if (googleAccessMode() !== "invite-only") return false;
  return db.transaction(async (tx) => {
    await lockGoogleAccess(tx, userId);
    if (await googleAccessRequestFor(tx, userId)) return false;
    const [connection] = await tx.select({ provider: healthIntegration.provider }).from(healthIntegration)
      .where(and(eq(healthIntegration.userId, userId), inArray(healthIntegration.provider, ["google", "open_wearables"])))
      .limit(1);
    if (connection) return false;
    const [notice] = await tx.insert(googleAccessNotice).values({
      userId, eventKey: "invite", kind: "invite", attemptedAt: new Date(),
    }).onConflictDoNothing().returning({ eventKey: googleAccessNotice.eventKey });
    return Boolean(notice);
  });
}

export async function googleAccessQueue(db: AuthDatabase) {
  const [requests, links] = await Promise.all([
    googleAccessMode() === "invite-only"
      ? db.select().from(googleAccessRequest).orderBy(asc(googleAccessRequest.requestedAt)).limit(500)
      : [],
    db.select({
      userId: healthIntegration.userId, accountLabel: healthIntegration.accountLabel,
      connectionId: healthIntegration.connectionId, status: healthIntegration.status, lastSync: healthIntegration.lastSync,
    }).from(healthIntegration).where(eq(healthIntegration.provider, "google")),
  ]);
  const connected = new Map(links.map((row) => [row.userId, row]));
  const tracked = new Set(requests.map((row) => row.userId));
  return [
    ...requests.map((row) => {
      const link = connected.get(row.userId);
      const linkedEmail = earlyAccessEmail.safeParse(link?.accountLabel);
      return { id: row.revision, revision: row.revision, email: link ? linkedEmail.data ?? null : row.googleEmail, status: row.status,
        requestedAt: row.requestedAt.toISOString(), connection: link?.status ?? null,
        lastSync: link?.lastSync?.toISOString() ?? null };
    }),
    ...links.filter((link) => !tracked.has(link.userId)).map((link) => {
      const email = earlyAccessEmail.safeParse(link.accountLabel);
      return { id: link.connectionId, revision: null, email: email.success ? email.data : null, status: null,
        requestedAt: null, connection: link.status, lastSync: link.lastSync?.toISOString() ?? null };
    }),
  ];
}

export async function queueGoogleAccessNotice(db: GoogleAccessDb, userId: string, kind: "approved" | "reconnect", revision: string) {
  await db.insert(googleAccessNotice).values({ userId, eventKey: `${kind}:${revision}`, kind }).onConflictDoNothing();
}

export async function approveGoogleAccess(db: AuthDatabase, ownerId: string, revisions: string[]) {
  return db.transaction(async (tx) => {
    // Lock rows by user ID so concurrent approvals of overlapping batches use the same order.
    const selected = await tx.select().from(googleAccessRequest).where(and(
      inArray(googleAccessRequest.revision, revisions), eq(googleAccessRequest.status, "pending"),
    )).orderBy(asc(googleAccessRequest.userId)).for("update");
    if (selected.length !== new Set(revisions).size) {
      throw new NutritionError("Some requests changed. Refresh the list and copy the current email addresses.", 409);
    }
    await tx.update(googleAccessRequest).set({
      status: "approved", approvedBy: ownerId, approvedAt: new Date(),
    }).where(inArray(googleAccessRequest.revision, selected.map(({ revision }) => revision)));
    for (const row of selected) await queueGoogleAccessNotice(tx, row.userId, "approved", row.revision);
    return { approved: selected.length };
  });
}

export async function revokeGoogleAccess(db: AuthDatabase, revision: string) {
  const [changed] = await db.update(googleAccessRequest).set({
    status: "revoked", approvedBy: null, approvedAt: null,
  }).where(and(eq(googleAccessRequest.revision, revision), ne(googleAccessRequest.status, "revoked"),
    notExists(db.select({ id: healthIntegration.connectionId }).from(healthIntegration).where(and(
      eq(healthIntegration.userId, googleAccessRequest.userId), eq(healthIntegration.provider, "google"),
    ))))).returning({ revision: googleAccessRequest.revision });
  if (!changed) throw new NutritionError("This request changed. Refresh the list and try again.", 409);
}
