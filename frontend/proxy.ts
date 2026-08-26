/**
 * Next.js 16 Proxy — i18n locale detection and routing.
 * (Renamed from middleware.ts — Next.js 16 uses "proxy" convention.)
 *
 * Strategy
 * --------
 * Every request that does NOT already have a locale prefix is redirected
 * to the correct locale URL using this priority chain:
 *
 *   1. `NEXT_LOCALE` cookie  (set when user manually switches language)
 *   2. `Accept-Language` header  (browser preference)
 *   3. Default locale: `en`
 *
 * Supported locales:  en (LTR)  |  ar (RTL)
 *
 * URL shapes
 * ----------
 *   /                        → redirect → /en  (or /ar via cookie/header)
 *   /en/workspace/exam-42    → served as-is
 *   /ar/workspace/exam-42    → served as-is; layout sets dir="rtl"
 *
 * Public paths (/_next/*, /api/*, /favicon.ico) are excluded so that
 * static assets and API routes are never locale-prefixed.
 */

import { NextRequest, NextResponse } from "next/server";

export const SUPPORTED_LOCALES = ["en", "ar"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/** Returns true when the pathname already starts with a supported locale. */
function hasLocalePrefix(pathname: string): boolean {
  return SUPPORTED_LOCALES.some(
    (locale) =>
      pathname.startsWith(`/${locale}/`) || pathname === `/${locale}`
  );
}

/**
 * Negotiate locale from request headers and cookies.
 * Returns the best matching supported locale.
 */
function negotiateLocale(request: NextRequest): Locale {
  // 1. Cookie wins — user's explicit choice persists across sessions.
  const cookie = request.cookies.get("NEXT_LOCALE")?.value;
  if (cookie && SUPPORTED_LOCALES.includes(cookie as Locale)) {
    return cookie as Locale;
  }

  // 2. Accept-Language header — pick first matching supported locale.
  const acceptLanguage = request.headers.get("accept-language") ?? "";
  for (const segment of acceptLanguage.split(",")) {
    const lang = segment.split(";")[0].trim().toLowerCase().slice(0, 2);
    if (SUPPORTED_LOCALES.includes(lang as Locale)) {
      return lang as Locale;
    }
  }

  return DEFAULT_LOCALE;
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  // ── Django Admin + uploaded media: reverse-proxy to Django ─────────────
  // Middleware rewrites preserve the path byte-for-byte (trailing slashes
  // included), which Django Admin requires and config-rewrites mangle.
  if (
    process.env.DJANGO_API_URL &&
    (pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/media/") || pathname.startsWith("/static/admin/") || pathname.startsWith("/static/rest_framework/"))
  ) {
    const target = new URL(pathname, process.env.DJANGO_API_URL);
    return NextResponse.rewrite(target);
  }

  // Skip middleware for Next.js internals, static files, API routes,
  // and anything already handed to the reverse-proxy above.
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/media") ||
    pathname.startsWith("/static/admin") ||
    pathname.startsWith("/static/rest_framework") ||
    pathname.includes(".") // static files (favicon.ico, robots.txt, etc.)
  ) {
    return NextResponse.next();
  }

  if (hasLocalePrefix(pathname)) {
    return NextResponse.next();
  }

  // Redirect to locale-prefixed URL.
  const locale = negotiateLocale(request);
  const redirectUrl = request.nextUrl.clone();
  redirectUrl.pathname = `/${locale}${pathname}`;
  return NextResponse.redirect(redirectUrl);
}

export const config = {
  // Run proxy on all routes except static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
