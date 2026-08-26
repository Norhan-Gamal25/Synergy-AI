/**
 * Locale home page — /[locale]
 *
 * Shows all published assignments as clickable cards. Students click a card
 * and go straight to the workspace (no login). A small "Professor Login"
 * link at the bottom leads professors to their dedicated login page.
 *
 * Assignments are fetched server-side so the page is fully rendered on first
 * load — no loading spinners on the student's screen.
 */

import type { Metadata } from "next";
import type { Locale } from "@/proxy";
import { getDictionary } from "@/lib/i18n";

interface PageProps {
  params: Promise<{ locale: Locale }>;
}

interface AssignmentCard {
  id: string;
  title: string;
  slug: string;
  subject_type: string;
  max_points: number;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  return {
    title: dict.meta.appName,
    description: dict.meta.tagline,
  };
}

export default async function HomePage({ params }: PageProps) {
  const { locale } = await params;
  const dict = await getDictionary(locale);

  // Fetch published assignments server-side (public endpoint — no cookie needed).
  const apiBase = process.env.DJANGO_API_URL ?? "http://127.0.0.1:8000";
  let assignments: AssignmentCard[] = [];
  try {
    const res = await fetch(`${apiBase}/api/v1/assignments/`, { cache: "no-store" });
    if (res.ok) assignments = (await res.json()) as AssignmentCard[];
  } catch {
    // Backend unreachable — show empty state gracefully.
  }

  return (
    <main className="min-h-screen bg-gray-50">
      {/* ── Header ── */}
      <header className="border-b border-gray-200 bg-white px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-900 text-white text-sm font-bold select-none">
            S
          </div>
          <span className="text-lg font-semibold text-gray-900">{dict.meta.appName}</span>
        </div>
        <a
          href={`/${locale === "ar" ? "en" : "ar"}`}
          className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
        >
          {dict.nav.switchLanguage}
        </a>
      </header>

      {/* ── Hero ── */}
      <section className="px-6 py-12 text-center">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">{dict.home.heroTitle}</h1>
        <p className="text-gray-500 max-w-md mx-auto">{dict.home.heroSubtitle}</p>
      </section>

      {/* ── Assignment grid ── */}
      <section className="px-6 pb-16 max-w-4xl mx-auto">
        {assignments.length === 0 ? (
          <p className="text-center text-gray-400 py-16">{dict.home.noAssignments}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {assignments.map((a) => (
              <a
                key={a.id}
                href={`/${locale}/workspace/${a.slug}`}
                className={[
                  "group flex flex-col rounded-xl border bg-white p-5 shadow-sm",
                  "hover:border-gray-900 hover:shadow-md transition-all",
                ].join(" ")}
              >
                {/* Subject badge */}
                <span
                  className={[
                    "mb-3 self-start rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    "bg-blue-100 text-blue-700",
                  ].join(" ")}
                >{dict.home.subjectCS}
                </span>

                <h2 className="flex-1 text-sm font-semibold text-gray-900 leading-snug mb-4">
                  {a.title}
                </h2>

                <span className="text-xs font-medium text-gray-400 group-hover:text-gray-900 transition-colors">
                  {dict.home.startAssignment}
                </span>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* ── Professor login footer link ── */}
      <footer className="border-t border-gray-200 py-6 text-center">
        <a
          href={`/${locale}/professor-login`}
          className="text-sm text-gray-400 hover:text-gray-700 underline underline-offset-4 transition-colors"
        >
          {dict.home.professorLoginLink}
        </a>
      </footer>
    </main>
  );
}

