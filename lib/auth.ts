import { oauthProvider } from "@better-auth/oauth-provider";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP, jwt } from "better-auth/plugins";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { allowedMcpCallback, mcpResource, scopes } from "./mcp-config";
import * as schema from "./schema";
import { withVerificationEmailCooldown } from "./signup-config";

export type AuthDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;
const VERIFICATION_CODE_MINUTES = 10;

export interface AuthConfig {
  baseURL: string;
  allowedOrigins?: string[];
  mcpBaseURL?: string;
  secret: string;
  mode: string;
  mcpEnabled?: boolean;
  setupCode?: string;
  sendEmail?: (to: string, subject: string, text: string) => Promise<void>;
}

export function createAuth(db: AuthDatabase, config: AuthConfig, creatingOwner = false, allowMemberSignup = false) {
  const mcpActive = Boolean(config.mcpEnabled && !creatingOwner && !allowMemberSignup);
  const primaryOrigin = new URL(config.baseURL).origin;
  const allowedOrigins = config.allowedOrigins?.length
    ? [...new Set([primaryOrigin, ...config.allowedOrigins])]
    : [primaryOrigin];
  const allowedHosts = [...new Set(allowedOrigins.map((o) => new URL(o).host))];
  const mcpOrigin = new URL(config.mcpBaseURL ?? config.baseURL).origin;
  const resource = mcpResource(mcpOrigin);
  const oauthPlugins = [
    jwt({ jwt: { issuer: mcpOrigin } }),
    oauthProvider({
      loginPage: "/oauth/login",
      consentPage: "/oauth/consent",
      scopes: [...scopes, "offline_access"],
      // Preserve offline access through resource-scoped refresh-token rotation.
      resources: [{ identifier: resource, allowedScopes: [...scopes, "offline_access"] }],
      resourceSeedMode: "merge",
      // Parallel host requests may retry the same rotated token briefly.
      refreshTokenReuseInterval: 30,
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultResources: [resource],
      clientRegistrationDefaultApplicationType: "infer",
      grantTypes: ["authorization_code", "refresh_token"],
      accessTokenExpiresIn: 600,
      refreshTokenExpiresIn: 90 * 86400,
      validateRedirectUri: (uri, _registered, valid) => valid && allowedMcpCallback(uri),
    }),
  ] as const;

  async function sendVerificationCode(email: string, otp: string) {
    await config.sendEmail?.(email, "Your FitnessTrackr verification code",
      `Your FitnessTrackr verification code is ${otp}.\n\nEnter this code in FitnessTrackr within ${VERIFICATION_CODE_MINUTES} minutes.\n\nIf you didn’t request it, you can ignore this email.`);
  }

  const otp = emailOTP({
    expiresIn: VERIFICATION_CODE_MINUTES * 60,
    otpLength: 6,
    allowedAttempts: 5,
    storeOTP: "encrypted",
    sendVerificationOTP: ({ email, otp }) => sendVerificationCode(email, otp),
  });
  // Only enable account verification. Code creation is server-only and runs
  // through the existing resend endpoint's account checks and cooldown.
  const verificationCodes = {
    ...otp,
    endpoints: {
      createVerificationOTP: otp.endpoints.createVerificationOTP,
      verifyEmailOTP: otp.endpoints.verifyEmailOTP,
    },
  };

  async function sendVerificationFor({ id, email, emailVerified }: {
    id: string;
    email?: string;
    emailVerified: boolean;
  }): Promise<void> {
    if (!email || emailVerified) return;
    await withVerificationEmailCooldown(db, id, async () => {
      const code: string = await auth.api.createVerificationOTP({ body: { email, type: "email-verification" } });
      await sendVerificationCode(email, code);
    });
  }

  const auth = betterAuth({
    baseURL:
      allowedOrigins.length > 1
        ? {
            allowedHosts,
            protocol: new URL(config.baseURL).protocol === "https:" ? "https" : "http",
            fallback: config.baseURL,
          }
        : config.baseURL,
    trustedOrigins: allowedOrigins,
    secret: config.secret,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: { enabled: true, disableSignUp: !creatingOwner && !allowMemberSignup,
      revokeSessionsOnPasswordReset: true,
      requireEmailVerification: config.mode !== "closed",
      onExistingUserSignUp: config.sendEmail ? ({ user }) => sendVerificationFor(user) : undefined,
      sendResetPassword: config.sendEmail ? ({ user, url }) => config.sendEmail!(user.email, "Reset your FitnessTrackr password", url) : undefined },
    emailVerification: config.sendEmail ? {
      sendOnSignUp: true,
      sendOnSignIn: false,
      sendVerificationEmail: ({ user }) => sendVerificationFor(user),
    } : undefined,
    plugins: [
      allowedOrigins.length > 1
        ? passkey({ rpName: "FitnessTrackr" })
        : passkey({ rpName: "FitnessTrackr", rpID: new URL(config.baseURL).hostname, origin: primaryOrigin }),
      ...(mcpActive ? oauthPlugins : []),
      ...(config.sendEmail ? [verificationCodes] : []),
    ],
    session: { expiresIn: 90 * 86400, updateAge: 86400 },
    advanced: {
      useSecureCookies: new URL(config.baseURL).protocol === "https:",
      defaultCookieAttributes: { sameSite: "lax", httpOnly: true },
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
      },
    },
    disabledPaths: ["/token", ...(config.mode === "closed" ? ["/request-password-reset", "/reset-password", "/send-verification-email"] : [])],
    rateLimit: {
      enabled: true,
      customRules: {
        "/sign-up/email": { window: 60, max: 5 },
        "/send-verification-email": { window: 60, max: 3 },
        "/request-password-reset": { window: 60, max: 3 },
        "/oauth2/register": { window: 60, max: 8 },
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", defaultValue: "member", input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!creatingOwner) return allowMemberSignup ? { data: { ...user, role: "member" } } : false;
            // The one-time owner setup code is the credential for this account.
            return { data: { ...user, role: "owner", emailVerified: true } };
          },
        },
      },
    },
  });
  return auth;
}
