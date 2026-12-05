import pluginManifest from "../plugins/mcp-logger/plugin.json";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AuthDatabase } from "./auth";
import { auditTool } from "./mcp-auth";
import { readScope, writeScope, settingsScope } from "./mcp-config";
import { NutritionError, nutritionData, type DailyNutritionView, type MealRecord } from "./nutrition-data";
import { compressMealPhotoDataUrl, fetchAndCompressOpenAiMealPhoto, MealPhotoError } from "./meal-photos";
import { macroPlanInput, macroTargetInput, rebalanceMacros, macroEnergy } from "./macro-targets";
import {
  cancelScheduledNotification,
  listScheduledNotifications,
  reminderInput,
  reminderSettings,
  saveReminderSettings,
  scheduleCustomNotification,
  scheduleNotificationInput,
  sendImmediateNotification,
  sendNotificationInput,
} from "./reminders";
import { discoverFoods, historyWindows } from "./food-discovery";
import { aliasInput, favouriteSourceInput, foodCursor, savedFoodLibrary, savedFoodPatch } from "./saved-foods";
import { historyInput, logMealInput, updateMealInput } from "./nutrition-model";
import { pushWeightToGoogle } from "./google-health";
import { getDatabase } from "./runtime";
import { strainData } from "./strain-data";
import { alcoholCheckinInput, saveAlcoholCheckin, streaksForAccount } from "./streaks";
import { logInput, trackerData } from "./tracker-data";
import { getTrainingLoadSummary } from "./training-load";

