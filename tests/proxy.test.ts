import { NextRequest } from "next/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { buildCsp, securityHeaders } from "@/lib/security-headers";
import { config, proxy } from "@/proxy";
import nextConfig from "../next.config";

const BASE = "http://localhost:3000";
const req = (path: string, cookie?: string) => new NextRequest(BASE + path, { headers: cookie ? { cookie } : {} });
const nonceOf = (csp: string) => csp.match(/'nonce-([^']+)'/)?.[1];

afterEach(() => vi.unstubAllEnvs());

describe("proxy", () => {
  test("every response carries CSP with a fresh nonce, X-Robots-Tag noindex and DENY", () => {
    const a = proxy(req("/masuk"));
    const b = proxy(req("/masuk"));
    const cspA = a.headers.get("content-security-policy")!;
    const cspB = b.headers.get("content-security-policy")!;
    expect(cspA).toContain("script-src 'self' 'nonce-");
    expect(cspA).toContain("'strict-dynamic'");
    expect(nonceOf(cspA)).toBeTruthy();
    expect(nonceOf(cspA)).not.toBe(nonceOf(cspB));
    expect(a.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(a.headers.get("x-frame-options")).toBe("DENY");
    expect(a.headers.get("x-content-type-options")).toBe("nosniff");
    expect(a.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  });

  test("nonce and CSP are forwarded on the request headers", () => {
    const res = proxy(req("/masuk"));
    // NextResponse.next({ request }) encodes overridden request headers on the response.
    const overridden = res.headers.get("x-middleware-override-headers") ?? "";
    expect(overridden).toContain("x-nonce");
    expect(overridden).toContain("content-security-policy");
    const nonce = res.headers.get("x-middleware-request-x-nonce");
    expect(nonce).toBe(nonceOf(res.headers.get("content-security-policy")!));
  });

  test("redirects carry the security headers too", () => {
    const res = proxy(req("/"));
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
  });

  test("request without session cookie to / redirects to /masuk?next=%2F", () => {
    const res = proxy(req("/"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${BASE}/masuk?next=%2F`);
  });

  test("next keeps path and query", () => {
    const res = proxy(req("/transaksi?bulan=2026-11"));
    expect(res.headers.get("location")).toBe(`${BASE}/masuk?next=%2Ftransaksi%3Fbulan%3D2026-11`);
  });

  test("a Better Auth session cookie (plain or __Secure-) passes through", () => {
    expect(proxy(req("/", "better-auth.session_token=abc.def")).status).toBe(200);
    expect(proxy(req("/", "__Secure-better-auth.session_token=abc.def")).status).toBe(200);
  });

  test("/masuk and /api/auth/* are not redirected", () => {
    for (const p of ["/masuk", "/masuk/totp", "/api/auth/get-session", "/api/auth/magic-link/verify?token=x"]) {
      expect(proxy(req(p)).status, p).toBe(200);
    }
  });

  test("robots.txt is not redirected", () => {
    expect(proxy(req("/robots.txt")).status).toBe(200);
  });

  test("a server action POST without a session cookie passes through (the action answers with its own error)", () => {
    const action = (method: string) =>
      new NextRequest(BASE + "/kas", { method, headers: { "Next-Action": "7f00aa", "content-type": "text/plain" } });
    const res = proxy(action("POST"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    // Only a POST is a server action; a GET carrying the header is still redirected.
    expect(proxy(action("GET")).status).toBe(307);
  });

  test("/masuk-lookalike paths are not exempt", () => {
    expect(proxy(req("/masukx")).status).toBe(307);
  });
});

describe("security headers", () => {
  test("CSP prod has no unsafe-eval; dev adds it", () => {
    expect(buildCsp("n", false)).not.toContain("unsafe-eval");
    expect(buildCsp("n", true)).toContain("'unsafe-eval'");
  });

  test("CSP is exactly the specified policy", () => {
    expect(buildCsp("N", false)).toBe(
      "default-src 'self'; script-src 'self' 'nonce-N' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://lh3.googleusercontent.com; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; object-src 'none'",
    );
  });

  test("HSTS only in production", () => {
    expect(securityHeaders(true)["Strict-Transport-Security"]).toBe("max-age=63072000; includeSubDomains");
    expect(securityHeaders(false)["Strict-Transport-Security"]).toBeUndefined();
    vi.stubEnv("NODE_ENV", "production");
    expect(proxy(req("/masuk")).headers.get("strict-transport-security")).toBe("max-age=63072000; includeSubDomains");
    vi.stubEnv("NODE_ENV", "development");
    expect(proxy(req("/masuk")).headers.get("strict-transport-security")).toBeNull();
  });
});

describe("what the proxy matcher covers", () => {
  const re = new RegExp(`^${config.matcher[0]}$`);
  test("excludes exactly the static asset paths", () => {
    for (const p of ["/_next/static/chunks/a.js", "/_next/image", "/favicon.ico"]) expect(re.test(p), p).toBe(false);
  });
  test("includes pages, auth API and server-action paths", () => {
    for (const p of ["/", "/masuk", "/api/auth/x", "/masuk/totp", "/keamanan/totp", "/robots.txt"]) expect(re.test(p), p).toBe(true);
  });
});

describe("next.config headers() for assets the proxy skips", () => {
  const sources = ["/_next/static/:path*", "/_next/image", "/favicon.ico"];
  const asMap = (h: { key: string; value: string }[]) => Object.fromEntries(h.map((x) => [x.key, x.value]));

  test("static security headers on each source, HSTS only in production", async () => {
    for (const prod of [false, true]) {
      vi.stubEnv("NODE_ENV", prod ? "production" : "development");
      const rules = await nextConfig.headers!();
      expect(rules.map((r) => r.source)).toEqual(sources);
      for (const r of rules) {
        expect(asMap(r.headers)).toEqual(securityHeaders(prod));
        expect("Strict-Transport-Security" in asMap(r.headers)).toBe(prod);
      }
    }
  });
});
