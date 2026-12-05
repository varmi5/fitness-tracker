import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { createEmailVerificationToken } from "better-auth/api";
import { average, movingAverage, recomp, summary, weeklyWeightTrend, weightReadingsThrough, weightTrend, type Reading } from "../lib/metrics";
import { createAuth } from "../lib/auth";
import { signupMode } from "../lib/signup-config";
import { logInput, trackerData } from "../lib/tracker-data";
import * as schema from "../lib/schema";

const pg = new PGlite();
const db = drizzle(pg, { schema });

before(async () => {
  for (const migration of ["001-auth.sql", "002-tracker.sql", "004-nutrition-health.sql", "020-profile-biometrics.sql"]) {
    await pg.exec(await readFile(`migrations/${migration}`, "utf8"));
  }
  await db.insert(schema.user).values(["A", "B"].map((id) => ({
    id, name: id, email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date(),
  })));
});
after(async () => pg.close());

test("users cannot read, overwrite or delete each other's measurements", async () => {
  const a = trackerData(db, "A");
  const b = trackerData(db, "B");
  const date = "2026-11-01";
  const input = { date, note: "B's note", values: [{ key: "waist" as const, value: 75 }] };
  await b.saveLog(input);
  const rowB = (await b.snapshot()).readings[0];
  assert.equal((await a.snapshot()).readings.length, 0);
  assert.equal(await a.deleteReading(rowB.id), false);

  await a.saveLog({ ...input, note: "", values: [{ key: "waist", value: 80 }] });
  await a.saveLog({ ...input, note: "", values: [{ key: "waist", value: 81 }] });
  const rowsA = (await a.snapshot()).readings;
  assert.equal(rowsA.length, 1);
  assert.equal(rowsA[0].value, 81);
  assert.deepEqual((await b.snapshot()).readings, [rowB]);

  await pg.query(`INSERT INTO daily_energy (user_id, day, source, weight_kg, total_kcal)
    VALUES ('B', '2024-01-12', 'google', 79.4, NULL), ('B', '2024-01-14', 'google', NULL, 2100)`);
  assert.deepEqual((await a.snapshot()).weightHistory, []);
  assert.deepEqual((await b.snapshot()).weightHistory, [
    { day: "2024-01-12", weightSources: [{ source: "google", value: 79.4 }] },
  ]);

  await a.saveSettings({ heightCm: 175, units: "metric", goals: "A's goal" });
  assert.equal((await b.snapshot()).settings.heightCm, null);
  await a.deleteAccount();
  assert.equal((await a.snapshot()).readings.length, 0);
  assert.deepEqual((await b.snapshot()).readings, [rowB]);
});

test("measurement validation rejects invalid dates and duplicate metrics", () => {
  const input = { date: "2026-02-30", note: "", values: [{ key: "waist", value: 73 }] };
  assert.equal(logInput.safeParse(input).success, false);
  assert.equal(logInput.safeParse({ ...input, date: "2026-02-28", values: [...input.values, ...input.values] }).success, false);
});

const row = (date: string, value: number, metric = "waist", side = "none"): Reading =>
  ({ id: date, date, value, metric, side, note: "" });

test("averages use calendar days, skip absent dates and report missing history", () => {
  const readings = [row("2026-11-07", 85), row("2026-11-01", 80), row("2026-11-08", 82)];
  assert.deepEqual(movingAverage(readings).map((entry) => entry.average), [80, 82.5, 83.5]);
  assert.equal(summary(readings, "2026-11-08").change, 2);
  assert.equal(summary(readings, "2026-11-08").weekly, 83.5);
  assert.equal(summary(readings.slice(0, 1), "2026-11-08").change, null);
  assert.equal(average([]), null);
});

