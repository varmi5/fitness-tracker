import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { catalogueById, catalogueCount, searchCatalogue } from "../lib/food-catalogue";
import { calculateFoodPortion, foodToSavedInput, standardMeasures, type FoodDefinition } from "../lib/food-catalogue-model";
import { barcodeFood, parseBrandedFood, searchBrandedFoods } from "../lib/branded-foods";
import { nutritionData } from "../lib/nutrition-data";
import { addDays, localDay, mealItemInput } from "../lib/nutrition-model";
import { discoverFoods } from "../lib/food-discovery";
import { savedFoodLibrary } from "../lib/saved-foods";
import * as schema from "../lib/schema";
const pg = new PGlite(); const db = drizzle(pg, { schema });
before(async () => {
  for (const file of (await readdir("migrations")).filter((name) => name.endsWith(".sql")).sort()) await pg.exec(await readFile(`migrations/${file}`, "utf8"));
  for (const id of ["FOOD-A", "FOOD-B", "DISCOVERY-A", "DISCOVERY-B"]) await db.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date() });
});
after(() => pg.close());
test("full UK catalogue and count portions scale without inventing unknown nutrients", () => {
  assert.equal(catalogueCount, 2887);
  assert.ok(searchCatalogue("chicken").length > 5);
  const egg = catalogueById("cofid:12-940")!;
  const one = calculateFoodPortion(egg, "egg-large", 1);
  const two = calculateFoodPortion(egg, "egg-large", 2);
  assert.equal(one.unit, "item"); assert.equal(one.amount, 1); assert.equal(one.gramWeight, 60);
  assert.equal(one.calories, 85.8); assert.equal(two.calories, 171.6); assert.equal(two.gramWeight, 120);
  assert.equal(one.estimationMethod, "standard_portion");
  assert.equal(mealItemInput.safeParse(two).success, true);
  assert.equal(egg.portions.some((portion) => portion.unit === "ml"), false);
});
test("drinks use explicit volumes, cups and spoon sizes; CoFID density conversions are labelled", () => {
  const milk = catalogueById("cofid:12-313")!;
  const glass = calculateFoodPortion(milk, "ml", 250);
  assert.equal(milk.foodType, "drink"); assert.equal(glass.millilitreVolume, 250);
  assert.ok(glass.gramWeight! >= 250);
  assert.equal(calculateFoodPortion(milk, "cup", 1).millilitreVolume, 250);
});
const rawProduct = { code: "1234567890123", product_name: "Oat drink", brands: ["Alpro"], quantity: "1l", serving_size: "250ml", serving_quantity: 250, serving_quantity_unit: "ml", nutriments: { "energy-kcal_100g": 40, proteins_100g: .2, carbohydrates_100g: 6, fat_100g: 1.5 } };
test("branded drinks recognise compact ml/l units, label servings and whole packs", () => {
  const product = parseBrandedFood(rawProduct)!;
  assert.equal(product.brand, "Alpro"); assert.equal(product.basisUnit, "ml");
  assert.equal(calculateFoodPortion(product, "label-serving", 1).calories, 100);
  assert.equal(calculateFoodPortion(product, "pack", 1).calories, 400);
  assert.equal(product.fibreG, null);
  const perServing = parseBrandedFood({ ...rawProduct, nutriments: { "energy-kcal_serving": 100 } })!;
  assert.equal(perServing.calories, 40);
  assert.equal(parseBrandedFood({ ...rawProduct, nutriments: { "energy-kcal": 100 } }), null);
  const dry = parseBrandedFood({ ...rawProduct, product_name: "Hot Chocolate Powder", quantity: "350 g",
    serving_size: "200 ml prepared", serving_quantity: 200, serving_quantity_unit: "ml",
    nutriments: { "energy-kcal_100g": 366, "energy-kcal_serving": 128 } })!;
  assert.equal(dry.basisUnit, "g");
  assert.equal(dry.details?.preparation, "dry");
  assert.equal(dry.portions.some((p) => p.unit === "ml"), false);
});
test("custom foods, favourites, portion snapshots and edits stay isolated per user", async () => {
  const a = nutritionData(db, "FOOD-A"), b = nutritionData(db, "FOOD-B");
  const egg = catalogueById("cofid:12-940")!;
  const saved = await a.saveTemplate(foodToSavedInput(egg, true));
  assert.equal((await a.saveTemplate(foodToSavedInput(egg, true))).id, saved.id);
  assert.equal(saved.isFavourite, true);
  await assert.rejects(() => b.favourite(saved.id, false), /not found/i);
  assert.equal((await b.library("eggs")).saved.length, 0);
  const custom = await b.saveTemplate({ name: "My one-egg breakfast", defaultAmount: 1, defaultUnit: "item", calories: 80, isFavourite: true });
  assert.equal(custom.defaultUnit, "item"); assert.equal(custom.calories, 80);
  const item = calculateFoodPortion(egg, "egg-large", 2);
  const logged = await a.log({ day: "2026-11-17", time: "08:00", name: "Two eggs", category: "breakfast", items: [{ ...item, calories: 1, savedFoodId: saved.id }] });
  // Recalculate from the explicit snapshot/measure on the server, not client totals.
  assert.equal(logged.meal.totals.calories, 171.6);
  assert.equal(logged.meal.items[0].portionLabel, "Large egg (~60 g edible)");
  const edited = await a.update({ id: logged.meal.id, items: [calculateFoodPortion(egg, "egg-medium", 1)] });
  assert.equal(edited.meal.totals.calories, 71.5);
  await a.removeTemplate(saved.id);
  assert.equal((await a.daily("2026-11-17")).meals[0].items[0].foodSnapshot?.id, egg.id);
  assert.equal((await b.daily("2026-11-17")).meals.length, 0);
});
test("branded search uses full text/brand query, caches public results and skips invalid rows", async () => {
  const original = globalThis.fetch; let requests = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    requests++; const url = new URL(String(input)); assert.equal(url.hostname, "search.openfoodfacts.org");
    assert.equal(url.searchParams.get("q"), "Alpro oats");
    return Response.json({ hits: [rawProduct, { code: "invalid" }] });
  }) as typeof fetch;
  try {
    const first = await searchBrandedFoods(db, "FOOD-A", "Alpro oats");
    const second = await searchBrandedFoods(db, "FOOD-B", "Alpro oats");
    assert.equal(first.length, 1); assert.deepEqual(second, first); assert.equal(requests, 1);
    const row = (await db.select().from(schema.foodProviderCache))[0];
    assert.equal(row.key.includes("Alpro"), false);
  } finally { globalThis.fetch = original; }
});

