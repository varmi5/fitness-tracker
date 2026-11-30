import { z } from "zod";
import { FoodProviderError } from "../../../lib/branded-foods";
import { discoverFoods, foodViews, historyWindows, lookupFoodBarcode } from "../../../lib/food-discovery";
import { nutritionData, NutritionError } from "../../../lib/nutrition-data";
import { templateInput } from "../../../lib/nutrition-model";
import { isSameAllowedOrigin } from "../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../lib/runtime";
import { favouriteSource, foodBarcode, foodCursor, savedFoodLibrary } from "../../../lib/saved-foods";

export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
async function viewer(request: Request) {
  return authConfigured() ? (await getAuth().api.getSession({ headers: request.headers }))?.user : null;
}
const searchInput = z.object({
  q: z.string().trim().max(100).default(""),
  view: z.enum(foodViews).default("all"),
  historyWindow: z.enum(historyWindows).default("all"),
  cursor: foodCursor,
});

export async function GET(request: Request) {
  const user = await viewer(request);
  if (!user) return json({ message: "Please sign in." }, 401);
  const params = new URL(request.url).searchParams;
  const db = getDatabase();
  try {
    if (params.has("barcode")) {
      const food = await lookupFoodBarcode(db, user.id, foodBarcode.parse(params.get("barcode")));
      return food ? json({ food }) : json({ message: "No product found. You can create a custom food." }, 404);
    }
    const { q, ...options } = searchInput.parse(Object.fromEntries(params));
    return json(await discoverFoods(db, user.id, q, { ...options, includeProducts: params.get("products") === "1" }));
  } catch (error) {
    return json({ message: error instanceof FoodProviderError ? error.message :
      error instanceof z.ZodError ? "Enter a valid search or barcode." : "Could not look up that food." },
    error instanceof FoodProviderError ? error.status : error instanceof z.ZodError ? 400 : 500);
  }
}

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), food: templateInput }),
  z.object({ action: z.literal("favourite"), id: z.uuid(), isFavourite: z.boolean() }),
  z.object({ action: z.literal("add-favourite"), food: favouriteSource }),
  z.object({ action: z.literal("delete"), id: z.uuid() }),
]);
export async function POST(request: Request) {
  if (!isSameAllowedOrigin(request, getAuthConfig())) return json({ message: "A same-origin request is required." }, 403);
  const user = await viewer(request);
  if (!user) return json({ message: "Please sign in." }, 401);
  try {
    const input = action.parse(await request.json());
    const db = getDatabase();
    const data = nutritionData(db, user.id);
    if (input.action === "save") return json({ food: await data.saveTemplate(input.food) });
    if (input.action === "add-favourite") return json({ food: await savedFoodLibrary(db, user.id).addFavourite(input.food) });
    if (input.action === "favourite") return json({ food: await data.favourite(input.id, input.isFavourite) });
    return json(await data.removeTemplate(input.id));
  } catch (error) {
    const message = error instanceof z.ZodError ? error.issues[0]?.message :
      error instanceof NutritionError || error instanceof FoodProviderError ? error.message : "Could not update your food.";
    return json({ message }, error instanceof NutritionError || error instanceof FoodProviderError ? error.status : 400);
  }
}