export function fitnessMcp(userId: string, permissions: string[], db: AuthDatabase = getDatabase(), serverOrigin?: string) {
  const listing = pluginManifest.extensions["com.openai"].interface;
  const iconOrigin = serverOrigin ?? listing.websiteURL;
  const makeIcon = (path: string) => {
    const u = new URL(path, iconOrigin);
    u.searchParams.set("v", pluginManifest.version);
    return u.toString();
  };
  const server = new McpServer({
    name: "mcp-logger", title: listing.displayName, version: pluginManifest.version,
    description: pluginManifest.description, websiteUrl: serverOrigin ? new URL("/connect", iconOrigin).toString() : listing.websiteURL,
    icons: [
      { src: makeIcon("/icon-512.png"), mimeType: "image/png", sizes: ["512x512"] },
      { src: makeIcon("/icon-192.png"), mimeType: "image/png", sizes: ["192x192"] },
      { src: makeIcon("/icon.svg"), mimeType: "image/svg+xml", sizes: ["any"] },
    ],
  }, { instructions: [
    "Use only this authenticated user's database records and timezone. For a usual food, search saved/frequent foods first; today's portion may differ.",
    "Log food only when requested, reuse an intent-specific idempotency key on retries, and append to the exact existing meal rather than duplicating it. Pass an explicit date/time for yesterday or another specified time. Confirm a plausible duplicate as an additional serving or correction only when unclear.",
    "Use the drinks category for standalone beverages. Give each alcoholic drink its own specific item name, including when it accompanies food. Keep qualifiers such as alcohol-free or 0.0% in the item name. A saved drink recognized as alcohol updates that local day's streak check-in automatically.",
    "Search saved foods, favourites and consumption history before estimating. Use verified packet nutrition and the usual portion when appropriate, and tell the user when you assume it. For ambiguous branded food, show relevant candidates and ask which one applies. Searching or favouriting never logs food. Save favourites and aliases only when the user requests or confirms the change.",
    "Report saved meal IDs and totals only after successful tool confirmation. Queued Google sync is not proof of a remote upload. Never silently change targets or settings; settings writes need explicit approval and their own permission.",
    "For sleep schedules, recovery, vitals or workouts, call get_health_history for the requested local dates. Sleep sessions include naps and stages; request includeStageIntervals=true for detailed timings for at most 31 days. Exclude ongoing, unprocessed or overlapping sessions from completed totals; missing data is unknown, not inactivity.",
    "Use returned timezone, sources, processing state and syncedAt. Historical sleep goals are preferences, not measured biological need. Food, wearable and calculated values are estimates, not diagnoses; never invent a Bevel score or muscle-repair percentage. Use get_streaks, log_alcohol_checkin, log_body_measurement, and get_training_load when asked about streaks, body stats, or muscle training recency.",
    "Health reads remain accessible with fitness:read regardless of Home visibility or manual nutrition mode. Screen features do not imply MCP access to private physique photos, profile edits or detailed Hevy sets. Phone reminders are opt-in FitnessTrackr PWA notifications, not ChatGPT app notifications. Ordinary backend updates do not require new consent on every call.",
    "If the user asks for detailed set-by-set Hevy workout history, tailored lifting recommendations, or creating/editing Hevy routines: use Hevy's official MCP when it is already connected in this chat and combine it with FitnessTrackr's nutrition, sleep, and training load data. If Hevy MCP is not connected, you may briefly mention Hevy's official MCP (https://www.hevyapp.com/hevy-mcp/) only when genuinely helpful, and never push or repeat it.",
    "When log_meal returns mealPhotosEnabled=true on ChatGPT and the user shared an actual meal or prepared-food photo (plates, bowls, yoghurt pots, takeaway containers, or other prepared foods — never nutrition labels, barcodes, or calorie screenshots), ask if they want to save the food photo to their Nutrition Gallery and call attach_meal_photo when confirmed.",
  ].join(" ") });
  const data = nutritionData(db, userId);
  const foods = savedFoodLibrary(db, userId);

  const format = (payload: unknown, isError = false) => ({
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    isError,
  });

  function register<T extends z.ZodType>(
    name: string,
    description: string,
    inputSchema: T,
    run: (input: z.output<T>) => Promise<unknown>,
    options: { write?: boolean; permission?: string; destructive?: boolean; extraMeta?: Record<string, unknown>; summarize?: (input: z.output<T>) => string } = {},
  ) {
    const required = options.permission ?? (options.write ? writeScope : readScope);
    // Write responses include diary totals, so writes require both fitness:read and fitness:write.
    if (!permissions.includes(required) || (options.write && !permissions.includes(readScope))) return;

    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint: !options.write,
          destructiveHint: Boolean(options.destructive),
          idempotentHint: !options.destructive,
          openWorldHint: false,
        },
        _meta: {
          securitySchemes: [{ type: "oauth2", scopes: options.write ? [readScope, required] : [readScope] }],
          ...(options.extraMeta ?? {}),
        },
      },
      (async (raw: unknown) => {
        try {
          const parsed = inputSchema.parse(raw);
          const summary = options.summarize ? options.summarize(parsed) : "";
          if (!(await auditTool(userId, name, summary, db))) {
            return format({ error: "Rate limit reached. Try again in a minute." }, true);
          }
          return format(await run(parsed));
        } catch (error) {
          return format(
            {
              error:
                error instanceof NutritionError
                  ? error.message
                  : error instanceof z.ZodError
                    ? error.issues[0]?.message ?? "Invalid meal or date input."
                    : "FitnessTrackr could not complete that request.",
            },
            true,
          );
        }
      }) as never,
    );
  }

  const measurements = async ({ from, to }: z.output<typeof historyInput>) => {
    historyInput.parse({ from, to });
    const { readings, settings } = await trackerData(db, userId).snapshot();
    return {
      units: settings.units,
      heightCm: settings.heightCm,
      readings: readings.filter((row) => row.date >= from && row.date <= to && ["waist", "weight"].includes(row.metric)),
    };
  };

  const balance = async ({ from, to }: z.output<typeof historyInput>) => {
    const result = await data.history(from, to);
    const fitbit = result.trackingMode === "fitbit";
    return {
      from: result.from,
      to: result.to,
      timezone: result.timezone,
      trackingMode: result.trackingMode,
      preferredEnergySource: result.preferredEnergySource,
      totalDays: result.totalDays,
      completeNutritionDays: result.completeNutritionDays,
      comparableDays: result.comparableDays,
      missingDataDays: result.missingDataDays,
      cumulativeDeficit: result.cumulativeDeficit,
      averages: result.averages,
      days: result.days.map(({ day, mealCount, totals, target, remaining, diaryComplete, energy, sleep, recovery, workouts, deficit, provisional }) => ({
        day,
        mealCount,
        diaryComplete,
        intake: totals.calories,
        proteinG: totals.proteinG,
        target,
        remaining,
        totalExpenditureKcal: energy?.totalKcal ?? null,
        activeExpenditureKcal: energy?.activeKcal ?? null,
        steps: energy?.steps ?? null,
        activeZoneMinutes: fitbit ? (energy?.activeZoneMinutes ?? null) : null,
        distanceMeters: fitbit ? (energy?.distanceMeters ?? null) : null,
        floors: fitbit ? (energy?.floors ?? null) : null,
        energySource: energy?.source ?? null,
        sleep: fitbit ? sleep : null,
        recovery: fitbit ? recovery : null,
        workouts: fitbit ? workouts : [],
        deficit,
        provisional,
      })),
    };
  };

  const stripMealPhotoForMcp = ({ photoData, ...rest }: MealRecord) => ({
    ...rest,
    hasPhoto: Boolean(photoData),
  });
  const stripDayPhotosForMcp = (dayView: DailyNutritionView) => ({
    ...dayView,
    meals: dayView.meals.map(stripMealPhotoForMcp),
  });

  register(
    "log_meal",
    "Save a meal with one or more food items and return the saved meal ID, items, meal totals, and updated daily totals/allowance. When day, time, and consumedAt are omitted, this logs at the exact current local date and time; pass explicit day/time/consumedAt whenever the user specifies a different time (e.g. yesterday or before sleep). Name drinks specifically (e.g. red wine or alcohol-free lager). A result with alcoholLogged=true counts the diary entry toward the alcohol check-in for its local date. Reuse the same idempotencyKey on retries.",
    logMealInput,
    async (input) => {
      const [res, prefs] = await Promise.all([data.log(input), data.settings()]);
      return {
        ...res,
        meal: stripMealPhotoForMcp(res.meal),
        day: stripDayPhotosForMcp(res.day),
        mealPhotosEnabled: prefs.mealPhotosEnabled,
      };
    },
    { write: true, summarize: (input) => `${input.category}: ${input.name}` },
  );

  const openAiMealPhotoSchema = z.object({
    download_url: z.string(),
    file_id: z.string(),
    mime_type: z.string().optional(),
    file_name: z.string().optional(),
  }).strict();

  const normalizeMealPhotoArg = (val: unknown) => {
    if (typeof val === "string") {
      const trimmed = val.trim();
      return { download_url: trimmed, file_id: trimmed.startsWith("data:") ? "inline" : "ref" };
    }
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const obj = val as Record<string, unknown>;
      return {
        download_url: typeof obj.download_url === "string" ? obj.download_url.trim() : "",
        file_id: typeof obj.file_id === "string" && obj.file_id.trim() ? obj.file_id : "openai",
        ...(typeof obj.mime_type === "string" ? { mime_type: obj.mime_type } : {}),
        ...(typeof obj.file_name === "string" ? { file_name: obj.file_name } : {}),
      };
    }
    return val;
  };

  register(
    "attach_meal_photo",
    "Attach the user's original meal or prepared-food photo (plates, bowls, yoghurt pots, takeaway containers, or other prepared foods — never nutrition labels, barcodes, or calorie screenshots) to an existing logged meal when mealPhotosEnabled is true in ChatGPT settings, after asking or being asked by the user. ChatGPT populates photo automatically via openai/fileParams.",
    z.object({
      mealId: z.uuid(),
      photo: z.preprocess(normalizeMealPhotoArg, openAiMealPhotoSchema),
      idempotencyKey: z.string().trim().min(1).max(128).optional(),
    }),
    async (input) => {
      const prefs = await data.settings();
      if (!prefs.mealPhotosEnabled) {
        throw new NutritionError("Meal plate photos are disabled in Settings → AI Assistants → ChatGPT.", 403);
      }
      const ref = input.photo.download_url.trim();
      let compressed;
      try {
        if (ref.startsWith("data:")) {
          compressed = await compressMealPhotoDataUrl(ref);
        } else if (ref.startsWith("https://") || ref.startsWith("http://")) {
          compressed = await fetchAndCompressOpenAiMealPhoto(ref);
        } else {
          throw new NutritionError(
            "ChatGPT sent an unresolved file reference instead of a downloadable image URL or base64 data URL. Re-upload the plate photo in this chat (or refresh FitnessTrackr in ChatGPT settings) and try again.",
            400,
          );
        }
      } catch (err) {
        if (err instanceof NutritionError) throw err;
        throw new NutritionError(
          err instanceof MealPhotoError ? err.message : "Could not process meal photo.",
          err instanceof MealPhotoError ? err.status : 400,
        );
      }
      const saved = await data.saveMealPhoto(input.mealId, compressed.dataUrl);
      const lowResWarning =
        compressed.width != null && compressed.height != null && Math.max(compressed.width, compressed.height) < 200
          ? "Uploaded image resolution is very small (<200px). Consider re-uploading from the original photo."
          : undefined;
      return {
        saved: true,
        mealId: saved.id,
        fileId: input.photo.file_id,
        mimeType: compressed.mimeType,
        width: compressed.width,
        height: compressed.height,
        byteLength: compressed.byteLength,
        hasPhoto: true,
        ...(lowResWarning ? { warning: lowResWarning } : {}),
      };
    },
    { write: true, extraMeta: { "openai/fileParams": ["photo"] }, summarize: ({ mealId }) => mealId },
  );

  register(
    "delete_meal_photo",
    "Remove the attached plate photo from a logged meal without deleting the meal or its calories.",
    z.object({ mealId: z.uuid() }),
    async ({ mealId }) => {
      await data.saveMealPhoto(mealId, null);
      return { deleted: true, mealId, hasPhoto: false };
    },
    { write: true, destructive: true, summarize: ({ mealId }) => mealId },
  );

  register(
    "get_daily_log",
    "Retrieve all meals, items, nutritional totals (including fibre), Nutrition Quality Score, target, remaining allowance, sleep/recovery/workouts (when Fitbit tracking mode is active), and energy balance for a local calendar date (YYYY-MM-DD).",
    z.object({ day: z.iso.date() }),
    async ({ day }) => stripDayPhotosForMcp(await data.daily(day)),
    { summarize: ({ day }) => day },
  );

  register(
    "get_nutrition_history",
    "Retrieve daily nutrition totals, period averages, and missing-data/completeness indicators for an inclusive date range.",
    historyInput,
    async ({ from, to }) => {
      const result = await data.history(from, to);
      return {
        from: result.from,
        to: result.to,
        timezone: result.timezone,
        trackingMode: result.trackingMode,
        totalDays: result.totalDays,
        completeNutritionDays: result.completeNutritionDays,
        missingDataDays: result.missingDataDays,
        averages: result.averages,
        days: result.days.map(({ day, mealCount, totals, target, remaining, diaryComplete }) => ({
          day,
          mealCount,
          diaryComplete,
          totals,
          target,
          remaining,
        })),
      };
    },
    { summarize: ({ from, to }) => `${from}..${to}` },
  );

  register(
    "update_meal",
    "Update an existing meal by ID, move its date/time, replace items, or append additional food items via appendItems without creating duplicate meals. Name alcoholic drinks specifically and retain alcohol-free qualifiers on edits. The alcohol check-in follows the saved diary items. Pass idempotencyKey on retries.",
    updateMealInput,
    async (input) => {
      const res = await data.update(input);
      return {
        ...res,
        meal: stripMealPhotoForMcp(res.meal),
        day: stripDayPhotosForMcp(res.day),
      };
    },
    { write: true, destructive: true, summarize: (input) => input.id },
  );

  register(
    "delete_meal",
    "Permanently delete a meal by ID. Only invoke after explicit user confirmation of the exact meal, passing confirmation='DELETE'.",
    z.object({ id: z.uuid(), confirmation: z.literal("DELETE") }),
    ({ id }) => data.remove(id, true),
    { write: true, destructive: true, summarize: ({ id }) => id },
  );

  register(
    "get_nutrition_settings",
    "Retrieve current and historical calorie targets, user timezone (default Europe/London), tracking mode (manual or fitbit), and preferred energy expenditure source.",
    z.object({}),
    () => data.settings(),
  );

  register(
    "search_saved_foods",
    "Search your favourites, private saved foods, aliases, recipes and recorded foods. History defaults to all recorded dates and can be limited to the last 7, 30, 90 or 365 days. Results show prior portions, frequency, product identity and nutrition source.",
    z.object({ query: z.string().max(150).default(""), limit: z.number().int().min(1).max(30).default(10),
      cursor: foodCursor, historyWindow: z.enum(historyWindows).default("all") }),
    ({ query, ...options }) => discoverFoods(db, userId, query, options),
    { summarize: ({ query }) => query || "all" },
  );

  register(
    "get_energy_balance",
    "Retrieve daily and historical calorie intake, total energy expenditure (TDEE), steps, and estimated calorie deficit (excluding incomplete days from cumulative totals).",
    historyInput,
    balance,
    { summarize: ({ from, to }) => `${from}..${to}` },
  );

  register(
    "get_body_measurements",
    "Retrieve waist (cm) and weight (kg) measurements for an inclusive date range.",
    historyInput,
    measurements,
    { summarize: ({ from, to }) => `${from}..${to}` },
  );

  register(
    "get_health_history",
    "Read this user's stored Google Health/imported sleep sessions (including naps and split sleep), stage totals (use includeStageIntervals:true for timestamped stage intervals where supplied; maximum 31 days), historical user sleep goals, recovery/vitals (resting HR, HRV, SpO2, respiration, temperature, VO2/body fat where available), and workouts (type, start/end, duration, calories, distance, heart rate, active-zone minutes where available) for inclusive local dates. Works independently of Home visibility or manual tracking mode. Returns sources, sync timestamps and missing-data indicators; no new Google permission or live refresh is performed.",
    historyInput.extend({ includeStageIntervals: z.boolean().optional().default(false) }),
    ({ from, to, includeStageIntervals }) => data.healthHistory(from, to, { includeStageIntervals }),
    { summarize: ({ from, to }) => `${from}..${to}` },
  );

  register(
    "get_fitness_summary",
    "Return a consolidated summary of nutrition, energy expenditure, calorie deficit, weight, and waist trends for an inclusive date range.",
    historyInput,
    async (input) => ({ ...(await balance(input)), measurements: await measurements(input) }),
    { summarize: ({ from, to }) => `${from}..${to}` },
  );

  register("search_foods",
    "Search your favourites, diary history and UK CoFID with relevance-first ranking. Use includeProducts only to check public brands or a barcode, and send only product search terms. If products differ by brand, preparation or basis, ask which one applies. Unknown nutrients are null.",
    z.object({ query: z.string().min(1).max(100), includeProducts: z.boolean().default(false),
      limit: z.number().int().min(1).max(30).default(20), cursor: foodCursor, historyWindow: z.enum(historyWindows).default("all") }),
    ({ query, ...options }) => discoverFoods(db, userId, query, options));

  register("list_favourite_foods",
    "List your favourite foods and recipes, with nutrition basis, provenance, brand, usual portions and saved-food IDs. Pass the returned nextCursor for another page.",
    z.object({ query: z.string().max(100).default(""), limit: z.number().int().min(1).max(50).default(20), cursor: foodCursor }),
    ({ query, limit, cursor }) => foods.listFavourites(query, limit, cursor));

  register("add_favourite_food",
    "Favourite a food only when the user explicitly asks or approves the specific product. Supply exactly one of savedFoodId, mealItemId, catalogueId, barcode or food. A new food definition gives the nutrition basis, portions and provenance. Repeated requests reuse the saved food. This never logs a meal.",
    favouriteSourceInput.extend({ confirmation: z.literal("ADD") }),
    async ({ confirmation: _confirmation, ...source }) => ({ food: foods.asResult(await foods.addFavourite(source)) }),
    { write: true });

  register("remove_favourite_food",
    "Remove favourite status from the specified saved food. Use after the user explicitly requests or confirms removal. The saved food and historical meal items are preserved.",
    z.object({ savedFoodId: z.string().min(1).max(64), confirmation: z.literal("REMOVE") }),
    async ({ savedFoodId }) => ({ food: foods.asResult(await foods.setFavourite(savedFoodId, false)) }),
    { write: true, destructive: true });

  register("update_saved_food",
    "Update the named saved food only when the user requests or confirms the exact changes. Specify just the fields to change. Details can include variant, aliases, raw/frozen/dry/cooked/prepared basis, basis notes, provenance and usual portion. Updated nutrition applies to future logs. Never update past diary values.",
    z.object({ savedFoodId: z.string().min(1).max(64), changes: savedFoodPatch, confirmation: z.literal("UPDATE") }),
    async ({ savedFoodId, changes }) => ({ food: foods.asResult(await foods.updateSavedFood(savedFoodId, changes)) }),
    { write: true, destructive: true });

  register("save_food_alias",
    "Save a user-confirmed private alias for an existing saved food ID. Use the specific product the user selected. An alias affects future search only.",
    z.object({ savedFoodId: z.string().min(1).max(64), alias: aliasInput, confirmation: z.literal("SAVE") }),
    async ({ savedFoodId, alias }) => ({ food: foods.asResult(await foods.saveAlias(savedFoodId, alias)) }),
    { write: true });

  register("preview_nutrition_targets", "Preview rebalancing a nutrition target. Keeps protein and fibre fixed, adjusts carbs and fat to fit calories. This does not save anything.",
    macroPlanInput, async (input) => { const plan = rebalanceMacros(input); return { ...plan, macroEnergyKcal: macroEnergy(plan), saved: false }; });
  register("set_nutrition_targets", "Save the user's calorie, protein, carbohydrate, fat and fibre targets from an effective date. Only after the user explicitly requests or approves this exact plan. Confirm with confirmation='APPLY'. Never change targets while just logging a meal.",
    z.object({ targets: macroTargetInput, confirmation: z.literal("APPLY") }), ({ targets }) => data.setNutritionTargets(targets),
    { write: true, permission: settingsScope, summarize: ({ targets }) => `nutrition targets from ${targets.effectiveFrom}` });
  register("get_logging_reminders", "Retrieve this user's opt-in reminder schedule and today's diary status. Reports only recorded meals, not assumptions about meals eaten. Does not create a ChatGPT scheduled task.",
    z.object({}), async () => { const settings = await data.settings(); const day = new Intl.DateTimeFormat("en-CA", { timeZone: settings.timezone }).format(new Date()); const log = await data.daily(day); return { reminders: await reminderSettings(db, userId), day, diaryComplete: log.diaryComplete,
      loggedMeals: log.meals.map((meal) => ({ id: meal.id, name: meal.name, category: meal.category })), suggestions: log.diaryComplete ? [] : ["Log any meals or drinks you have not recorded."] }; });
  register("set_logging_reminders", "Change only this user's opt-in reminder schedule after their explicit request, with confirmation='APPLY'. Phone notification permission must be granted separately in the installed FitnessTrackr app.",
    z.object({ settings: reminderInput, confirmation: z.literal("APPLY") }), ({ settings }) => saveReminderSettings(db, userId, settings),
    { write: true, permission: settingsScope, summarize: () => "reminder schedule" });

  register("get_streaks",
    "Retrieve food logging and alcohol-free streaks, last drink date, and how the selected date's alcohol status was determined (diary drink, finished food diary with no drinks, or manual check-in).",
    z.object({ day: z.iso.date().optional() }),
    ({ day }) => streaksForAccount(db, userId, day),
    { summarize: ({ day }) => day ?? "today" });

  register("log_alcohol_checkin",
    "Save or clear an explicit alcohol check-in for a local date (YYYY-MM-DD, today or earlier). drank=false confirms alcohol-free, drank=true logs alcohol, drank=null clears a manual override. Drinks logged in meals automatically count as drank.",
    alcoholCheckinInput,
    async (input) => {
      const updated = await saveAlcoholCheckin(db, userId, input);
      if (!updated) throw new NutritionError("Cannot log a check-in for a future date.");
      return updated;
    },
    { write: true, summarize: ({ day, drank }) => `${day}: ${drank}` });

  register("log_body_measurement",
    "Save one or more body measurements (weight in kg, or waist/chest/left-bicep/right-bicep/thigh/calf/neck/shoulders/hips/forearm in cm) for a date (YYYY-MM-DD). Returns updated measurement summary.",
    logInput,
    async (input) => {
      const store = trackerData(db, userId);
      await store.saveLog(input);
      const weightEntry = input.values.find((v) => v.key === "weight");
      let googleSynced = false;
      if (weightEntry) {
        const prefs = await data.settings();
        if (prefs.googleTwoWaySync) {
          await pushWeightToGoogle(db, userId, {
            weightKg: weightEntry.value, day: input.date, timezone: prefs.timezone, note: input.note,
          }).then(() => { googleSynced = true; }).catch(() => null);
        }
      }
      return { saved: true, date: input.date, values: input.values, googleSynced };
    },
    { write: true, summarize: ({ date, values }) => `${date}: ${values.map((v) => v.key).join(",")}` });

  register("get_training_load",
    "Retrieve Cardio & Muscular workload series, recent vs 42-day ratios, muscle training recency/working sets (not tissue recovery %), and recent exercise progression for an inclusive local date range.",
    historyInput,
    ({ from, to }) => getTrainingLoadSummary(db, userId, from, to),
    { summarize: ({ from, to }) => `${from}..${to}` });

  register("set_manual_tdee",
    "Save the user's manual Total Daily Energy Expenditure (TDEE in kcal/day) and optional active kcal, steps, or weight for a local date (defaults to today). Updates the Manual TDEE value used in Settings and Energy Balance.",
    z.object({
      day: z.iso.date().optional(),
      totalKcal: z.number().finite().min(800).max(10000),
      activeKcal: z.number().finite().min(0).max(10000).nullable().optional(),
      steps: z.number().int().min(0).max(250000).nullable().optional(),
      weightKg: z.number().finite().positive().max(400).nullable().optional(),
    }),
    async (input) => {
      const settings = await data.settings();
      const day = input.day ?? new Intl.DateTimeFormat("en-CA", { timeZone: settings.timezone }).format(new Date());
      await data.saveEnergy({
        day,
        source: "manual",
        totalKcal: Math.round(input.totalKcal),
        activeKcal: input.activeKcal ?? null,
        steps: input.steps ?? null,
        weightKg: input.weightKg ?? null,
        complete: true,
      });
      return { saved: true, day, totalKcal: Math.round(input.totalKcal) };
    },
    { write: true, summarize: ({ totalKcal }) => `${Math.round(totalKcal)} kcal` });

  register("set_sleep_goal",
    "Update the user's daily sleep goal in hours (4–12h) from an effective date (defaults to today). Only invoke after explicit user confirmation, passing confirmation='APPLY'.",
    z.object({ hours: z.number().min(4).max(12), effectiveFrom: z.iso.date().optional(), confirmation: z.literal("APPLY") }),
    async ({ hours, effectiveFrom }) => {
      const settings = await data.settings();
      const from = effectiveFrom ?? new Intl.DateTimeFormat("en-CA", { timeZone: settings.timezone }).format(new Date());
      await data.setPreferences({ sleepGoalMinutes: Math.round(hours * 60), sleepGoalEffectiveFrom: from });
      return { saved: true, hours, effectiveFrom: from };
    },
    { write: true, permission: settingsScope, summarize: ({ hours }) => `${hours}h sleep goal` });

  register("set_step_goal",
    "Update the user's daily walking step goal threshold (0–25,000 steps). Only invoke after explicit user confirmation, passing confirmation='APPLY'.",
    z.object({ stepGoal: z.number().int().min(0).max(25000), confirmation: z.literal("APPLY") }),
    async ({ stepGoal }) => strainData(db, userId).updateSettings({ walkingStepThreshold: stepGoal }),
    { write: true, permission: settingsScope, summarize: ({ stepGoal }) => `${stepGoal} steps` });

  register("send_notification",
    "Send an immediate push notification to this user's subscribed FitnessTrackr app devices when asked by the user.",
    sendNotificationInput,
    (input) => sendImmediateNotification(db, userId, input),
    { write: true, summarize: ({ title }) => title });

  register("schedule_notification",
    "Schedule a one-off or recurring (daily, weekdays, weekends) custom push notification in the user's local timezone at HH:MM when asked by the user.",
    scheduleNotificationInput,
    async (input) => {
      try {
        return await scheduleCustomNotification(db, userId, input);
      } catch (err) {
        throw new NutritionError(err instanceof Error ? err.message : "Could not schedule notification.");
      }
    },
    { write: true, summarize: ({ title, time, repeat }) => `${title} @ ${time} (${repeat})` });

  register("list_scheduled_notifications",
    "List this user's active custom scheduled notifications.",
    z.object({}),
    () => listScheduledNotifications(db, userId));

  register("cancel_scheduled_notification",
    "Cancel one of this user's scheduled notifications by ID.",
    z.object({ id: z.uuid() }),
    ({ id }) => cancelScheduledNotification(db, userId, id),
    { write: true, destructive: true, summarize: ({ id }) => id });

  return server;
}
