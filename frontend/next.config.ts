import type { NextConfig } from "next";

/**
 * Next.js 16 configuration for Synergy AI — Student Interface
 *
 * Turbopack is the default bundler in Next.js 16.
 * The webpack config has been migrated to turbopack equivalents.
 *
 * i18n strategy: App Router + middleware-based locale detection.
 * The built-in `i18n` key is NOT used here (it belongs to the Pages Router).
 * Instead, locale is embedded in the URL segment: /[locale]/...
 *   • /en/workspace/exam-42
 *   • /ar/workspace/exam-42  ← RTL layout applied via dir="rtl" on <html>
 *
 * RTL support:
 *   • `dir` attribute set on <html> in layout.tsx based on locale param.
 *   • Tailwind `tailwindcss-rtl` plugin provides logical-property utilities
 *     (ps-*, pe-*, ms-*, me-*) that flip automatically with dir="rtl".
 */
const DJANGO_API_URL = process.env.DJANGO_API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Output standalone bundle — compatible with Docker / Cloud Foundry deploys.
  output: "standalone",

  // Django Admin lives behind our /admin rewrite and REQUIRES trailing
  // slashes (/admin/login/). Next must not 308-normalize them away.
  skipTrailingSlashRedirect: true,

  experimental: {
    serverActions: {
      allowedOrigins: ["localhost:3000"],
    },
  },

  // ---------------------------------------------------------------------------
  // API proxy rewrites — all /api/* browser requests are forwarded to Django.
  //
  // This removes the need for CORS configuration during development and keeps
  // the Django session cookie on a single origin.
  //
  // /api/v1/**       → Django Ninja REST API
  // /admin/**        → Django Admin (professor console) on the SAME domain —
  //                    one login cookie, one public URL, no port juggling.
  // /media/**        → Professor-uploaded lecture PDFs (FileField storage)
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // /api/** is proxied via config rewrites (no trailing-slash sensitivity).
  // /admin and /media are proxied in proxy.ts (middleware) instead — they
  // REQUIRE byte-exact trailing slashes that config rewrites mangle.
  // ---------------------------------------------------------------------------
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${DJANGO_API_URL}/api/:path*`,
      },
    ];
  },

  // Turbopack config (default bundler in Next.js 16).
  // SVG loader via @svgr/webpack is handled with the loaderFile rule.
  // Monaco server-side exclusion is handled via serverExternalPackages.
  turbopack: {
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.tsx",
      },
    },
  },

  // Prevent Monaco from being bundled on the server side.
  serverExternalPackages: ["monaco-editor"],


  // Security headers applied to every response.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
