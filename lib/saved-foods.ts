import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { AuthDatabase } from "./auth";
import { catalogueById } from "./food-catalogue";
import { barcodeOf, diaryFoodDefinition, discoverFoods, lookupFoodBarcode, productIdentity, savedFoodDefinition, savedFoodResult, type SavedFood } from "./food-discovery";
import { foodToSavedInput, type FoodDefinition } from "./food-catalogue-model";
import { foodDetailsInput, foodMeasureInput, foodSnapshotInput, UNITS } from "./nutrition-model";
import { NutritionError } from "./nutrition-error";
import { meal, mealItem, savedFood } from "./schema";
import { normaliseFoodText } from "./search-match";

const id = z.string().min(1).max(64);
export const foodBarcode = z.string().regex(/^\d{8,14}$/);
export const foodCursor = z.string().regex(/^\d{1,6}$/).optional();

export const favouriteSourceInput = z.object({
  savedFoodId: id.optional(),
  mealItemId: id.optional(),
  catalogueId: z.string().min(1).max(160).optional(),
  barcode: foodBarcode.optional(),
  food: foodSnapshotInput.omit({ id: true }).optional(),
});
export const favouriteSource = favouriteSourceInput.refine((input) => Object.values(input).filter(Boolean).length === 1, {
  message: "Choose exactly one food source.",
});

const changedNutrient = z.number().finite().min(0).max(50000).nullable().optional();
export const savedFoodPatch = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  brand: z.string().trim().max(120).optional(),
  defaultAmount: z.number().finite().positive().max(20000).optional(),
  defaultUnit: z.enum(UNITS).optional(),
  calories: changedNutrient, proteinG: changedNutrient, carbsG: changedNutrient, fatG: changedNutrient, fibreG: changedNutrient,
  isFavourite: z.boolean().optional(),
  portionsJson: z.array(foodMeasureInput).max(30).optional(),
  defaultPortionId: z.string().max(64).nullable().optional(),
  sourceName: z.string().trim().min(1).max(80).optional(),
  sourceUrl: z.url().max(600).nullable().optional(),
  details: foodDetailsInput.optional(),
}).refine((input) => Object.keys(input).length > 0, { message: "Specify one or more saved food changes." });

export const aliasInput = z.string().trim().min(1).max(100).refine((value) => Boolean(normaliseFoodText(value)), "Enter a food alias.");

function checkedDetails(input: SavedFood["details"]) {
  const unique = new Map<string, string>();
  for (const alias of input.aliases ?? []) {
    const key = normaliseFoodText(alias);
    if (!key) throw new NutritionError("Enter a valid food alias.");
    if (!unique.has(key)) unique.set(key, alias);
  }
  return { ...input, ...(input.aliases ? { aliases: [...unique.values()] } : {}) };
}

function validatePortion(food: FoodDefinition, originalUnit?: string, originalPortions?: unknown) {
  if (new Set(food.portions.map((value) => value.id)).size !== food.portions.length) throw new NutritionError("Portion identifiers must be unique.");
  const usual = food.details?.usualPortion;
  if (usual && !food.portions.some((portion) => portion.id === usual.portionId)) throw new NutritionError("Choose an existing usual portion.");
  if (originalUnit && originalUnit !== food.basisUnit && originalPortions) {
    throw new NutritionError("Provide portions that match the new nutrition basis.");
  }
}

type Tx = Parameters<Parameters<AuthDatabase["transaction"]>[0]>[0];