test("weight cards and charts use the logged same-day weight and exclude future measurements", () => {
  const readings = [row("2026-11-25", 72.4, "weight"), row("2026-11-26", 71.9, "weight")];
  const energy = [
    { day: "2026-11-24", energy: { weightKg: 73.2 } },
    { day: "2026-11-25", energy: { weightKg: 73.0 } },
  ];
  const weights = weightReadingsThrough(readings, energy, "2026-11-25");
  assert.deepEqual(weights.map(({ date, value }) => [date, value]), [
    ["2026-11-24", 73.2], ["2026-11-25", 72.4],
  ]);
  assert.equal(summary(weights, "2026-11-25").latest.value, 72.4);
  assert.equal(summary(weightReadingsThrough(readings, energy, "2026-11-24"), "2026-11-24").latest.value, 73.2);
});

test("weight trends include the full history, source choice and calendar gaps before applying the range", () => {
  const readings = [row("2024-01-01", 82, "weight"), row("2026-11-02", 80, "weight"), row("2026-11-07", 74, "weight")];
  const energy = [
    { day: "2023-12-28", weightSources: [{ source: "google", value: 84 }] },
    { day: "2026-11-03", weightSources: [{ source: "google", value: 77 }] },
    { day: "2026-11-07", weightSources: [{ source: "google", value: 88 }, { source: "apple", value: 75 }] },
  ];
  const observed = weightReadingsThrough(readings, energy, "2026-11-18");
  assert.equal(observed[0].date, "2023-12-28");
  assert.equal(observed.at(-1)?.value, 74);
  assert.equal(weightReadingsThrough(readings, energy, "2026-11-18", { priority: ["apple"], hidden: ["google"] }).at(-1)?.value, 75);
  const full = weightTrend(observed, "2026-11-18");
  assert.equal(full[0].average, 84);
  assert.equal(full.find((point) => point.date === "2024-01-08")?.average, null);
  assert.equal(full.some((point) => point.date === "2025-01-01"), false);

  const recent = weightTrend(observed, "2026-11-18", "2026-11-07");
  assert.deepEqual(recent[0], { date: "2026-11-07", value: 74, average: 77, count: 3 });
  assert.deepEqual(recent[1], { date: "2026-11-08", value: null, average: 77, count: 3 });
  assert.deepEqual(recent[2], { date: "2026-11-09", value: null, average: 75.5, count: 2 });
  assert.deepEqual(recent.at(-1), { date: "2026-11-14", value: null, average: null, count: 0 });
});

test("weekly weight averages group Monday to Sunday and leave gaps for weeks with no weigh-ins", () => {
  const readings = [
    row("2026-11-24", 73, "weight"),
    row("2026-11-08", 76, "weight"),
    row("2026-11-09", 74, "weight"),
    row("2026-11-15", 72, "weight"),
    row("2026-11-23", 71, "weight"),
    row("2026-11-25", 75, "weight"),
  ];
  const { points, latest } = weeklyWeightTrend(readings, "2026-11-24", "2026-11-09");
  assert.deepEqual(points, [
    { date: "2026-11-09", through: "2026-11-15", average: 73, count: 2 },
    { date: "2026-11-16", through: "2026-11-22", average: null, count: 0 },
    { date: "2026-11-23", through: "2026-11-24", average: 72, count: 2 },
  ]);
  assert.equal(latest?.date, "2026-11-24");
  assert.equal(weeklyWeightTrend(readings, "2026-11-24", "2026-11-13").points[0].average, 72);
});

test("recomp compares adjacent 28-day periods", () => {
  const dates = ["2026-09-25", "2026-10-01", "2026-11-05", "2026-11-09"];
  const arms = dates.flatMap((date) => [row(date, 32, "bicep", "left"), row(date, 33, "bicep", "right")]);
  const result = (recentWaist: number) =>
    recomp([...arms, ...dates.map((date, i) => row(date, i < 2 ? 83 : recentWaist))], "2026-11-13");
  assert.equal(result(82), "On track");
  assert.equal(result(84), "Drifting");
  assert.equal(recomp(arms, "2026-11-13"), "Insufficient data");
});

