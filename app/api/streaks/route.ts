import { z } from "zod";
import { isSameAllowedOrigin } from "../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../lib/runtime";
import { alcoholCheckinInput, saveAlcoholCheckin, streaksForAccount } from "../../../lib/streaks";

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function sessionUser(request: Request) {
  return authConfigured() ? (await getAuth().api.getSession({ headers: request.headers }))?.user : undefined;
}

export async function GET(request: Request) {
  const viewer = await sessionUser(request);
  if (!viewer) return json({ message: "Please sign in." }, 401);
  const day = z.iso.date().optional().safeParse(new URL(request.url).searchParams.get("day") ?? undefined);
  if (!day.success) return json({ message: "Choose a valid date." }, 400);
  return json(await streaksForAccount(getDatabase(), viewer.id, day.data));
}

export async function POST(request: Request) {
  if (!isSameAllowedOrigin(request, getAuthConfig())) return json({ message: "A same-origin request is required." }, 403);
  const viewer = await sessionUser(request);
  if (!viewer) return json({ message: "Please sign in." }, 401);
  const input = alcoholCheckinInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return json({ message: "Choose a date and an alcohol check-in." }, 400);
  const saved = await saveAlcoholCheckin(getDatabase(), viewer.id, input.data);
  return saved ? json(saved) : json({ message: "Choose today or an earlier date." }, 400);
}