export async function lockFoodLibrary(db: Tx, userId: string) {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${"saved-foods:" + userId}))`);
}

function byId(db: AuthDatabase | Tx, userId: string, foodId: string) {
  return db.select().from(savedFood).where(and(eq(savedFood.userId, userId), eq(savedFood.id, foodId)));
}

function missingFood(): never {
  throw new NutritionError("Saved food not found.", 404);
}

async function assertAliases(tx: Tx, userId: string, foodId: string | undefined, aliases: string[] | undefined) {
  if (!aliases?.length) return;
  const keys = new Set(aliases.map(normaliseFoodText));
  const owned = await tx.select({ id: savedFood.id, details: savedFood.details }).from(savedFood).where(eq(savedFood.userId, userId));
  if (owned.some((row) => row.id !== foodId && row.details.aliases?.some((alias) => keys.has(normaliseFoodText(alias))))) {
    throw new NutritionError("That alias already belongs to another food in your library.", 409);
  }
}

export function savedFoodLibrary(db: AuthDatabase, userId: string) {
  async function setFavourite(foodId: string, isFavourite: boolean) {
    return db.transaction(async (tx) => {
      await lockFoodLibrary(tx, userId);
      const [row] = await tx.update(savedFood).set({ isFavourite, updatedAt: new Date() }).where(and(eq(savedFood.userId, userId), eq(savedFood.id, foodId))).returning();
      return row ?? missingFood();
    });
  }

  async function addFavourite(raw: z.input<typeof favouriteSource>) {
    const input = favouriteSource.parse(raw);
    if (input.savedFoodId) return setFavourite(input.savedFoodId, true);
    let product: FoodDefinition | null = null;
    let linkedId: string | null = null;
    if (input.mealItemId) {
      const [row] = await db.select({ item: mealItem }).from(mealItem)
        .innerJoin(meal, and(eq(meal.id, mealItem.mealId), eq(meal.userId, mealItem.userId)))
        .where(and(eq(mealItem.userId, userId), eq(mealItem.id, input.mealItemId)));
      if (!row) throw new NutritionError("Meal item not found.", 404);
      linkedId = row.item.savedFoodId;
      product = diaryFoodDefinition(row.item);
      if (row.item.portionId && row.item.amount && product.portions.some((portion) => portion.id === row.item.portionId)) {
        product = { ...product, details: { ...product.details, usualPortion: { portionId: row.item.portionId, amount: row.item.amount } } };
      }
    } else if (input.food) {
      const draft: FoodDefinition = { ...input.food, id: "new", details: checkedDetails(input.food.details ?? {}) };
      const digest = createHash("sha256").update(productIdentity(draft)).digest("hex");
      product = { ...draft, id: `custom:${digest}` };
    } else {
      const code = input.barcode ?? (input.catalogueId?.startsWith("off:") ? foodBarcode.parse(input.catalogueId.slice(4)) : null);
      product = code ? await lookupFoodBarcode(db, userId, code) : catalogueById(input.catalogueId ?? "");
    }
    if (!product) throw new NutritionError("Food was not found. Provide packet values or choose a result from search.", 404);
    if (!product.portions.some((portion) => portion.id === product!.defaultPortionId)) throw new NutritionError("Choose a valid default portion.");
    validatePortion(product);
    const definition = product;
    return db.transaction(async (tx) => {
      await lockFoodLibrary(tx, userId);
      const existing = await tx.select().from(savedFood).where(eq(savedFood.userId, userId));
      const key = productIdentity(definition);
      const found = existing.find((row) => row.id === linkedId) ?? existing.filter((row) =>
        row.kind === "food" && (row.sourceId === definition.id || productIdentity(savedFoodDefinition(row)) === key))
        .sort((a, b) => Number(b.details.provenance === "packet_label") - Number(a.details.provenance === "packet_label"))[0];
      if (found) {
        if (found.isFavourite) return found;
        const [updated] = await tx.update(savedFood).set({ isFavourite: true, updatedAt: new Date() })
          .where(and(eq(savedFood.userId, userId), eq(savedFood.id, found.id))).returning();
        return updated;
      }
      const details = checkedDetails(definition.details ?? {});
      await assertAliases(tx, userId, undefined, details.aliases);
      const snapshot = foodToSavedInput(definition, true);
      const [row] = await tx.insert(savedFood).values({ ...snapshot, id: randomUUID(), userId, details, barcode: barcodeOf(definition) }).returning();
      return row;
    });
  }

  async function updateInside(tx: Tx, food: SavedFood, patch: z.output<typeof savedFoodPatch>) {
    const details = checkedDetails({ ...food.details, ...patch.details });
    if (patch.details?.aliases) await assertAliases(tx, userId, food.id, details.aliases);
    const merged = { ...food, ...patch, details };
    const definition = savedFoodDefinition(merged);
    if (patch.defaultPortionId && !definition.portions.some((portion) => portion.id === patch.defaultPortionId)) {
      throw new NutritionError("Choose an existing default portion.");
    }
    validatePortion(definition, food.defaultUnit, patch.portionsJson === undefined && Array.isArray(food.portionsJson) && food.portionsJson.length);
    const [saved] = await tx.update(savedFood).set({ ...patch, details, updatedAt: new Date() })
      .where(and(eq(savedFood.id, food.id), eq(savedFood.userId, userId))).returning();
    return saved;
  }

  async function updateSavedFood(foodId: string, raw: z.input<typeof savedFoodPatch>) {
    const patch = savedFoodPatch.parse(raw);
    return db.transaction(async (tx) => {
      await lockFoodLibrary(tx, userId);
      const [food] = await byId(tx, userId, foodId);
      if (!food) return missingFood();
      return updateInside(tx, food, patch);
    });
  }

  async function saveAlias(foodId: string, raw: string) {
    const alias = aliasInput.parse(raw);
    return db.transaction(async (tx) => {
      await lockFoodLibrary(tx, userId);
      const [food] = await byId(tx, userId, foodId);
      if (!food) return missingFood();
      const aliases = [...(food.details.aliases ?? [])];
      if (aliases.some((value) => normaliseFoodText(value) === normaliseFoodText(alias))) return food;
      if (aliases.length >= 30) throw new NutritionError("A food can have up to 30 aliases.");
      return updateInside(tx, food, { details: { aliases: [...aliases, alias] } });
    });
  }

  async function listFavourites(query: string, limit: number, cursor?: string) {
    const result = await discoverFoods(db, userId, query, { view: "favourites", limit, cursor });
    return { foods: result.results, nextCursor: result.nextCursor };
  }

  return { setFavourite, addFavourite, updateSavedFood, saveAlias, listFavourites, asResult: savedFoodResult };
}
