import { getSessionCookie } from "better-auth/cookies";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { publicHomeEnabled } from "../lib/instance-config";
import { authConfigured, getAuth, getAuthConfig } from "../lib/runtime";
import { AppBootstrap } from "./app-bootstrap";
import { PublicHome } from "./public-home";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  description: "Log meals with ChatGPT, bring in your Hevy workouts, and track nutrition and recovery in FitnessTrackr.",
};

export default async function Home() {
  const ready = authConfigured();
  const signup = ready && getAuthConfig().mode !== "closed";
  if (!publicHomeEnabled()) {
    if (!ready) return <main className="auth-card"><h1>FitnessTrackr</h1><p>Setup is not configured.</p></main>;
    return <AppBootstrap signup={signup} />;
  }
  if (ready) {
    const requestHeaders = await headers();
    if (getSessionCookie(requestHeaders)) {
      try {
        if ((await getAuth().api.getSession({ headers: requestHeaders }))?.user) return <AppBootstrap signup={signup} redirectAnonymous />;
      } catch {
        // Keep the app's existing retry flow available when session lookup is temporarily down.
        return <AppBootstrap signup={signup} redirectAnonymous />;
      }
    }
  }
  return <PublicHome signup={signup} />;
}
