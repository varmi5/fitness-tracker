import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { macroEnergy, rebalanceMacros } from "../lib/macro-targets";
import { nutritionData } from "../lib/nutrition-data";
import { dueTimes, listScheduledNotifications, processReminders, registerPush, saveReminderSettings, saveStreakReminder, scheduleCustomNotification, sendImmediateNotification, reminderSettings, unregisterPush } from "../lib/reminders";
import { loadStreaks, saveAlcoholCheckin } from "../lib/streaks";
import { processGoogleMeals } from "../lib/google-meal-worker";
import { processBackgroundGoogleMeals } from "../lib/background-work";
import { seal } from "../lib/google-health";
import * as schema from "../lib/schema";
const pg = new PGlite(); const db = drizzle(pg, { schema });
before(async () => {
  for (const file of (await readdir("migrations")).filter((name) => name.endsWith(".sql")).sort()) await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  for (const id of ["USER-A", "USER-B", "streak-user"]) await db.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date() });
});
after(() => pg.close());
test("macro rebalance keeps protein/fibre, historical plans and accounts isolated", async () => {
 const plan = rebalanceMacros({ calories: 1900, proteinG: 150, carbsG: 200, fatG: 70, fibreG: 32 });
 assert.equal(plan.proteinG,150); assert.equal(plan.fibreG,32); assert.ok(Math.abs(macroEnergy(plan)-1900)<1);
 assert.throws(()=>rebalanceMacros({...plan,proteinG:1000}));
 const a = nutritionData(db,"USER-A"); await a.setNutritionTargets({...plan,effectiveFrom:"2026-11-17"});
 assert.equal((await a.daily("2026-11-17")).macroTargets.proteinG,150);
 assert.notEqual((await a.daily("2026-11-16")).macroTargets.proteinG,150);
 assert.notEqual((await nutritionData(db,"USER-B").daily("2026-11-17")).macroTargets.proteinG,150);
});
test("push schedules respect London DST, encrypted device ownership and deduplicate delivery", async () => {
 process.env.BETTER_AUTH_SECRET=randomBytes(32).toString("hex"); process.env.VAPID_PUBLIC_KEY="synthetic"; process.env.VAPID_PRIVATE_KEY="synthetic";
 const subscription={endpoint:"https://fcm.googleapis.com/fcm/send/synthetic-device",keys:{p256dh:"a".repeat(87),auth:"a".repeat(22)}};
 await registerPush(db,"USER-A",subscription); await saveReminderSettings(db,"USER-A",{enabled:true,times:["18:30"]});
 assert.equal((await db.select().from(schema.pushSubscription))[0].credential.includes(subscription.endpoint),false);
 assert.deepEqual(dueTimes(["18:30"],new Date("2026-07-01T17:31:00Z"),"Europe/London"),["18:30"]);
 let calls=0; const send = (async (_subscription: unknown,payload?:string|Buffer|null)=>{ calls++; assert.ok(!String(payload).includes("150")); return {statusCode:201,body:"",headers:{}}; }) as Parameters<typeof processReminders>[2];
 const now=new Date("2026-11-17T18:31:00Z"); await processReminders(db,now,send); await processReminders(db,now,send); assert.equal(calls,1);
 await saveReminderSettings(db,"USER-A",{enabled:false,times:["19:00"]});
 await processReminders(db,new Date("2026-11-17T19:05:00Z"),send); assert.equal(calls,1);
 await registerPush(db,"USER-B",subscription); await unregisterPush(db,"USER-A",subscription.endpoint);
 assert.equal((await reminderSettings(db,"USER-B")).deviceCount,1); assert.equal((await reminderSettings(db,"USER-A")).deviceCount,0);
 await assert.rejects(()=>registerPush(db,"USER-B",{...subscription,endpoint:"https://127.0.0.1/private"}));
 delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
});
test("food and confirmed alcohol-free streaks respect gaps, reset on drinking and send one opt-in daily push", async () => {
  const userId = "streak-user";
  const today = "2026-07-06";
  const now = new Date(`${today}T17:31:00Z`);
  const diary = nutritionData(db, userId);
  await diary.setPreferences({ timezone: "Europe/London" });
  for (const day of ["2026-07-02", "2026-07-04", "2026-07-05"]) {
    await diary.log({ day, time: "08:00", name: "Test breakfast", category: "breakfast",
      items: [{ name: "Test meal", amount: 1, unit: "item", calories: 240 }] });
  }
  // Finished tracked days (2026-07-04, 2026-07-05) auto-count alcohol-free; unlogged gap 2026-07-03 stops the streak.
  const autoStreaks = await loadStreaks(db, userId, today, "2026-07-05");
  assert.equal(autoStreaks.foodDays, 2);
  assert.equal(autoStreaks.alcoholFreeDays, 2);
  assert.equal(autoStreaks.selectedDrink, false);
  assert.equal(autoStreaks.selectedDrinkSource, "diary-auto");
  assert.equal((await loadStreaks(db, "USER-A", today)).foodDays, 0);

  // Explicit manual check-ins remain supported for today and overrides, and future days are rejected.
  assert.equal(await saveAlcoholCheckin(db, userId, { day: "2026-07-07", drank: false }, now), null);
  await saveAlcoholCheckin(db, userId, { day: today, drank: true }, now);
  const reset = await loadStreaks(db, userId, today);
  assert.equal(reset.alcoholFreeDays, 0);
  assert.equal(reset.daysSinceDrink, 0);
  assert.equal(reset.selectedDrinkSource, "manual");
  await saveAlcoholCheckin(db, userId, { day: today, drank: false }, now);
  assert.equal((await loadStreaks(db, userId, today)).alcoholFreeDays, 3);
  assert.equal((await loadStreaks(db, "USER-A", today)).alcoholFreeDays, 0);

  const priorSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
  process.env.VAPID_PUBLIC_KEY = "synthetic";
  process.env.VAPID_PRIVATE_KEY = "synthetic";
  try {
    await registerPush(db, userId, { endpoint: "https://fcm.googleapis.com/fcm/send/streak-device", keys: { p256dh: "a".repeat(87), auth: "a".repeat(22) } });
    await saveStreakReminder(db, userId, { enabled: true, time: "18:30" });
    assert.equal((await reminderSettings(db, userId)).enabled, false);
    const payloads: { title: string; body: string; tag: string }[] = [];
    const send = (async (_device: unknown, payload?: string | Buffer | null) => {
      payloads.push(JSON.parse(String(payload)));
      return { statusCode: 201, body: "", headers: {} };
    }) as Parameters<typeof processReminders>[2];
    await processReminders(db, new Date(`${today}T17:29:00Z`), send);
    assert.equal(payloads.length, 0);
    await processReminders(db, now, send);
    await processReminders(db, now, send);
    await saveStreakReminder(db, userId, { enabled: true, time: "18:40" });
    await processReminders(db, new Date(`${today}T17:41:00Z`), send);
    assert.equal(payloads.length, 1);
    assert.match(payloads[0].body, /2 days of food logging.*3 alcohol-free days/);
    assert.equal(payloads[0].tag, `streak-reminder-${today}`);
    await saveStreakReminder(db, userId, { enabled: false, time: "18:40" });
    await processReminders(db, new Date("2026-07-07T17:41:00Z"), send);
    assert.equal(payloads.length, 1);

    const immediate = await sendImmediateNotification(db, userId, { title: "Quick ping", body: "Check protein target" }, send);
    assert.equal(immediate.sent, 1);
    assert.equal(payloads.at(-1)?.title, "Quick ping");

    await scheduleCustomNotification(db, userId, {
      title: "Evening log", body: "Finish diary", day: "2026-07-07", time: "20:00", repeat: "daily",
    }, new Date("2026-07-07T18:00:00Z"));
    await processReminders(db, new Date("2026-07-07T19:01:00Z"), send);
    assert.equal(payloads.length, 3);
    assert.equal(payloads.at(-1)?.title, "Evening log");
    // Daily schedule advances to next day after firing
    const remaining = await listScheduledNotifications(db, userId);
    assert.equal(remaining.length, 1);
    assert.ok(remaining[0].sendAt.startsWith("2026-07-08"));
  } finally {
    delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
    if (priorSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = priorSecret;
  }
});

test("Google meal retries reuse IDs, replacement confirms before cleanup and deletion queues survive local deletion", async () => {
 process.env.FITNESS_INTEGRATION_KEY=randomBytes(32).toString("hex");
 const a=nutritionData(db,"USER-A"); const b=nutritionData(db,"USER-B");
 await db.insert(schema.healthIntegration).values({userId:"USER-A",provider:"google",credential:seal({accessToken:"synthetic",refreshToken:"synthetic",expiresAt:Date.now()+3600000,scopes:["https://www.googleapis.com/auth/googlehealth.nutrition.writeonly"]},"USER-A")});
 await a.setPreferences({timezone:"Europe/London",trackingMode:"fitbit",preferredEnergySource:"google",googleTwoWaySync:true});
 const logged=await a.log({day:"2026-11-17",time:"08:00",name:"Eggs",category:"breakfast",items:[{name:"Egg",amount:1,unit:"item",calories:80}]});
 await b.log({day:"2026-11-17",time:"08:00",name:"Private",category:"breakfast",items:[{name:"Egg",amount:1,unit:"item",calories:80}]});
 assert.equal((await db.select().from(schema.googleMealSync)).length,1);
 const original=globalThis.fetch; const remote=new Map<string,unknown>(); let posts=0; let loseResponse=true;
 globalThis.fetch=(async(input: string|URL|Request,init?:RequestInit)=>{
  const url=String(input), name=url.replace("https://health.googleapis.com/v4/","");
  if(init?.method==="POST"&&url.endsWith(":batchDelete")){ for(const key of JSON.parse(String(init.body)).names) remote.delete(key); return Response.json({done:true,response:{}}); }
  if(init?.method==="POST"){posts++;const body=JSON.parse(String(init.body));assert.ok(body.name);assert.equal(url.includes("dataPointId"),false);remote.set(body.name,body);if(loseResponse){loseResponse=false;throw new Error("synthetic lost response");}return Response.json({done:true,response:{name:body.name}});}
  if(name.includes("dataPoints?")) return Response.json({dataPoints:[...remote.values()]});
  return remote.has(name)?Response.json(remote.get(name)):Response.json({}, {status:404});
 }) as typeof fetch;
 try {
  await a.setPreferences({timezone:"Europe/London",trackingMode:"manual",preferredEnergySource:"manual",googleTwoWaySync:true});
  const skippedBg = await processBackgroundGoogleMeals(db, 1);
  assert.equal(skippedBg.synced, 0);
  assert.equal(skippedBg.skippedUsers, 1);
  assert.equal(remote.size, 0);

  await a.setPreferences({timezone:"Europe/London",trackingMode:"fitbit",preferredEnergySource:"google",googleTwoWaySync:true});
  await processGoogleMeals(db,"USER-A",1); assert.equal(remote.size,1);
  await db.update(schema.googleMealSync).set({nextAttemptAt:new Date(0)}); await processGoogleMeals(db,"USER-A",1); assert.equal(posts,1);
  await a.update({id:logged.meal.id,appendItems:[{name:"Tea",amount:1,unit:"cup",calories:5}],idempotencyKey:"tea"});
  await processGoogleMeals(db,"USER-A",1);assert.equal(remote.size,1);assert.equal(posts,2);
  await a.remove(logged.meal.id,true);assert.equal((await db.select().from(schema.googleMealSync))[0].action,"delete");
  await processGoogleMeals(db,"USER-A",1);assert.equal(remote.size,0);assert.equal((await db.select().from(schema.googleMealSync)).length,0);
 } finally {globalThis.fetch=original;delete process.env.FITNESS_INTEGRATION_KEY;}
});