test("opening signup requires sender and Turnstile configuration and invite mode requires a code", () => {
  assert.equal(signupMode({}), "closed");
  assert.throws(() => signupMode({ SIGNUP_MODE: "typo" }), /Invalid/);
  assert.throws(() => signupMode({ SIGNUP_MODE: "open" }), /RESEND_API_KEY/);
  assert.throws(() => signupMode({ SIGNUP_MODE: "open", RESEND_API_KEY: "test", EMAIL_FROM: "test@example.test" }), /TURNSTILE_SECRET_KEY/);
  const configured = { RESEND_API_KEY: "test", EMAIL_FROM: "test@example.test", TURNSTILE_SECRET_KEY: "test", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "test" };
  assert.equal(signupMode({ ...configured, SIGNUP_MODE: "open" }), "open");
  assert.throws(() => signupMode({ ...configured, SIGNUP_MODE: "invite" }), /INVITE_CODE/);
  assert.equal(signupMode({ ...configured, SIGNUP_MODE: "invite", INVITE_CODE: "test" }), "invite");
});

test("new members must verify their address before signing in, and cannot choose the owner role", async () => {
  const baseURL = "http://localhost:3000";
  const email = "member@example.test";
  const password = randomBytes(24).toString("hex");
  const messages: Array<{ recipient: string; subject: string; text: string }> = [];
  let failNextSend = false;
  const config = {
    baseURL,
    mode: "invite",
    secret: randomBytes(32).toString("hex"),
    sendEmail: async (recipient: string, subject: string, text: string) => {
      if (failNextSend) {
        failNextSend = false;
        throw new Error("Simulated provider failure");
      }
      messages.push({ recipient, subject, text });
    },
  };
  const registration = createAuth(db, config, false, true);
  const regularAuth = createAuth(db, config);
  const post = (path: string, body: object, ip = "192.0.2.1") => new Request(baseURL + "/api/auth" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseURL, "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  });
  const details = { email, password, name: "Member", role: "owner" };
  assert.equal((await regularAuth.handler(post("/sign-up/email", details))).ok, false);
  const signup = await registration.handler(post("/sign-up/email", details));
  assert.equal(signup.status, 200);
  const member = (await signup.json()).user;
  assert.equal(member.role, "member");
  assert.equal(signup.headers.get("set-cookie"), null);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].recipient, email);
  assert.equal(messages[0].subject, "Your FitnessTrackr verification code");
  assert.doesNotMatch(messages[0].text, /https?:\/\//);
  const firstCode = messages[0].text.match(/\b[0-9]{6}\b/)?.[0];
  assert.ok(firstCode);

  const duplicate = await registration.handler(post("/sign-up/email", details));
  assert.equal(duplicate.status, 200);
  assert.equal(messages.length, 1);

  const credentials = { email, password };
  const unverified = await regularAuth.handler(post("/sign-in/email", credentials, "192.0.2.10"));
  assert.equal(unverified.status, 403);
  assert.equal((await unverified.json()).code, "EMAIL_NOT_VERIFIED");
  const resend = (ip = "192.0.2.1", address = email) => regularAuth.handler(post("/send-verification-email", { email: address }, ip));
  const verify = (otp: string, ip = "192.0.2.11", address = email) =>
    regularAuth.handler(post("/email-otp/verify-email", { email: address, otp }, ip));
  assert.deepEqual(await (await resend()).json(), { status: true });
  assert.equal(messages.length, 1);

  const [stored] = (await pg.query<{ value: string }>("select value from verification where identifier = $1", [`email-verification-otp-${email}`])).rows;
  assert.doesNotMatch(stored.value, new RegExp(`^${firstCode}:`));
  assert.equal((await verify(firstCode, "192.0.2.12", "missing@example.test")).status, 400);
  await pg.query("update verification set expires_at = now() - interval '1 minute' where id = $1 or identifier = $2",
    [`fitness:verification-email:${member.id}`, `email-verification-otp-${email}`]);
  assert.equal((await (await verify(firstCode)).json()).code, "OTP_EXPIRED");
  failNextSend = true;
  const failedRepeat = await registration.handler(post("/sign-up/email", details, "192.0.2.6"));
  assert.equal(failedRepeat.status, 200);
  assert.equal(failedRepeat.headers.get("set-cookie"), null);
  assert.equal(messages.length, 1);

  const recovered = await registration.handler(post("/sign-up/email", details, "192.0.2.7"));
  assert.equal(recovered.status, 200);
  assert.equal(recovered.headers.get("set-cookie"), null);
  assert.equal(messages.length, 2);
  const retries = await Promise.all([resend("192.0.2.2"), resend("192.0.2.3")]);
  for (const retry of retries) assert.deepEqual(await retry.json(), { status: true });
  assert.equal(messages.length, 2);

  const latestCode = messages[1].text.match(/\b[0-9]{6}\b/)?.[0];
  assert.ok(latestCode);
  const wrongCode = latestCode === "000000" ? "000001" : "000000";
  assert.equal((await (await verify(wrongCode)).json()).code, "INVALID_OTP");
  const verification = await verify(latestCode, "192.0.2.13");
  assert.equal(verification.status, 200);
  const cookie = verification.headers.getSetCookie().map((header) => header.split(";")[0]).join("; ");
  assert.ok(cookie);
  const session = await regularAuth.handler(new Request(baseURL + "/api/auth/get-session", { headers: { Cookie: cookie } }));
  assert.equal((await session.json()).user.id, member.id);
  assert.equal((await verify(latestCode)).status, 400);
  assert.equal((await regularAuth.handler(post("/sign-in/email-otp", { email, otp: latestCode }))).status, 404);
  const verified = await regularAuth.handler(post("/sign-in/email", credentials));
  assert.equal(verified.status, 200);
  assert.ok(verified.headers.get("set-cookie"));
  const inactive = await Promise.all([resend("192.0.2.4"), resend("192.0.2.5", "missing@example.test")]);
  for (const response of inactive) assert.deepEqual(await response.json(), { status: true });
  const alreadyVerified = await registration.handler(post("/sign-up/email", details, "192.0.2.8"));
  assert.equal(alreadyVerified.status, 200);
  assert.equal(alreadyVerified.headers.get("set-cookie"), null);
  assert.equal((await alreadyVerified.json()).user.emailVerified, false);
  assert.equal(messages.length, 3);
  assert.equal(messages[2].recipient, email);
  assert.equal(messages[2].subject, "Sign in to your FitnessTrackr account");
  assert.match(messages[2].text, /Forgot password/);
  assert.doesNotMatch(messages[2].text, /\b[0-9]{6}\b/);
  assert.equal((await registration.handler(post("/sign-up/email", details, "192.0.2.9"))).status, 200);
  assert.equal(messages.length, 3);

  const staleCode = await regularAuth.api.createVerificationOTP({ body: { email, type: "email-verification" } });
  const stale = await verify(staleCode, "192.0.2.15");
  assert.equal((await stale.json()).code, "EMAIL_ALREADY_VERIFIED");
  assert.equal(stale.headers.get("set-cookie"), null);

  const legacyEmail = "legacy-member@example.test";
  const legacySignup = await registration.handler(post("/sign-up/email", { ...details, email: legacyEmail }));
  const legacy = (await legacySignup.json()).user;
  const token = await createEmailVerificationToken(config.secret, legacyEmail, undefined, 3_600, { userId: legacy.id });
  const link = new URL("/api/auth/verify-email", baseURL);
  link.search = new URLSearchParams({ token, callbackURL: "/" }).toString();
  assert.equal((await regularAuth.handler(new Request(link))).status, 302);
  assert.equal((await regularAuth.handler(post("/sign-in/email", { email: legacyEmail, password }, "192.0.2.14"))).status, 200);
});
