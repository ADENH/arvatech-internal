import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { account, session, user } from "@/db/schema";
import { seedUser } from "../helpers/actors";
import { resetDb, testDb } from "../helpers/db";

// No real email in tests: replace the transport boundary.
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn(async () => {}) }));
// requireActor reads the incoming request headers through next/headers.
const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));

import { sendMail } from "@/lib/mail";
import { auth, createAuth, flushMagicLinkDeliveries } from "@/lib/auth/auth";
import { getActor, requireActor } from "@/lib/auth/actor";
import { createUserRecord } from "@/lib/auth/user-record";

const mailed = vi.mocked(sendMail);

// Refusals are logged by Better Auth; keep test output clean but fail on any other console error/warning.
let consoleSpies: MockInstance[] = [];
beforeEach(() => {
  consoleSpies = [vi.spyOn(console, "error").mockImplementation(() => {}), vi.spyOn(console, "warn").mockImplementation(() => {})];
});
afterEach(() => {
  const unexpected = consoleSpies.flatMap((spy) => spy.mock.calls).filter((args) => !String(args[0]).includes("[Better Auth]"));
  consoleSpies.forEach((spy) => spy.mockRestore());
  expect(unexpected).toEqual([]);
});

/** Turn a response's Set-Cookie headers into the Cookie header a browser would send back. */
function cookieHeaders(res: Headers): Headers {
  return new Headers({ cookie: res.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
}

/** Request a link and wait for the background delivery (lookup + send) to finish. */
async function requestLink(email: string) {
  const res = await auth.api.signInMagicLink({ body: { email }, headers: new Headers() });
  await flushMagicLinkDeliveries();
  return res;
}

function tokenFromLastMail(): string {
  const text = mailed.mock.calls.at(-1)?.[2] ?? "";
  const url = text.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error("no link in mail");
  return new URL(url).searchParams.get("token")!;
}

async function openLink(token: string): Promise<Headers> {
  const { headers } = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers(), returnHeaders: true });
  return cookieHeaders(headers);
}

async function signInWithLink(email: string): Promise<Headers> {
  await requestLink(email);
  return openLink(tokenFromLastMail());
}

/** An unsigned Google ID token; only accepted by test instances that skip signature checks. */
function idToken(sub: string, email: string, emailVerified = true): string {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "https://accounts.google.com", aud: "test", sub, email, email_verified: emailVerified, name: "Google Name", iat: now, exp: now + 600 };
  return `${enc({ alg: "RS256", typ: "JWT" })}.${enc(claims)}.c2ln`;
}