test("live-style branded hits fetch product nutrition by barcode and retain metadata if the provider is partial", async () => {
  const original = globalThis.fetch;
  const uk = "3073780828642";
  const missing = "3073781208924";
  const image = "https://images.openfoodfacts.org/images/products/307/378/082/8642/front.1.100.jpg";
  const metadata = [
    { code: uk, brands: ["xx:Babybel"], product_name: "Babybel Light Mini", image_front_thumb_url: image, countries: ["en:united-kingdom"] },
    { code: missing, brands: ["xx:Babybel"], product_name: "Mini Babybel Light", countries: ["en:united-kingdom"] },
  ];
  const detail = { ...metadata[0], brands: "Babybel", image_front_thumb_url: undefined,
    serving_size: "1 unit (20 g)", nutriments: { "energy-kcal_100g": 210, proteins_100g: 25 } };
  const requests: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    requests.push(url.pathname);
    if (url.hostname === "search.openfoodfacts.org") return Response.json({ hits: [...metadata, metadata[0]] });
    if (url.pathname === "/api/v2/search") {
      assert.equal(url.searchParams.get("code"), `${uk},${missing}`);
      return Response.json({ products: [detail, { ...detail, code: "1234567890123" }] });
    }
    assert.equal(url.pathname, `/api/v2/product/${uk}.json`);
    return Response.json({ product: detail });
  }) as typeof fetch;
  try {
    const results = await searchBrandedFoods(db, "FOOD-A", "Babybel Light");
    assert.equal(results.length, 2);
    assert.equal(results[0].brand, "Babybel");
    assert.equal(results[0].details?.ukMarket, true);
    assert.equal(results[0].details?.imageUrl, image);
    assert.equal(calculateFoodPortion(results[0], "label-serving", 1).calories, 42);
    assert.equal(results[1].calories, null);
    assert.equal((await barcodeFood(db, "FOOD-A", uk))?.proteinG, 25);
    await searchBrandedFoods(db, "FOOD-B", "babybel light");
    assert.deepEqual(requests, ["/search", "/api/v2/search", `/api/v2/product/${uk}.json`]);
  } finally {
    globalThis.fetch = original;
  }
});

