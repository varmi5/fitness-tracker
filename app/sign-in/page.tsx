import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { publicHomeEnabled } from "../../lib/instance-config";
import { authConfigured, getAuthConfig } from "../../lib/runtime";
import { Login } from "../login";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in | FitnessTrackr", robots: { index: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const returnToPasskeys = (await searchParams).for === "passkey";
  if (!returnToPasskeys && !publicHomeEnabled()) redirect("/");
  if (!authConfigured()) return <main className="auth-card"><h1>FitnessTrackr</h1><p>Setup is not configured.</p></main>;
  return <Login signup={getAuthConfig().mode !== "closed"} fromPublicHome returnToPasskeys={returnToPasskeys} />;
}