describe("magic link", () => {
  beforeEach(async () => {
    await resetDb();
    mailed.mockClear();
    request.headers = new Headers();
  });

  test("unknown or inactive email: same response as a registered one, and no email is sent", async () => {
    await seedUser("viewer", { email: "budi@arvatech.test" });
    await seedUser("viewer", { email: "siti@arvatech.test", active: false });

    const known = await requestLink("budi@arvatech.test");
    expect(mailed).toHaveBeenCalledTimes(1);
    mailed.mockClear();

    expect(await requestLink("orang@lain.test")).toEqual(known);
    expect(await requestLink("siti@arvatech.test")).toEqual(known);
    expect(mailed).not.toHaveBeenCalled();
  });

  test("registered user (any case): one email to the stored address; the link signs in pending MFA", async () => {
    const a = await seedUser("viewer", { email: "budi@arvatech.test", name: "Budi" });
    await requestLink("Budi@ARVATECH.test");
    expect(mailed).toHaveBeenCalledTimes(1);
    expect(mailed.mock.calls[0][0]).toBe("budi@arvatech.test");

    const cookie = await openLink(tokenFromLastMail());
    const actor = await getActor(cookie);
    expect(actor).toMatchObject({ id: a.id, name: "Budi", role: "viewer", mfaVerified: false, totpEnrolled: false });
    expect(actor!.sessionId).not.toBe(a.sessionId);

    request.headers = cookie;
    await expect(requireActor()).rejects.toMatchObject({ code: "mfa_required" });
    await expect(requireActor({ allowPendingMfa: true })).resolves.toMatchObject({ id: a.id });

    await testDb.update(session).set({ mfaVerified: true }).where(eq(session.id, actor!.sessionId));
    await expect(requireActor()).resolves.toMatchObject({ id: a.id, mfaVerified: true });
    await expect(requireActor({ min: "editor" })).rejects.toMatchObject({ code: "forbidden" });

    await testDb.update(user).set({ active: false }).where(eq(user.id, a.id));
    expect(await getActor(cookie)).toBeNull();
    await expect(requireActor()).rejects.toMatchObject({ code: "unauthenticated" });
  });

  test("a user registered with createUserRecord (first admin) signs in by link", async () => {
    const id = await createUserRecord(testDb, { email: "Ade@Arvatech.test", name: "Ade", role: "admin" });
    const cookie = await signInWithLink("ade@arvatech.test");
    expect(await getActor(cookie)).toMatchObject({ id, role: "admin", mfaVerified: false });
    const [row] = await testDb.select().from(user).where(eq(user.id, id));
    expect(row.emailVerified).toBe(true);
  });

  test("the response never waits for SMTP; the email still goes out", async () => {
    await seedUser("viewer", { email: "budi@arvatech.test" });
    let finished = false;
    mailed.mockImplementationOnce(() => new Promise<void>((resolve) => setTimeout(() => ((finished = true), resolve()), 500)));

    expect(await auth.api.signInMagicLink({ body: { email: "budi@arvatech.test" }, headers: new Headers() })).toEqual({ status: true });
    expect(finished).toBe(false);

    await flushMagicLinkDeliveries();
    expect(finished).toBe(true);
    expect(mailed).toHaveBeenCalledTimes(1);
    expect(mailed.mock.calls[0][0]).toBe("budi@arvatech.test");
  });

  test("a failed send is logged and invisible to the requester", async () => {
    await seedUser("viewer", { email: "budi@arvatech.test" });
    mailed.mockRejectedValueOnce(new Error("smtp down"));

    expect(await requestLink("budi@arvatech.test")).toEqual({ status: true });
    const errorSpy = consoleSpies[0];
    expect(errorSpy.mock.calls).toContainEqual(["magic link delivery failed:", "smtp down"]);
    errorSpy.mockClear(); // expected log, not an unexpected one
  });

  test("no cookie → no actor", async () => {
    expect(await getActor(new Headers())).toBeNull();
    await expect(requireActor()).rejects.toMatchObject({ code: "unauthenticated" });
  });

  test("a link issued before deactivation cannot sign in", async () => {
    const a = await seedUser("editor", { email: "budi@arvatech.test" });
    await testDb.delete(session).where(eq(session.userId, a.id));
    await requestLink("budi@arvatech.test");
    await testDb.update(user).set({ active: false }).where(eq(user.id, a.id));

    await expect(openLink(tokenFromLastMail())).rejects.toThrow();
    expect(await testDb.select().from(session)).toHaveLength(0);
  });
});

