import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const db = await PGlite.create();
const database = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 16 });
await database.start();
const origin = "http://localhost:3088";
const code = randomBytes(24).toString("hex");
const password = randomBytes(24).toString("hex");
const email = "owner@example.test";
const env = {
  ...process.env, FITNESS_BACKGROUND_WORKER: "false", HOSTNAME: "127.0.0.1", PORT: "3088", SIGNUP_MODE: "closed", FITNESS_PUBLIC_HOME_ENABLED: "",
  BETTER_AUTH_URL: origin, SETUP_CODE: code,
  GARMIN_PERSONAL_API_KEY: "",
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  PG_POOL_MAX: "4",
  DATABASE_URL: `postgresql://postgres:postgres@${database.getServerConn()}/postgres`,
};

const run = (script) => spawn(process.execPath, [script], { env, stdio: ["ignore", "inherit", "inherit"] });
const scratch = await mkdtemp(join(tmpdir(), "fitness-signup-"));
const verificationFile = join(scratch, "email.json");
let app;

const url = (path) => "http://127.0.0.1:3088" + path;
async function waitForSetup() {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(url("/setup")).catch(() => null);
    if (response) return response;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Fitness did not start.");
}

async function stopApp() {
  if (app?.exitCode === null && app.signalCode === null) {
    const exited = once(app, "exit");
    app.kill();
    await exited;
  }
}

