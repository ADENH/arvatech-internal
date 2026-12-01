import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { magicLink } from "better-auth/plugins/magic-link";
import type { GoogleOptions } from "better-auth/social-providers";
import { db } from "@/db/client";
import { sendMail } from "@/lib/mail";
import { getActorBySessionToken } from "./actor";
import { findActiveUserByCompanyEmail, isActiveUser, isAllowedEmailForUser } from "./allowlist";

const MAGIC_LINK_MINUTES = 10;

/**
 * Mail a sign-in link only to an active user's company email. Unknown or inactive addresses get
 * nothing, and delivery errors are logged, not raised: the endpoint answers identically either way.
 */
async function deliverMagicLink(email: string, url: string): Promise<void> {
  try {
    const found = await findActiveUserByCompanyEmail(db, email);
    if (!found) return;
    const text = [
      "Halo,",
      "",
      `Klik link berikut untuk masuk ke Arvatech Internal. Link berlaku ${MAGIC_LINK_MINUTES} menit dan hanya bisa dipakai sekali.`,
      "",
      url,
      "",
      "Jika Anda tidak meminta link ini, abaikan email ini.",
    ].join("\n");
    const html = `<p>Halo,</p><p>Klik link berikut untuk masuk ke Arvatech Internal. Link berlaku ${MAGIC_LINK_MINUTES} menit dan hanya bisa dipakai sekali.</p><p><a href="${url}">Masuk ke Arvatech Internal</a></p><p>Jika Anda tidak meminta link ini, abaikan email ini.</p>`;
    await sendMail(found.email, "Link masuk Arvatech Internal", text, html);
  } catch (err) {
    // Never log the URL: it carries the sign-in token.
    console.error("magic link delivery failed:", err instanceof Error ? err.message : err);
  }
}

/**
 * Users are created only by `createUserRecord` (CLI / admin service), never by Better Auth. Gates:
 * - magic link: `disableSignUp`, and mail goes only to an active user's company email;
 * - Google: provider `disableSignUp`; `validateUserInfo` refuses every `create-user`, links only to
 *   active users, and on returning sign-in requires the Google email to be the user's company email or
 *   their linked Google email; client-supplied ID tokens are disabled (redirect flow only);
 * - every path: `user.create.before` refuses; `session.create.before` refuses inactive users;
 * - "Hubungkan Google" (`/link-social`) requires an active, MFA-verified session.
 *
 * `google` overrides exist for tests only (to simulate the provider without network).
 */
export function createAuth(opts: { google?: Partial<GoogleOptions> } = {}) {
  return betterAuth({
    database: drizzleAdapter(db, { provider: "pg" }),
    // No emailAndPassword: this app has no passwords.
    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID ?? "",
        clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        disableSignUp: true,
        disableIdTokenSignIn: true,
        // Remember which Google email a linked account has (refreshed on every Google sign-in).
        getAccountFields: (_tokens, info) => (info.email ? { email: info.email.toLowerCase() } : undefined),
        ...opts.google,
      },
    },
    account: {
      additionalFields: { email: { type: "string", required: false } },
      accountLinking: { enabled: true, trustedProviders: ["google"], allowDifferentEmails: true },
    },
    user: {
      validateUserInfo: async ({ user: info, source }) => {
        if (source.action === "create-user") return { error: "signup_disabled" };
        const userId = typeof info.id === "string" ? info.id : "";
        if (!(await isActiveUser(db, userId))) return { error: "access_denied" };
        if (source.action === "sign-in" && !(await isAllowedEmailForUser(db, userId, String(info.email ?? "")))) {
          return { error: "access_denied" };
        }
      },
    },
    databaseHooks: {
      user: { create: { before: async () => false } },
      session: { create: { before: async (s) => ((await isActiveUser(db, s.userId)) ? undefined : false) } },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/link-social") return;
        const found = await getSessionFromCtx(ctx);
        const actor = found ? await getActorBySessionToken(found.session.token) : null;
        if (!actor?.mfaVerified) throw new APIError("FORBIDDEN", { message: "mfa_required" });
      }),
    },
    plugins: [
      magicLink({
        disableSignUp: true,
        expiresIn: MAGIC_LINK_MINUTES * 60,
        storeToken: "hashed",
        sendMagicLink: ({ email, url }) => deliverMagicLink(email, url),
      }),
    ],
  });
}

export const auth = createAuth();
