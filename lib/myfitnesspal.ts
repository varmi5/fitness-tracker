import { createHash } from "node:crypto";
import { z } from "zod";
import { NutritionError } from "./nutrition-data";
import { logMealInput, type MealCategory } from "./nutrition-model";

// CSV exports can contain quoted notes with commas, quotes and line breaks.
function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (char === "," || char === "\n" || char === "\r")) {
      row.push(value.trim());
      value = "";
      if (char !== ",") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (char === "\r" && text[i + 1] === "\n") i++;
      }
    } else {
      value += char;
    }
  }
  if (quoted) throw new NutritionError("The CSV ends inside a quoted field.");
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const times: Record<MealCategory, string> = { breakfast: "08:00", lunch: "12:00", dinner: "18:00", snacks: "15:00", drinks: "16:00" };

export function parseMyFitnessPalNutrition(text: string) {
  const [header = [], ...rows] = csvRows(text);
  const columns = header.map((value) => value.toLowerCase().replace(/[^a-z]/g, ""));
  const col = (...names: string[]) => columns.findIndex((column) => names.includes(column));
  const date = col("date");
  const meal = col("meal");
  const calories = col("calories", "calorieskcal");
  if ([date, meal, calories].includes(-1)) throw new NutritionError("Choose the MyFitnessPal Nutrition CSV with Date, Meal and Calories columns.");
  if (rows.length > 500) throw new NutritionError("Import up to 500 meal summaries at a time.");
  const protein = col("protein", "proteing");
  const carbs = col("carbohydrates", "carbohydratesg", "carbs", "carbsg");
  const fat = col("fat", "fatg");
  const fibre = col("fiber", "fiberg", "fibre", "fibreg");
  const notes = col("note", "notes", "foodnotes");
  const time = col("time", "mealtime");
  const meals = new Map<string, (z.input<typeof logMealInput> & { day: string })>();
  for (const row of rows) {
    const day = row[date];
    const label = row[meal]?.trim();
    const kcal = row[calories];
    if (!kcal) continue;
    if (!z.iso.date().safeParse(day).success || !label) throw new NutritionError("The export contains an invalid date or missing meal name.");
    const normalized = label.toLowerCase();
    const category = Object.hasOwn(times, normalized) ? normalized as MealCategory : "snacks";
    const key = createHash("sha256").update(`${day}\0${normalized}`).digest("hex");
    if (meals.has(key)) throw new NutritionError("The CSV contains more than one summary for the same date and meal.");
    const number = (index: number) => row[index] ? Number(row[index]) : null;
    const recordedTime = row[time];
    const mealTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(recordedTime ?? "") ? recordedTime : times[category];
    const parsed = logMealInput.safeParse({ day, time: mealTime, category, name: label.slice(0, 160),
      idempotencyKey: `myfitnesspal:${key}`, notes: row[notes]?.slice(0, 1000) || "",
      items: [{ name: "MyFitnessPal meal summary", unit: "serving", calories: Number(kcal), proteinG: number(protein),
        carbsG: number(carbs), fatG: number(fat), fibreG: number(fibre), estimationMethod: "standard_portion" }],
    });
    if (!parsed.success) throw new NutritionError("The export contains an invalid nutrition value.");
    meals.set(key, { ...parsed.data, day });
  }
  if (!meals.size) throw new NutritionError("No meals with calorie totals were found in the Nutrition CSV.");
  return [...meals.values()];
}
