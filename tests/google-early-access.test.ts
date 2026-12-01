import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  approveGoogleAccess, claimGoogleInviteNotice, googleAccessFor, googleAccessQueue,
  googleAccessRequestFor, revokeGoogleAccess, submitGoogleAccess,
} from "../lib/google-early-access";
import { connectGoogle, getFreshGrant, GoogleReconnectRequired, seal } from "../lib/google-health";
import { processGoogleAccessNotices, registerPush, saveReminderSettings } from "../lib/reminders";
import * as schema from "../lib/schema";

const pg = new PGlite();
const db = drizzle(pg, { schema });
const activityScope = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
const testerEmail = "tester@example.test";
const lastSync = new Date("2026-10-10T20:10:00Z");
const existingGrant = { accessToken: "expired", refreshToken: "existing", expiresAt: 0, scopes: [activityScope] };

before(async () => {
  process.env.GOOGLE_HEALTH_CLIENT_ID = "synthetic-client";
  process.env.GOOGLE_HEALTH_CLIENT_SECRET = "synthetic-secret";
  process.env.GOOGLE_HEALTH_ACCESS_MODE = "invite-only";
  process.env.FITNESS_INTEGRATION_KEY = "12".repeat(32);
  process.env.BETTER_AUTH_SECRET = "synthetic-push-secret";
  process.env.VAPID_PUBLIC_KEY = "synthetic-public-key";
  process.env.VAPID_PRIVATE_KEY = "synthetic-private-key";
  for (const file of (await readdir("migrations")).filter((name) => name.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  for (const id of ["owner", "tester", "legacy", "apple", "other"]) {
    await db.insert(schema.user).values({
      id, name: id, email: `${id}@app.example.test`, createdAt: new Date(), updatedAt: new Date(),
    });
  }
});

after(async () => { await pg.close(); });

test("the in-app invitation is claimed once and bypasses linked and previously requested users", async () => {
  await db.insert(schema.healthIntegration).values({ userId: "apple", provider: "open_wearables", credential: "synthetic" });
  assert.equal(await claimGoogleInviteNotice(db, "apple"), false);
  assert.deepEqual((await Promise.all([claimGoogleInviteNotice(db, "other"), claimGoogleInviteNotice(db, "other")])).sort(), [false, true]);
  await submitGoogleAccess(db, "tester", "old@example.test");
  assert.equal(await claimGoogleInviteNotice(db, "tester"), false);
});

test("email corrections replace the approval revision, and approval is atomic with one push notice", async () => {
  const original = await googleAccessRequestFor(db, "tester");
  assert.ok(original);
  await submitGoogleAccess(db, "tester", testerEmail.toUpperCase());
  const pending = await googleAccessRequestFor(db, "tester");
  assert.ok(pending);
  assert.notEqual(pending.revision, original.revision);
  assert.equal(pending.googleEmail, testerEmail);
  await submitGoogleAccess(db, "tester", testerEmail);
  assert.equal((await googleAccessRequestFor(db, "tester"))?.revision, pending.revision);
  await assert.rejects(approveGoogleAccess(db, "owner", [original.revision]), /requests changed/);
  assert.deepEqual(await approveGoogleAccess(db, "owner", [pending.revision]), { approved: 1 });
  await assert.rejects(approveGoogleAccess(db, "owner", [pending.revision]), /requests changed/);
  assert.equal((await googleAccessFor(db, "other")).email, null);

  await saveReminderSettings(db, "tester", { enabled: true, times: ["18:30"] });
  await registerPush(db, "tester", {
    endpoint: "https://fcm.googleapis.com/fcm/send/example",
    keys: { p256dh: "a".repeat(87), auth: "a".repeat(22) },
  });
  const payloads: string[] = [];
  const send: Parameters<typeof processGoogleAccessNotices>[2] = async (_subscription, payload) => {
    payloads.push(String(payload));
    return { statusCode: 201, body: "", headers: {} };
  };
  await Promise.all([processGoogleAccessNotices(db, new Date(), send), processGoogleAccessNotices(db, new Date(), send)]);
  await processGoogleAccessNotices(db, new Date(), send);
  assert.equal(payloads.length, 1);
  assert.match(payloads[0], /Google Health access is ready/);
  assert.doesNotMatch(payloads[0], /tester@example/);
});

test("OAuth requires the approved and verified account for new links, and checks the same provider identity on reconnect", async (t) => {
  let account = { email: "different@example.test", email_verified: true, id: "approved-health-account" };
  let refreshes = 0;
  let refreshError = 400;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, opts?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === "/token") {
      if (new URLSearchParams(String(opts?.body)).get("grant_type") === "refresh_token") {
        refreshes++;
        return Response.json({ error: refreshError === 400 ? "invalid_grant" : "server_error" }, { status: refreshError });
      }
      return Response.json({ access_token: "first", refresh_token: "new", expires_in: 3600, scope: activityScope });
    }
    if (path.endsWith("/identity")) return Response.json({ healthUserId: account.id });
    if (path.endsWith("/userinfo")) return Response.json({ email: account.email, email_verified: account.email_verified });
    throw new Error(`Unexpected provider request ${path}`);
  });
  const connect = (userId: string) => connectGoogle(db, userId, "code", "verifier", "https://app.example.test/callback");
  await assert.rejects(connect("other"), /Request Google Health early access/);
  await assert.rejects(connect("tester"), /account approved for early access/);
  account = { ...account, email: testerEmail, email_verified: false };
  await assert.rejects(connect("tester"), /account approved for early access/);
  assert.equal((await googleAccessFor(db, "tester")).linked, false);
  account.email_verified = true;
  await connect("tester");
  assert.equal((await googleAccessFor(db, "tester")).linked, true);
  account.id = "different-health-account";
  await assert.rejects(connect("tester"), /same Google account/);
  const request = await googleAccessRequestFor(db, "tester");
  assert.ok(request);
  await assert.rejects(revokeGoogleAccess(db, request.revision), /request changed/);

  const legacyEmail = "legacylink@example.test";
  await db.insert(schema.healthIntegration).values({
    userId: "legacy", provider: "google", externalUserId: "legacy-health-account", accountLabel: legacyEmail,
    credential: seal(existingGrant, "legacy"), lastSync,
  });
  await db.insert(schema.dailyEnergy).values({ userId: "legacy", day: "2026-10-09", source: "google", steps: 1729 });
  assert.equal(await claimGoogleInviteNotice(db, "legacy"), false);
  refreshError = 503;
  await assert.rejects(getFreshGrant(db, "legacy"), /Google rejected/);
  assert.equal((await googleAccessFor(db, "legacy")).reconnectRequired, false);
  refreshError = 400;
  await assert.rejects(getFreshGrant(db, "legacy"), GoogleReconnectRequired);
  await assert.rejects(getFreshGrant(db, "legacy"), GoogleReconnectRequired);
  assert.equal(refreshes, 2);
  assert.equal(await googleAccessRequestFor(db, "legacy"), null);
  assert.equal((await db.select().from(schema.googleAccessNotice).where(eq(schema.googleAccessNotice.userId, "legacy"))).length, 1);
  const queueRow = (await googleAccessQueue(db)).find((row) => row.email === legacyEmail);
  assert.equal(queueRow?.lastSync, lastSync.toISOString());
  assert.equal(queueRow?.connection, "reconnect_required");
  assert.equal(queueRow?.revision, null);

  account = { id: "legacy-health-account", email: legacyEmail, email_verified: true };
  await connect("legacy");
  assert.deepEqual(await googleAccessFor(db, "legacy"), {
    mode: "invite-only", status: null, email: null, linked: true, reconnectRequired: false,
  });
  assert.equal((await getFreshGrant(db, "legacy")).linked.lastSync?.toISOString(), lastSync.toISOString());
  assert.equal((await db.select().from(schema.dailyEnergy).where(eq(schema.dailyEnergy.userId, "legacy")))[0]?.steps, 1729);
});
