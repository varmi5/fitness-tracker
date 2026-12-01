import { earlyAccessAction, approveGoogleAccess, claimGoogleInviteNotice, googleAccessFor, googleAccessMode, googleAccessQueue, revokeGoogleAccess, submitGoogleAccess } from "../../../../../lib/google-early-access";
import { googleConfigured } from "../../../../../lib/google-health";
import { feedbackUser } from "../../../../../lib/feedback";
import { NutritionError } from "../../../../../lib/nutrition-error";
import { isSameAllowedOrigin } from "../../../../../lib/origins";
import { getAuthConfig, getDatabase } from "../../../../../lib/runtime";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const user = await feedbackUser(request.headers);
  if (!user) return json({ message: "Please sign in." }, 401);
  const db = getDatabase();
  if (new URL(request.url).searchParams.has("queue")) {
    if (user.role !== "owner") return json({ message: "Only the owner can view the access queue." }, 403);
    return json({ requests: await googleAccessQueue(db) });
  }
  return json(await googleAccessFor(db, user.id));
}

export async function POST(request: Request) {
  if (!isSameAllowedOrigin(request, getAuthConfig())) return json({ message: "A same-origin request is required." }, 403);
  const user = await feedbackUser(request.headers);
  if (!user) return json({ message: "Please sign in." }, 401);
  const data = earlyAccessAction.safeParse(await request.json().catch(() => null));
  if (!data.success) return json({ message: "Enter a valid Google email or select a current request." }, 400);
  const input = data.data;
  if ((input.action === "approve" || input.action === "revoke") && user.role !== "owner") {
    return json({ message: "Only the owner can manage access." }, 403);
  }
  const db = getDatabase();
  try {
    if (input.action === "invite-notice") {
      return json({ show: googleConfigured() && await claimGoogleInviteNotice(db, user.id) });
    }
    if (input.action === "request") {
      if (!googleConfigured()) return json({ message: "Google Health is unavailable right now." }, 503);
      return json(await submitGoogleAccess(db, user.id, input.email));
    }
    if (googleAccessMode() !== "invite-only") return json({ message: "Early access approvals are currently closed." }, 409);
    if (input.action === "approve") return json(await approveGoogleAccess(db, user.id, input.revisions));
    await revokeGoogleAccess(db, input.revision);
    return json({ ok: true });
  } catch (error) {
    return error instanceof NutritionError ? json({ message: error.message }, error.status) :
      json({ message: "Could not update Google Health access. Try again." }, 500);
  }
}
