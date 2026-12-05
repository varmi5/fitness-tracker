import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import type { AuthDatabase } from "./auth";
import { verification } from "./schema";

export function signupMode(env: Record<string, string | undefined> = process.env) {
  const mode = env.SIGNUP_MODE ?? "closed";
  if (mode === "closed") return mode;
  if (mode !== "invite" && mode !== "open") throw new Error("Invalid SIGNUP_MODE.");
  for (const name of ["RESEND_API_KEY", "EMAIL_FROM", "TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
    ...(mode === "invite" ? ["INVITE_CODE"] : [])]) {
    if (!env[name]?.trim()) throw new Error(`${name} is required for ${mode} signup.`);
  }
  return mode;
}

export function equalCodes(expected: string, supplied: string) {
  const digest = (code: string) => createHash("sha256").update(code).digest();
  return timingSafeEqual(digest(expected), digest(supplied));
}

export async function sendEmail(to: string, subject: string, text: string) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text }),
    signal: AbortSignal.timeout(8000),
  }).catch((error: unknown) => {
    console.warn("Resend request failed", { timeout: error instanceof Error && error.name === "TimeoutError" });
    throw new Error("FitnessTrackr could not send an email.");
  });
  if (!response.ok) {
    console.warn("Resend rejected an email", { status: response.status });
    throw new Error("FitnessTrackr could not send an email.");
  }
  const result = await response.json().catch(() => null);
  if (typeof result?.id === "string" && /^[\w-]{1,80}$/.test(result.id)) {
    console.info("Resend accepted an email", { messageId: result.id });
  }
}

const signupEmailCooldowns = {
  verification: { prefix: "fitness:verification-email", duration: 60_000 },
  existingAccount: { prefix: "fitness:existing-account-email", duration: 3_600_000 },
};

export async function withSignupEmailCooldown(
  db: AuthDatabase,
  userId: string,
  purpose: keyof typeof signupEmailCooldowns,
  send: () => Promise<void>,
) {
  // Claim before generating a code so a skipped resend cannot replace it.
  const { prefix, duration } = signupEmailCooldowns[purpose];
  const id = `${prefix}:${userId}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + duration);
  const [claim] = await db.insert(verification)
    .values({ id, identifier: id, value: "", expiresAt, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: verification.id,
      set: { expiresAt, updatedAt: now },
      setWhere: lte(verification.expiresAt, now),
    })
    .returning({ id: verification.id });
  if (!claim) return;

  try {
    await send();
  } catch {
    await db.delete(verification).where(and(eq(verification.id, id), eq(verification.updatedAt, now)));
    // Public resend still gives the same response for every address.
    console.warn("A signup email could not be submitted for delivery", { purpose });
  }
}

export async function verifyTurnstile(token: string, origin: string) {
  if (!token || token.length > 2048) return false;
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY!, response: token }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return false;
  const data = await response.json();
  return data.success === true && data.hostname === new URL(origin).hostname && data.action === "signup";
}
