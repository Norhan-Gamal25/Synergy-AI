import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "../globals.css";

/**
 * Root layout — locale-segment aware.
 *
 * This layout wraps all routes under /[locale]/...
 * It reads the `locale` param and sets:
 *   • lang attribute on <html>  (screen readers + search engines)
 *   • dir  attribute on <html>  ("ltr" for English, "rtl" for Arabic)
 *   • correct font variable     (Inter for Latin, Noto Sans Arabic for Arabic)
 *
 * Because `dir` is set at the HTML root, every Tailwind logical property
 * class (ps-*, pe-*, ms-*, me-*, start-*, end-*) and CSS `direction`
 * inheritance automatically applies to the entire subtree — no per-component
 * RTL handling is needed for layout primitives.
 */

import { SUPPORTED_LOCALES, type Locale } from "@/proxy";
import { getDictionary } from "@/lib/i18n";

const interFont = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export async function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  // Next.js typed routes pass dynamic segments as `string`; we narrow
  // to a supported Locale at runtime so the signature stays assignable.
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const dict = await getDictionary(resolveLocale((await params).locale));
  return {
    title: {
      default: dict.meta.appName,
      template: `%s | ${dict.meta.appName}`,
    },
    description: dict.meta.tagline,
  };
}

/** Narrow an arbitrary route param to a supported locale (default "en"). */
function resolveLocale(raw: string): Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(raw)
    ? (raw as Locale)
    : "en";
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const isRTL = locale === "ar";

  return (
    <html
      lang={locale}
      dir={isRTL ? "rtl" : "ltr"}
      /**
       * `suppressHydrationWarning` is needed because the `dir` attribute
       * is computed server-side from the URL param. Without it, React
       * will warn about a mismatch if the client renders before hydration
       * completes (rare, but can happen with aggressive caching).
       */
      suppressHydrationWarning
      className={`${interFont.variable} h-full bg-white text-gray-900 antialiased`}
    >
      <body className="flex h-full min-h-screen flex-col">{children}</body>
    </html>
  );
}