test("ranked food discovery recalls old branded entries, respects explicit brands and keeps private aliases isolated", async () => {
  const user = "DISCOVERY-A";
  const diary = nutritionData(db, user);
  const foods = savedFoodLibrary(db, user);
  const today = localDay(new Date());
  const oldDay = addDays(today, -25);
  const item = (name: string, brand: string, calories: number): FoodDefinition => ({
    id: `example:${brand}:${name}`, name, brand, foodType: "food", source: "Test packet label",
    details: { preparation: "frozen", provenance: "packet_label" }, basisAmount: 100, basisUnit: "g",
    calories, proteinG: 3, portions: standardMeasures("g"), defaultPortionId: "g",
  });
  const iceland = item("Jacket Potatoes", "Iceland", 85);
  const mccain = item("Ready Baked Jackets", "McCain", 93);
  const old = await diary.log({ day: oldDay, time: "18:00", category: "dinner", name: "Test Iceland dinner",
    items: [calculateFoodPortion(iceland, "g", 200)] });
  for (const day of [today, addDays(today, -1), addDays(today, -2)]) {
    await diary.log({ day, time: "17:00", category: "dinner", name: "Test McCain dinner", items: [calculateFoodPortion(mccain, "g", 150)] });
  }
  const bulk = await diary.log({ day: today, time: "19:00", category: "snacks", name: "Test recent history",
    items: [{ name: "Sea salt bread", calories: 130 }] });
  await db.insert(schema.mealItem).values(Array.from({ length: 205 }, (_, index) => ({
    id: `food-recall-fixture-${index}`, mealId: bulk.meal.id, userId: user, name: "Uniquely repeated toast",
    sortOrder: index + 1, calories: 110, amount: 40, unit: "g", estimationMethod: "weighed",
  })));
  const remembered = await discoverFoods(db, user, "jacket potato");
  assert.ok(remembered.results.some((r) => r.food?.brand === "Iceland" && r.history?.lastConsumed === oldDay));
  assert.ok(remembered.results.some((r) => r.food?.brand === "McCain" && r.history?.windows.days7 === 3));
  assert.equal((await discoverFoods(db, user, "jacket potato", { historyWindow: "7" })).results.some((r) => r.food?.brand === "Iceland"), false);
  assert.equal((await discoverFoods(db, user, "jacket potato", { historyWindow: "30" })).results.some((r) => r.food?.brand === "Iceland"), true);
  const olderDay = addDays(today, -120);
  await diary.log({ day: olderDay, time: "17:00", category: "snacks", name: "Test vintage pudding",
    items: [{ name: "Westerly semolina pudding", amount: 180, unit: "g", calories: 121 }] });
  assert.equal((await discoverFoods(db, user, "westerly semolina", { historyWindow: "90" })).results.length, 0);
  assert.equal((await discoverFoods(db, user, "westerly semolina", { historyWindow: "365" })).results[0].history?.lastConsumed, olderDay);

  const branded = await foods.addFavourite({ mealItemId: old.meal.items[0].id });
  assert.equal((await foods.addFavourite({ mealItemId: old.meal.items[0].id })).id, branded.id);
  const popular = remembered.results.find((r) => r.food?.brand === "McCain")!;
  await foods.addFavourite({ mealItemId: popular.history!.mealItemId });
  assert.equal((await discoverFoods(db, user, "Iceland jacket potato")).results[0].food?.brand, "Iceland");
  assert.equal((await discoverFoods(db, user, "McCain jacket")).results[0].food?.brand, "McCain");
  const fish = await discoverFoods(db, user, "sea bream");
  assert.ok(fish.results.length > 0);
  assert.ok(fish.results.every((r) => !/bread/i.test(r.name)));

  const dip = item("Dip & Crunch Original", "Laughing Cow", 220);
  const saved = await foods.addFavourite({ food: dip });
  await foods.saveAlias(saved.id, "Dip n crunch");
  assert.equal((await discoverFoods(db, user, "dip n crunch")).results[0].savedFoodId, saved.id);
  assert.equal((await discoverFoods(db, "DISCOVERY-B", "dip n crunch")).results.length, 0);
  await assert.rejects(() => savedFoodLibrary(db, "DISCOVERY-B").addFavourite({ mealItemId: old.meal.items[0].id }), /not found/i);
  await assert.rejects(() => savedFoodLibrary(db, "DISCOVERY-B").updateSavedFood(saved.id, { calories: 1 }), /not found/i);
  assert.equal((await foods.listFavourites("", 1)).nextCursor, "1");
  assert.equal((await foods.listFavourites("dip n crunch", 20)).foods[0].savedFoodId, saved.id);

  await foods.updateSavedFood(branded.id, { calories: 97, details: { usualPortion: { portionId: "g", amount: 160 } } });
  const corrected = (await discoverFoods(db, user, "Iceland jacket potato")).results[0];
  assert.equal(corrected.food?.calories, 97);
  assert.equal(corrected.food?.portions.find((p) => p.id === "g")?.defaultAmount, 160);
  assert.equal((await diary.daily(oldDay)).meals[0].items[0].calories, 170);
  await foods.setFavourite(branded.id, false);
  assert.equal((await foods.listFavourites("Iceland jacket", 20)).foods.length, 0);
  assert.equal((await diary.daily(oldDay)).meals[0].items[0].calories, 170);

  const shake = await foods.addFavourite({ food: {
    name: "Vanilla Vegan Protein", brand: "Bulk", source: "Test packet label", basisAmount: 35, basisUnit: "g",
    calories: 127, proteinG: 25, fibreG: null,
    portions: [...standardMeasures("g", 35), { id: "scoop", label: "Scoop (35 g)", unit: "scoop", baseAmount: 35, defaultAmount: 1, estimated: false }],
    defaultPortionId: "scoop", details: { preparation: "dry", variant: "Vanilla", provenance: "packet_label",
      usualPortion: { portionId: "scoop", amount: 1 } },
  } });
  await foods.saveAlias(shake.id, "my vegan shake");
  const protein = (await discoverFoods(db, user, "my vegan shake")).results[0].food!;
  assert.equal(protein.basisAmount, 35);
  assert.equal(calculateFoodPortion(protein, "scoop", 1).calories, 127);
  assert.equal(calculateFoodPortion(protein, "scoop", 1).proteinG, 25);
  assert.equal(calculateFoodPortion(protein, "scoop", 1).fibreG, null);

  const original = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error("Provider offline"); }) as typeof fetch;
  try {
    const withProvider = await discoverFoods(db, user, "Iceland jacket potato", { includeProducts: true });
    assert.equal(withProvider.results[0].food?.brand, "Iceland");
    assert.match(withProvider.providerMessage ?? "", /unavailable/i);
  } finally {
    globalThis.fetch = original;
  }
});