try {
  for (let count = 0; count < 2; count++) {
    const [exitCode] = await once(run("scripts/migrate.mjs"), "exit");
    assert.equal(exitCode, 0, "Migrations must apply and rerun cleanly");
  }
  await cp("public", ".next/standalone/public", { recursive: true });
  await cp(".next/static", ".next/standalone/.next/static", { recursive: true });
  app = run(".next/standalone/server.js");
  const page = await waitForSetup();
  assert.equal(page?.status, 200);
  assert.match(await page.text(), /Create owner account/);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const defaultHome = await fetch(url("/"));
  assert.equal(defaultHome.headers.get("x-fitness-app-shell"), "1");
  assert.match(await defaultHome.text(), /Opening FitnessTrackr/);
  assert.equal((await fetch(url("/welcome/chatgpt-meal-log.webp"))).status, 404);
  const post = (path, data, headers = {}) => fetch(url(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, ...headers },
    body: JSON.stringify(data),
  });
  const owner = await post("/api/auth/sign-up/email", { name: "Owner", email, password }, { "X-Setup-Code": code });
  assert.equal(owner.status, 200);
  const cookie = owner.headers.getSetCookie().map((header) => header.split(";")[0]).join("; ");
  assert.ok(cookie);
  const loggedIn = await fetch(url("/"), { headers: { Cookie: cookie } });
  assert.equal(loggedIn.status, 200);
  const dashboard = await loggedIn.text();
  assert.match(dashboard, /Opening FitnessTrackr/);
  assert.doesNotMatch(dashboard, /Owner|owner@example.test/); // Generic shell contains no account data.
  assert.equal((await fetch(url("/api/bootstrap"))).status, 401);
  const bootstrapResponse = await fetch(url("/api/bootstrap"), { headers: { Cookie: cookie } });
  assert.equal(bootstrapResponse.status, 200);
  assert.match(bootstrapResponse.headers.get("cache-control"), /private.*no-store/);
  const bootstrap = await bootstrapResponse.json();
  assert.ok(bootstrap.userId);
  assert.equal(bootstrap.isOwner, true);
  assert.equal(bootstrap.garminPersonalAvailable, false);
  assert.equal((await post("/api/nutrition", { action: "sync-garmin-personal" }, { Cookie: cookie })).status, 503);
  assert.equal(bootstrap.daily.day, bootstrap.calendarToday);
  assert.equal((await fetch(url("/api/mcp-status"))).status, 401);
  assert.doesNotMatch(dashboard, /class="masthead"/);
  const result = await post("/api/tracker", {
    action: "log", data: { date: "2026-11-01", values: [{ key: "waist", value: 80 }], note: "Test" },
  }, { Cookie: cookie });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).readings[0].value, 80);
  assert.equal((await fetch(url("/api/tracker"))).status, 401);

  // Verify nutrition API endpoints and auth isolation
  assert.equal((await fetch(url("/api/nutrition"))).status, 401);
  const mealRes = await post("/api/nutrition", {
    action: "log",
    data: {
      day: "2026-11-17",
      time: "08:30",
      name: "Breakfast eggs",
      category: "breakfast",
      idempotencyKey: "smoke-breakfast-1",
      items: [{ name: "Three large eggs", amount: 180, unit: "g", calories: 257, proteinG: 22.7, carbsG: 2, fatG: 17.5, estimationMethod: "weighed" }],
    },
  }, { Cookie: cookie });
  assert.equal(mealRes.status, 200);
  const mealJson = await mealRes.json();
  assert.equal(mealJson.dailyTotals.calories, 257);
  assert.equal(mealJson.remainingCalorieAllowance, 1643);
  const mfpImport = { action: "import-myfitnesspal", rawText: "Date,Meal,Calories,Protein (g)\n2026-11-17,Lunch,600,30\n2026-10-13,Dinner,500,25" };
  assert.deepEqual(await (await post("/api/nutrition", mfpImport, { Cookie: cookie })).json(), { mealsImported: 1, daysSkipped: 1 });
  assert.deepEqual(await (await post("/api/nutrition", mfpImport, { Cookie: cookie })).json(), { mealsImported: 0, daysSkipped: 1 });
  const importedDay = await (await fetch(url("/api/nutrition?day=2026-10-13"), { headers: { Cookie: cookie } })).json();
  assert.equal(importedDay.totals.calories, 500);
  assert.equal((await fetch(url("/api/nutrition/barcode?code=bad"), { headers: { Cookie: cookie } })).status, 400);
  assert.equal((await fetch(url("/.well-known/oauth-protected-resource/mcp"))).status, 404);
  assert.equal((await fetch(url("/mcp"), { method: "POST" })).status, 404);

  const passkeys = await fetch(url("/api/auth/passkey/list-user-passkeys"), { headers: { Cookie: cookie } });
  assert.equal(passkeys.status, 200);
  assert.deepEqual(await passkeys.json(), []);
  const passkeyEndpoint = "/api/auth/passkey/generate-register-options";
  await db.query("UPDATE session SET created_at = now() - interval '2 days'");
  const staleSession = await fetch(url(passkeyEndpoint), { headers: { Cookie: cookie } });
  assert.equal(staleSession.status, 403);
  assert.equal((await staleSession.json()).code, "SESSION_NOT_FRESH");
  assert.match(await (await fetch(url("/sign-in?for=passkey"))).text(), /Sign in again to add a passkey/);
  const freshSession = await post("/api/auth/sign-in/email", { email, password });
  assert.equal(freshSession.status, 200);
  const freshCookie = freshSession.headers.getSetCookie().map((header) => header.split(";")[0]).join("; ");
  const registerOptions = await fetch(url(passkeyEndpoint), { headers: { Cookie: freshCookie } });
  assert.equal(registerOptions.status, 200);
  assert.equal((await registerOptions.json()).rp.id, "localhost");
  await db.query("UPDATE session SET created_at = now()");
  assert.equal((await post("/api/auth/sign-up/email", { name: "Other", email: "other@example.test", password }, { "X-Setup-Code": code })).status, 403);
  assert.equal((await fetch(url("/sw.js"))).status, 200);
  assert.equal((await fetch(url("/manifest.webmanifest"))).status, 200);
  console.log("Migrations, owner creation, login, tracker API, nutrition API, passkey listing and recent sign-in requirement, CSP and PWA endpoints passed.");
  await stopApp();

  // The production server uses its normal HTTP handlers, with only external
  // provider responses replaced in this isolated test process.
  app = spawn(process.execPath, [
    "--import", "./tests/mock-signup-providers.mjs", ".next/standalone/server.js",
  ], { stdio: ["ignore", "inherit", "inherit"], env: {
    ...env, SIGNUP_MODE: "open", FITNESS_PUBLIC_HOME_ENABLED: "true", RESEND_API_KEY: "local-test", EMAIL_FROM: "fitness@example.test",
    TURNSTILE_SECRET_KEY: "local-test", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "local-test",
    FITNESS_TEST_EMAIL: verificationFile, INVITE_CODE: "",
    CANNY_API_KEY: "test-canny", CANNY_FEEDBACK_BOARD_ID: "test-board", CANNY_FEEDBACK_AUTHOR_ID: "test-author",
    FEEDBACK_GITHUB_TOKEN: "test-github",
    FITNESS_INTEGRATION_KEY: randomBytes(32).toString("hex"), GOOGLE_HEALTH_ACCESS_MODE: "invite-only",
    GOOGLE_HEALTH_CLIENT_ID: "synthetic-client", GOOGLE_HEALTH_CLIENT_SECRET: "synthetic-secret",
  } });
  const signupPage = await waitForSetup();
  assert.equal(signupPage.status, 200);
  const signupHtml = await signupPage.text();
  assert.match(signupHtml, /Create your FitnessTrackr account/);
  assert.doesNotMatch(signupHtml, /name="invite"/);
  assert.match(signupPage.headers.get("content-security-policy"), /challenges\.cloudflare\.com/);
  const welcome = await fetch(url("/"));
  assert.equal(welcome.status, 200);
  assert.match(welcome.headers.get("cache-control"), /private.*no-store/);
  assert.equal(welcome.headers.get("x-fitness-app-shell"), null);
  const welcomeHtml = await welcome.text();
  assert.match(welcomeHtml, /See it in a real chat/);
  assert.match(welcomeHtml, /href="\/sign-in"/);
  assert.match(welcomeHtml, /Create an account/);
  assert.doesNotMatch(welcomeHtml, /Opening FitnessTrackr/);
  const expiredSession = await fetch(url("/"), { headers: { Cookie: "better-auth.session_token=invalid" } });
  assert.match(await expiredSession.text(), /See it in a real chat/);
  const signedInHome = await fetch(url("/"), { headers: { Cookie: cookie } });
  assert.match(await signedInHome.text(), /Opening FitnessTrackr/);
  const signIn = await fetch(url("/sign-in"));
  assert.equal(signIn.status, 200);
  assert.match(signIn.headers.get("cache-control"), /private.*no-store/);
  assert.match(await signIn.text(), /Welcome back/);
  assert.equal((await fetch(url("/welcome/chatgpt-meal-log.webp"))).status, 200);
  assert.equal((await post("/api/auth/sign-in/email", { email, password })).status, 200);

  const member = { name: "Member", email: "member@example.test", password };
  const register = (token, details = member) => post("/api/auth/sign-up/email", details,
    token ? { "X-Turnstile-Response": token } : {});
  for (const token of [undefined, "wrong-action", "wrong-host"]) {
    assert.equal((await register(token)).status, 403);
  }
  await assert.rejects(readFile(verificationFile), { code: "ENOENT" });

  const signup = await register("valid-challenge");
  assert.equal(signup.status, 200);
  const registered = (await signup.json()).user;
  assert.equal(registered.role, "member");
  assert.equal(signup.headers.get("set-cookie"), null);
  assert.equal((await register("valid-challenge", { ...member, email: "another@example.test" })).status, 403);
  assert.equal(JSON.parse(await readFile(verificationFile, "utf8")).to, member.email);
  await rm(verificationFile);
  await db.query("update verification set expires_at = now() - interval '1 minute' where id = $1",
    [`fitness:verification-email:${registered.id}`]);
  const repeatedSignup = await register("repeat-challenge");
  assert.equal(repeatedSignup.status, 200);
  assert.equal(repeatedSignup.headers.get("set-cookie"), null);

  const denied = await post("/api/auth/sign-in/email", { email: member.email, password });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, "EMAIL_NOT_VERIFIED");
  const emailPayload = JSON.parse(await readFile(verificationFile, "utf8"));
  assert.equal(emailPayload.to, member.email);
  assert.equal(emailPayload.from, "fitness@example.test");
  assert.match(emailPayload.subject, /verification code/i);
  assert.doesNotMatch(emailPayload.text, /https?:\/\//);
  const otp = emailPayload.text.match(/\b[0-9]{6}\b/)?.[0];
  assert.ok(otp);
  const verified = await post("/api/auth/email-otp/verify-email", { email: member.email, otp },
    { "cf-connecting-ip": "198.51.100.43" });
  assert.equal(verified.status, 200);
  assert.equal((await verified.json()).status, true);
  let memberCookie = verified.headers.getSetCookie().map((header) => header.split(";")[0]).join("; ");
  assert.ok(memberCookie);
  const verifiedSession = await fetch(url("/api/auth/get-session"), { headers: { Cookie: memberCookie } });
  assert.equal((await verifiedSession.json()).user.email, member.email);
  assert.equal((await post("/api/nutrition", { action: "sync-garmin-personal" }, { Cookie: memberCookie })).status, 403);
  const memberImportDay = await (await fetch(url("/api/nutrition?day=2026-10-13"), { headers: { Cookie: memberCookie } })).json();
  assert.deepEqual(memberImportDay.meals, []);
  const existingSignup = await register("already-verified-challenge");
  assert.equal(existingSignup.status, 200);
  assert.equal(existingSignup.headers.get("set-cookie"), null);
  const signInEmail = JSON.parse(await readFile(verificationFile, "utf8"));
  assert.equal(signInEmail.to, member.email);
  assert.equal(signInEmail.subject, "Sign in to your FitnessTrackr account");
  console.log("Public and repeat signup, bot challenge replay protection, and cross-device verification with a signed-in session passed with simulated providers.");

  const resetPage = await fetch(url("/reset-password"));
  assert.equal(resetPage.status, 200);
  assert.match(await resetPage.text(), /Send reset link/);
  await rm(verificationFile, { force: true });
  const resetReq = await post("/api/auth/request-password-reset", {
    email: member.email, redirectTo: `${origin}/reset-password`,
  });
  assert.equal(resetReq.status, 200);
  const resetEmail = JSON.parse(await readFile(verificationFile, "utf8"));
  assert.match(resetEmail.subject, /Reset your FitnessTrackr password/);
  const resetCallback = new URL(resetEmail.text);
  const resetCallbackRes = await fetch(url(resetCallback.pathname + resetCallback.search), { redirect: "manual" });
  assert.equal(resetCallbackRes.status, 302);
  const resetDest = new URL(resetCallbackRes.headers.get("location"), origin);
  const resetToken = resetDest.searchParams.get("token");
  assert.ok(resetToken);
  const tempPassword = `${password}-reset`;
  assert.equal((await post("/api/auth/reset-password", { token: resetToken, newPassword: tempPassword })).status, 200);
  const resetClientIp = { "cf-connecting-ip": "198.51.100.42" };
  assert.equal((await post("/api/auth/sign-in/email", { email: member.email, password }, resetClientIp)).status, 401);
  const signInAfterReset = await post("/api/auth/sign-in/email", { email: member.email, password: tempPassword }, resetClientIp);
  assert.equal(signInAfterReset.status, 200);
  const resetSessionCookie = signInAfterReset.headers.getSetCookie().map((header) => header.split(";")[0]).join("; ");
  assert.ok(resetSessionCookie);
  assert.equal((await post("/api/auth/change-password", {
    currentPassword: tempPassword, newPassword: password, revokeOtherSessions: true,
  }, { Cookie: resetSessionCookie })).status, 200);
  const reSignedIn = await post("/api/auth/sign-in/email", { email: member.email, password }, resetClientIp);
  assert.equal(reSignedIn.status, 200);
  memberCookie = reSignedIn.headers.getSetCookie().map((header) => header.split(";")[0]).join("; ");
  assert.ok(memberCookie);
  console.log("Password reset email flow and authenticated change-password passed.");
  const feedback = {
    action: "submit", id: randomUUID(), kind: "bug", title: "My workout won’t save",
    description: "A private example for the owner to review.", area: "Training", includeContext: true,
  };
  const support = (cookie) => fetch(url("/support"), { headers: cookie ? { Cookie: cookie } : {} });
  const publicSupport = await support();
  assert.match(await publicSupport.text(), /Email support/);
  assert.match(publicSupport.headers.get("cache-control"), /private.*no-store/);
  assert.equal((await post("/api/feedback", feedback)).status, 401);
  assert.equal((await post("/api/feedback", feedback, { Cookie: memberCookie, Origin: "https://elsewhere.example.test" })).status, 403);
  const memberHeaders = { Cookie: memberCookie, "User-Agent": "Mozilla/5.0 (iPhone) Safari/605.1" };
  const memberBootstrap = await fetch(url("/api/bootstrap"), { headers: memberHeaders });
  assert.equal(memberBootstrap.status, 200);
  assert.equal((await memberBootstrap.json()).isOwner, false);
  const postReport = () => post("/api/feedback", feedback, memberHeaders);
  for (const response of await Promise.all([postReport(), postReport()])) {
    assert.equal(response.status, 201);
    assert.equal((await response.json()).id, feedback.id);
  }
  assert.deepEqual((await db.query("SELECT context, area FROM feedback_report WHERE id = $1", [feedback.id])).rows,
    [{ context: "iOS / iPadOS · Safari", area: "Training" }]);
  const statusChange = { action: "status", id: feedback.id, status: "reviewing" };
  assert.equal((await post("/api/feedback", statusChange, memberHeaders)).status, 403);
  const edit = { id: feedback.id, title: "Workout save issue", summary: "Reproduce with a synthetic workout." };
  assert.equal((await post("/api/feedback", { ...edit, action: "github" }, memberHeaders)).status, 403);
  const ownerHeaders = { Cookie: cookie };
  assert.equal((await post("/api/feedback", statusChange, ownerHeaders)).status, 200);
  const signedInMember = await (await support(memberCookie)).text();
  assert.match(signedInMember, /My workout won’t save/);
  assert.match(signedInMember, /In review/);
  assert.doesNotMatch(signedInMember, /Signed in as owner|Feedback inbox|A private example|Ask AI/);
  assert.doesNotMatch(await (await support()).text(), /My workout won’t save/);
  const signedInOwner = await (await support(cookie)).text();
  assert.match(signedInOwner, /Signed in as owner/);
  assert.match(signedInOwner, /owner@example.test/);
  assert.match(signedInOwner, /A private example for the owner to review/);
  const canny = await post("/api/feedback", { ...edit, action: "canny" }, ownerHeaders);
  assert.equal(canny.status, 200);
  assert.match((await canny.json()).link, /fitness-test\.canny\.io/);
  const github = await post("/api/feedback", { ...edit, action: "github" }, ownerHeaders);
  assert.equal(github.status, 200);
  assert.deepEqual(await github.json(), { link: "https://github.com/varmi5/fitness-tracker/issues/123", assigned: true });
  const retryHandoff = await post("/api/feedback", { ...edit, action: "github", title: "Would fail if resent" }, ownerHeaders);
  assert.equal(retryHandoff.status, 200);
  assert.equal((await retryHandoff.json()).link, "https://github.com/varmi5/fitness-tracker/issues/123");
  const idea = { ...feedback, id: randomUUID(), kind: "feature" };
  assert.equal((await post("/api/feedback", idea, memberHeaders)).status, 201);
  assert.equal((await post("/api/feedback", { ...edit, id: idea.id, action: "github" }, ownerHeaders)).status, 400);
  assert.deepEqual((await db.query("SELECT context, area FROM feedback_report WHERE id = $1", [idea.id])).rows,
    [{ context: null, area: null }]);
  console.log("Private feedback, report deduplication, owner-only triage and mocked Canny/Copilot handoffs passed.");
  const googleAccessPath = "/api/integrations/google/access";
  const testerEmail = "test-fitbit@example.test";
  const getGoogleAccess = (headers, query = "") => fetch(url(googleAccessPath + query), { headers });
  const startGoogleConnect = () => fetch(url("/api/integrations/google/connect"), { headers: memberHeaders, redirect: "manual" });
  assert.equal((await getGoogleAccess({}, "?queue=1")).status, 401);
  assert.equal((await getGoogleAccess(memberHeaders, "?queue=1")).status, 403);
  const inviteAction = { action: "invite-notice" };
  assert.equal((await (await post(googleAccessPath, inviteAction, memberHeaders)).json()).show, true);
  assert.equal((await (await post(googleAccessPath, inviteAction, memberHeaders)).json()).show, false);
  assert.equal(new URL((await startGoogleConnect()).headers.get("location")).origin, origin);
  const accessApplied = await post(googleAccessPath, { action: "request", email: testerEmail }, memberHeaders);
  assert.equal(accessApplied.status, 200);
  assert.equal((await accessApplied.json()).status, "pending");
  const queueResponse = await getGoogleAccess(ownerHeaders, "?queue=1");
  assert.equal(queueResponse.status, 200);
  assert.match(queueResponse.headers.get("cache-control"), /private.*no-store/);
  const pendingGoogle = (await queueResponse.json()).requests.find((row) => row.email === testerEmail);
  assert.ok(pendingGoogle);
  assert.equal((await (await getGoogleAccess(ownerHeaders)).json()).email, null);
  assert.match(await (await support(cookie)).text(), /test-fitbit@example.test/);
  assert.doesNotMatch(await (await support(memberCookie)).text(), /Google Health early access|test-fitbit@example.test/);
  const approveGoogle = { action: "approve", revisions: [pendingGoogle.revision] };
  assert.equal((await post(googleAccessPath, approveGoogle, memberHeaders)).status, 403);
  assert.equal((await post(googleAccessPath, approveGoogle, { ...ownerHeaders, Origin: "https://elsewhere.example.test" })).status, 403);
  assert.equal((await post(googleAccessPath, approveGoogle, ownerHeaders)).status, 200);
  const approvedAccess = await (await getGoogleAccess(memberHeaders)).json();
  assert.equal(approvedAccess.status, "approved");
  assert.equal(approvedAccess.email, testerEmail);
  const googleConsentUrl = new URL((await startGoogleConnect()).headers.get("location"));
  assert.equal(googleConsentUrl.origin, "https://accounts.google.com");
  assert.equal(googleConsentUrl.searchParams.get("login_hint"), testerEmail);
  console.log("Google Health one-time invite, owner-only queue, private approval and OAuth start gate passed.");

  await stopApp();

  // Simulate the old production resource policy; startup must merge the fixed scopes.
  await db.query(`INSERT INTO "oauthResource" (id, name, identifier, "allowedScopes") VALUES ('old-resource', 'Legacy MCP', $1, $2)`, [`${origin}/mcp`, ["fitness:read", "fitness:write"]]);
  app = spawn(process.execPath, [".next/standalone/server.js"], {
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...env, FITNESS_MCP_ENABLED: "true", GOOGLE_HEALTH_ACCESS_MODE: "",
      FITNESS_INTEGRATION_KEY: randomBytes(32).toString("hex"),
      GOOGLE_HEALTH_CLIENT_ID: "synthetic-client", GOOGLE_HEALTH_CLIENT_SECRET: "synthetic-secret",
    },
  });
  await waitForSetup();
  const publicGoogle = await (await getGoogleAccess(ownerHeaders)).json();
  assert.equal(publicGoogle.mode, "public");
  assert.equal(publicGoogle.status, null);
  const publicConnect = await fetch(url("/api/integrations/google/connect"), { headers: ownerHeaders, redirect: "manual" });
  const publicConsent = new URL(publicConnect.headers.get("location"));
  assert.equal(publicConsent.origin, "https://accounts.google.com");
  assert.equal(publicConsent.searchParams.get("login_hint"), null);
  assert.equal((await (await getGoogleAccess(ownerHeaders, "?queue=1")).json()).requests.length, 0);
  assert.doesNotMatch(await (await support(cookie)).text(), /test-fitbit@example.test|Mark added to Google/);
  assert.equal((await post(googleAccessPath, { action: "request", email: testerEmail }, ownerHeaders)).status, 409);
  assert.equal((await post(googleAccessPath, approveGoogle, ownerHeaders)).status, 409);
  assert.equal((await (await post(googleAccessPath, inviteAction, ownerHeaders)).json()).show, false);

  const prm = await fetch(url("/.well-known/oauth-protected-resource/mcp"));
  assert.equal(prm.status, 200);
  const prmJson = await prm.json();
  assert.equal(prmJson.resource, `${origin}/mcp`);
  const asMeta = await fetch(url("/.well-known/oauth-authorization-server"));
  assert.equal(asMeta.status, 200);
  const asJson = await asMeta.json();
  assert.ok(asJson.registration_endpoint);
  const mcpChallenge = await fetch(url("/mcp"), { method: "POST" });
  assert.equal(mcpChallenge.status, 401);
  assert.match(mcpChallenge.headers.get("www-authenticate") ?? "", /resource_metadata="/);
  console.log("MCP OAuth discovery metadata and Bearer challenge passed.");

  const missingToken = await fetch(url("/mcp"));
  assert.match(missingToken.headers.get("www-authenticate"), /scope="fitness:read fitness:write offline_access"/);
  assert.equal(missingToken.headers.get("www-authenticate").includes("fitness:settings:write"), false);
  const expiredToken = await fetch(url("/mcp"), {headers:{Authorization:"Bearer invalid-synthetic-token"}});
  assert.match(expiredToken.headers.get("www-authenticate"), /error="invalid_token"/);
  const packagedAuth = JSON.parse(await readFile("plugins/mcp-logger/mcp.json", "utf8")).mcpServers["mcp-logger"].extensions["com.openai"].auth;
  assert.deepEqual(packagedAuth.baseScopes, ["fitness:read", "fitness:write", "offline_access"]);

  const callback = "http://127.0.0.1:3089/callback";
  const verifier = randomBytes(32).toString("base64url");
  const registration = await post("/api/auth/oauth2/register", {
    client_name: "FitnessTrackr smoke test", application_type: "native", redirect_uris: [callback],
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    token_endpoint_auth_method: "none", scope: "fitness:read fitness:write offline_access",
  });
  if (!registration.ok) { const err = await registration.json(); throw new Error(`OAuth registration failed (${registration.status}): ${err.error ?? ""} ${err.error_description ?? err.message ?? ""}`); }
  const client = await registration.json();
  const authorization = new URL(asJson.authorization_endpoint);
  authorization.search = new URLSearchParams({ client_id: client.client_id, response_type: "code",
    redirect_uri: callback, scope: "fitness:read fitness:write offline_access", state: "synthetic-smoke-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    resource: `${origin}/mcp` }).toString();
  const consentRedirect = await fetch(url(authorization.pathname + authorization.search), { headers: { Cookie: cookie }, redirect: "manual" });
  const redirectBody = consentRedirect.status === 200 ? await consentRedirect.json() : null;
  const nextUrl = consentRedirect.headers.get("location") ?? redirectBody?.url;
  assert.ok(nextUrl, `OAuth authorization must redirect to consent (${consentRedirect.status})`);
  const consentUrl = new URL(nextUrl, origin);
  assert.equal(consentUrl.pathname, "/oauth/consent");
  const consent = await post("/api/auth/oauth2/consent", { accept: true, oauth_query: consentUrl.search.slice(1) }, { Cookie: cookie });
  assert.ok(consent.ok, "OAuth consent must succeed");
  const consentResult = await consent.json();
  const authorized = new URL(consentResult.url);
  assert.equal(authorized.origin, new URL(callback).origin);
  const tokenResponse = await fetch(url(new URL(asJson.token_endpoint).pathname), {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: authorized.searchParams.get("code"),
      client_id: client.client_id, redirect_uri: callback, code_verifier: verifier, resource: `${origin}/mcp` }),
  });
  assert.ok(tokenResponse.ok, "OAuth token exchange must succeed");
  const grant = await tokenResponse.json();
  assert.ok(grant.access_token);
  assert.ok(grant.refresh_token, "Offline access must issue a refresh token");
  async function assertRefreshLifetime() {
    const { rows } = await db.query(
      `SELECT extract(epoch FROM ("expiresAt" - "createdAt"))::integer AS lifetime
       FROM "oauthRefreshToken"
       WHERE "clientId" = $1 AND revoked IS NULL
       ORDER BY "createdAt" DESC LIMIT 1`,
      [client.client_id],
    );
    assert.equal(rows[0]?.lifetime, 90 * 86400, "Refresh tokens must be valid for 90 days");
  }
  await assertRefreshLifetime();
  for (let refresh = 0; refresh < 2; refresh++) {
    const previousRefreshToken = grant.refresh_token;
    const renewed = await fetch(url(new URL(asJson.token_endpoint).pathname), {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: grant.refresh_token,
        client_id: client.client_id, resource: `${origin}/mcp` }),
    });
    assert.ok(renewed.ok, `Refresh ${refresh + 1} must succeed (${renewed.status})`);
    const result = await renewed.json();
    assert.ok(result.refresh_token, `Refresh ${refresh + 1} must retain offline access for the next refresh`);
    const retry = await fetch(url(new URL(asJson.token_endpoint).pathname), {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: previousRefreshToken,
        client_id: client.client_id, resource: `${origin}/mcp` }),
    });
    assert.ok(retry.ok, "Immediate refresh retry must not invalidate the connection");
    assert.equal((await retry.json()).refresh_token, result.refresh_token);
    Object.assign(grant, result);
    await assertRefreshLifetime();
  }

  const mcpCall = async (method, params) => {
    const response = await post("/mcp", { jsonrpc: "2.0", id: 1, method, params }, {
      Authorization: `Bearer ${grant.access_token}`, Accept: "application/json, text/event-stream",
    });
    assert.equal(response.status, 200, "Authenticated MCP HTTP calls must succeed");
    const result = await response.json();
    assert.equal(result.error, undefined);
    return result.result;
  };
  await mcpCall("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });
  const listed = await mcpCall("tools/list", {});
  assert.equal(listed.tools.length, 30);
  for (const name of ["list_favourite_foods", "add_favourite_food", "remove_favourite_food", "update_saved_food", "save_food_alias", "attach_meal_photo", "delete_meal_photo"]) {
    assert.ok(listed.tools.some((tool) => tool.name === name), `MCP must advertise ${name}`);
  }
  const dailyLog = await mcpCall("tools/call", { name: "get_daily_log", arguments: { day: "2026-11-17" } });
  assert.equal(dailyLog.isError, false);
  assert.equal(JSON.parse(dailyLog.content[0].text).totals.calories, 257);

  // User-scoped /api/nutrition?sync=1 token must reflect owner's MCP writes without affecting other users
  assert.equal((await fetch(url("/api/nutrition?sync=1"))).status, 401);
  assert.equal((await fetch(url("/api/integrations/google/push"))).status, 401);
  const googleStateResponse = await fetch(url("/api/integrations/google/push"), { headers: { Cookie: cookie } });
  assert.equal(googleStateResponse.status, 200);
  assert.match(googleStateResponse.headers.get("cache-control"), /private, no-store/);
  assert.equal((await googleStateResponse.json()).status.mealSync.verified, 0);
  const ownerSyncBefore = await (await fetch(url("/api/nutrition?sync=1"), { headers: { Cookie: cookie } })).json();
  const memberSyncBefore = await (await fetch(url("/api/nutrition?sync=1"), { headers: { Cookie: memberCookie } })).json();
  assert.ok(ownerSyncBefore.token && memberSyncBefore.token);
  assert.notEqual(ownerSyncBefore.token, memberSyncBefore.token);
  const mcpLogged = await mcpCall("tools/call", {
    name: "log_meal",
    arguments: {
      day: "2026-11-17",
      time: "19:10",
      name: "ChatGPT dinner bowl",
      category: "dinner",
      idempotencyKey: "smoke-mcp-sync-1",
      items: [{ name: "Chicken", amount: 150, unit: "g", calories: 250, proteinG: 45, carbsG: 0, fatG: 6, estimationMethod: "weighed" }],
    },
  });
  assert.equal(mcpLogged.isError, false);
  const ownerSyncAfter = await (await fetch(url("/api/nutrition?sync=1"), { headers: { Cookie: cookie } })).json();
  const memberSyncAfter = await (await fetch(url("/api/nutrition?sync=1"), { headers: { Cookie: memberCookie } })).json();
  assert.notEqual(ownerSyncAfter.token, ownerSyncBefore.token);
  assert.equal(memberSyncAfter.token, memberSyncBefore.token);
  console.log("OAuth registration, PKCE, consent, token exchange, authenticated HTTP MCP tools, and user-scoped sync token passed.");

  async function callFoodTool(name, args) {
    const result = await mcpCall("tools/call", { name, arguments: args });
    assert.equal(result.isError, false, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  const favourite = await callFoodTool("add_favourite_food", { catalogueId: "cofid:12-940", confirmation: "ADD" });
  const savedFoodId = favourite.food.savedFoodId;
  assert.equal(favourite.food.isFavourite, true);
  assert.equal((await callFoodTool("add_favourite_food", { catalogueId: "cofid:12-940", confirmation: "ADD" })).food.savedFoodId, savedFoodId);
  async function webFavourites(session) {
    const response = await fetch(url("/api/foods?view=favourites"), { headers: { Cookie: session } });
    assert.equal(response.status, 200);
    return (await response.json()).results;
  }
  assert.ok((await webFavourites(cookie)).some((food) => food.savedFoodId === savedFoodId));
  assert.ok((await webFavourites(memberCookie)).every((food) => food.savedFoodId !== savedFoodId));
  await callFoodTool("save_food_alias", { savedFoodId, alias: "My egg alias", confirmation: "SAVE" });
  assert.equal((await callFoodTool("search_foods", { query: "My egg alias" })).results[0].savedFoodId, savedFoodId);
  await callFoodTool("update_saved_food", { savedFoodId, changes: { calories: 150 }, confirmation: "UPDATE" });
  assert.equal((await callFoodTool("list_favourite_foods", { query: "My egg alias" })).foods[0].food.calories, 150);
  await callFoodTool("remove_favourite_food", { savedFoodId, confirmation: "REMOVE" });
  assert.equal((await webFavourites(cookie)).some((food) => food.savedFoodId === savedFoodId), false);
  const webStar = await post("/api/foods", { action: "favourite", id: savedFoodId, isFavourite: true }, { Cookie: cookie });
  assert.equal(webStar.status, 200);
  assert.ok((await callFoodTool("list_favourite_foods", {})).foods.some((food) => food.savedFoodId === savedFoodId));
  console.log("MCP and app share favourites, aliases and explicit saved food updates without crossing account boundaries.");

  const drinkDay = "2026-11-13";
  const movedDay = "2026-11-14";
  async function readStreak(day, session = cookie) {
    const result = await fetch(url(`/api/streaks?day=${day}`), { headers: { Cookie: session } });
    assert.equal(result.status, 200);
    return result.json();
  }
  async function writeMcpMeal(name, args) {
    const result = await mcpCall("tools/call", { name, arguments: args });
    assert.equal(result.isError, false, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  const confirmed = await post("/api/streaks", { day: drinkDay, drank: false }, { Cookie: cookie });
  assert.equal(confirmed.status, 200);
  const first = await writeMcpMeal("log_meal", {
    day: drinkDay, time: "19:00", name: "Drinks with dinner", category: "drinks",
    idempotencyKey: "smoke-alcohol-free",
    items: ["Heineken 0.0% lager", "Ginger beer", "Red wine sauce", "Virgin mojito", "Pint of milk"].map((name) => ({ name })),
  });
  assert.equal(first.alcoholLogged, false);
  assert.equal((await readStreak(drinkDay)).selectedDrink, false);

  const append = { id: first.meal.id, appendItems: [{ name: "Guinness stout" }, { name: "Glass of red wine" }], idempotencyKey: "smoke-alcohol-append" };
  assert.equal((await writeMcpMeal("update_meal", append)).alcoholLogged, true);
  assert.equal((await writeMcpMeal("update_meal", append)).meal.items.length, 7);
  const drank = await readStreak(drinkDay);
  assert.equal(drank.lastDrink, drinkDay);
  assert.equal(drank.selectedDrink, true);
  assert.equal(drank.selectedDrinkFromDiary, true);
  assert.equal((await readStreak(drinkDay, memberCookie)).selectedDrink, null);

  const second = await writeMcpMeal("log_meal", {
    day: movedDay, time: "18:00", name: "A pint", category: "drinks",
    items: [{ name: "A pint", calories: 190 }],
  });
  assert.equal(second.alcoholLogged, true);
  assert.equal((await readStreak(movedDay)).selectedDrink, true);

  await writeMcpMeal("update_meal", { id: first.meal.id, day: movedDay });
  assert.equal((await readStreak(drinkDay)).selectedDrink, false);
  assert.equal((await readStreak(movedDay)).selectedDrink, true);
  await writeMcpMeal("delete_meal", { id: first.meal.id, confirmation: "DELETE" });
  assert.equal((await readStreak(movedDay)).selectedDrink, true);
  await writeMcpMeal("delete_meal", { id: second.meal.id, confirmation: "DELETE" });
  assert.equal((await readStreak(movedDay)).selectedDrink, null);
  assert.equal((await readStreak(drinkDay)).selectedDrink, false);
  console.log("MCP drinks update alcohol check-ins by diary date, skip alcohol-free and cooking items, and follow edits and deletion.");
} finally {
  await stopApp();
  await database.stop();
  await db.close();
  await rm(scratch, { recursive: true, force: true });
}