describe("Google", () => {
  // The production instance only accepts the OAuth redirect flow (needs Google). This instance has the
  // same gates but accepts an unsigned ID token, so the provider identity can be simulated.
  const testAuth = createAuth({ google: { disableIdTokenSignIn: false, verifyIdToken: async () => true } });

  /** Sign in with a (simulated) Google identity; returns the new session token. */
  async function googleSignIn(sub: string, email: string, emailVerified = true): Promise<string> {
    const res = await testAuth.api.signInSocial({
      body: { provider: "google", idToken: { token: idToken(sub, email, emailVerified) } },
      headers: new Headers(),
    });
    if (!("token" in res) || !res.token) throw new Error("no session token");
    return res.token;
  }


  beforeEach(async () => {
    await resetDb();
    mailed.mockClear();
  });

  test("production instance refuses client-supplied ID tokens", async () => {
    await seedUser("viewer", { email: "budi@arvatech.test" });
    await expect(
      auth.api.signInSocial({ body: { provider: "google", idToken: { token: idToken("sub-1", "budi@arvatech.test") } }, headers: new Headers() }),
    ).rejects.toThrow();
  });

  test("unknown Google email is refused and creates nothing", async () => {
    await expect(googleSignIn("sub-x", "orang@gmail.test")).rejects.toThrow();
    expect(await testDb.select().from(user)).toHaveLength(0);
    expect(await testDb.select().from(account)).toHaveLength(0);
    expect(await testDb.select().from(session)).toHaveLength(0);
  });

  test("company email of an active user signs in and records the Google email", async () => {
    const a = await seedUser("editor", { email: "budi@arvatech.test" });
    const token = await googleSignIn("sub-1", "Budi@arvatech.test");
    const [s] = await testDb.select().from(session).where(eq(session.token, token));
    expect(s).toMatchObject({ userId: a.id, mfaVerified: false });
    const [acc] = await testDb.select().from(account).where(eq(account.userId, a.id));
    expect(acc).toMatchObject({ providerId: "google", accountId: "sub-1", email: "budi@arvatech.test" });
  });

  test("a Google identity whose email is not verified by Google never links or signs in", async () => {
    const a = await seedUser("editor", { email: "budi@arvatech.test" });
    await testDb.delete(session).where(eq(session.userId, a.id));
    await expect(googleSignIn("sub-attacker", "budi@arvatech.test", false)).rejects.toThrow();
    expect(await testDb.select().from(session)).toHaveLength(0);
    expect(await testDb.select().from(account)).toHaveLength(0);
  });

  test("a user registered with createUserRecord signs in with Google on the company email", async () => {
    const id = await createUserRecord(testDb, { email: "ade@arvatech.test", name: "Ade", role: "admin" });
    const token = await googleSignIn("sub-ade", "ade@arvatech.test");
    const [s] = await testDb.select().from(session).where(eq(session.token, token));
    expect(s).toMatchObject({ userId: id, mfaVerified: false });
  });

  test("company email of an inactive user is refused", async () => {
    const a = await seedUser("editor", { email: "budi@arvatech.test", active: false });
    await testDb.delete(session).where(eq(session.userId, a.id));
    await expect(googleSignIn("sub-1", "budi@arvatech.test")).rejects.toThrow();
    expect(await testDb.select().from(session)).toHaveLength(0);
  });

  test("linked Google email signs in; refused once inactive or when Google reports another email", async () => {
    const a = await seedUser("viewer", { email: "andi@arvatech.test" });
    await testDb.insert(account).values({ id: randomUUID(), accountId: "sub-andi", providerId: "google", userId: a.id, email: "andi.pribadi@gmail.test" });

    expect(await googleSignIn("sub-andi", "andi.pribadi@gmail.test")).toBeTruthy();

    await expect(googleSignIn("sub-andi", "lain@gmail.test")).rejects.toThrow();

    await testDb.update(user).set({ active: false }).where(eq(user.id, a.id));
    await expect(googleSignIn("sub-andi", "andi.pribadi@gmail.test")).rejects.toThrow();
  });

  test("Hubungkan Google: linking a different email needs an MFA-verified session", async () => {
    const a = await seedUser("viewer", { email: "andi@arvatech.test" });
    const cookie = await signInWithLink("andi@arvatech.test");
    const link = (emailVerified = true) =>
      testAuth.api.linkSocialAccount({
        body: { provider: "google", idToken: { token: idToken("sub-andi", "andi.pribadi@gmail.test", emailVerified) } },
        headers: cookie,
      });

    await expect(link()).rejects.toMatchObject({ statusCode: 403 });
    expect(await testDb.select().from(account).where(eq(account.userId, a.id))).toHaveLength(0);

    const actor = await getActor(cookie);
    await testDb.update(session).set({ mfaVerified: true }).where(eq(session.id, actor!.sessionId));
    await expect(link(false)).rejects.toThrow(); // Google must vouch for the email even when linking explicitly
    expect(await testDb.select().from(account).where(eq(account.userId, a.id))).toHaveLength(0);
    await link();
    const [acc] = await testDb.select().from(account).where(eq(account.userId, a.id));
    expect(acc).toMatchObject({ providerId: "google", accountId: "sub-andi", email: "andi.pribadi@gmail.test" });

    const token = await googleSignIn("sub-andi", "andi.pribadi@gmail.test");
    const [s] = await testDb.select().from(session).where(eq(session.token, token));
    expect(s.userId).toBe(a.id);
  });
});

describe("no self-registration", () => {
  beforeEach(async () => {
    await resetDb();
    mailed.mockClear();
  });

  test("user creation through Better Auth sign-up is refused", async () => {
    // Email/password is not configured at all.
    await expect(
      auth.api.signUpEmail({ body: { email: "baru@lain.test", password: "panjang-sekali-123", name: "Baru" } }),
    ).rejects.toThrow();
    await expect(auth.api.signInEmail({ body: { email: "baru@lain.test", password: "panjang-sekali-123" } })).rejects.toThrow();

    // Even with Google's own sign-up switch turned off, user creation itself is refused
    // (validateUserInfo "create-user" and databaseHooks.user.create.before).
    const openGoogle = createAuth({ google: { disableIdTokenSignIn: false, verifyIdToken: async () => true, disableSignUp: false } });
    await expect(
      openGoogle.api.signInSocial({ body: { provider: "google", idToken: { token: idToken("sub-new", "baru@gmail.test") } }, headers: new Headers() }),
    ).rejects.toThrow();
    const hook = (await auth.$context).options.databaseHooks?.user?.create?.before;
    expect(await hook?.()).toBe(false);

    // A magic link whose user no longer exists does not sign the address up.
    await seedUser("viewer", { email: "budi@arvatech.test" });
    await requestLink("budi@arvatech.test");
    await testDb.delete(user);
    await expect(openLink(tokenFromLastMail())).rejects.toThrow();

    expect(await testDb.select().from(user)).toHaveLength(0);
    expect(await testDb.select().from(account)).toHaveLength(0);
  });
});
