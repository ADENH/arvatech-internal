import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, securityHeaders } from "@/lib/security-headers";

// Better Auth's session cookie; production adds the __Secure- prefix. Presence only: the real check
// (signature, expiry, active user, MFA) happens in getActor on the server.
const SESSION_COOKIES = ["better-auth.session_token", "__Secure-better-auth.session_token"];

function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/masuk" ||
    pathname.startsWith("/masuk/") ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/robots.txt" ||
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico"
  );
}

/**
 * A server action call (POST with a Next-Action header). Not redirected without a cookie: a 307 to /masuk
 * would reach the client as an unreadable action response. The action itself calls requireActor and returns
 * "Sesi Anda berakhir, silakan masuk lagi." as its result.
 */
function isServerAction(request: NextRequest): boolean {
  return request.method === "POST" && request.headers.has("next-action");
}

export function proxy(request: NextRequest): NextResponse {
  const isProd = process.env.NODE_ENV === "production";
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, !isProd);

  let response: NextResponse;
  const { pathname, search } = request.nextUrl;
  if (!isPublicPath(pathname) && !isServerAction(request) && !SESSION_COOKIES.some((name) => request.cookies.has(name))) {
    const url = request.nextUrl.clone();
    url.pathname = "/masuk";
    url.search = "";
    url.searchParams.set("next", pathname + search);
    response = NextResponse.redirect(url);
  } else {
    // Next reads the nonce from the CSP request header and applies it to its own scripts.
    const forwarded = new Headers(request.headers);
    forwarded.set("x-nonce", nonce);
    forwarded.set("x-pathname", pathname + search); // lets server layouts build a "next" param
    forwarded.set("Content-Security-Policy", csp);
    response = NextResponse.next({ request: { headers: forwarded } });
  }

  response.headers.set("Content-Security-Policy", csp);
  for (const [name, value] of Object.entries(securityHeaders(isProd))) response.headers.set(name, value);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
