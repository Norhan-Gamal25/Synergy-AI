/**
 * Workspace page — server component.
 *
 * Route: /[locale]/workspace/[sessionRef]
 *
 * The URL segment is the assignment SLUG (e.g. "cs-two-sum",
 * "math-integral"). Responsibilities
 * ----------------
 * 1. Resolves the locale and loads the correct dictionary server-side.
 * 2. Fetches the Assignment from Django (GET /api/v1/assignments/{slug}).
 * 3. Creates a telemetry SessionLog anchored to that assignment.
 * 4. Branches on subject_type — the multi-domain switch:
 *      CS   → <CodeWorkspace>   (Monaco editor + Python Tutor)
 *      MATH → <MathWorkspace>   (KaTeX input + Mathematics Tutor)
 *
 * Error handling
 * --------------
 * If the assignment or session cannot be resolved, the page falls back
 * to a bundled demo problem so the workspace never hard-crashes.
 *
 * Data flow
 * ---------
 * Browser → this server component (fetch assignment + create session) →
 *   <CodeWorkspace | MathWorkspace> (client, holds telemetry + editor state) →
 *   POST /api/v1/agents/ask + /api/v1/ai/chat (Django multi-agent pipeline)
 */

import { cookies } from "next/headers";
import type { Metadata } from "next";

import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/proxy";
import WorkspaceShell from "@/components/WorkspaceShell";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PageProps {
  params: Promise<{
    locale: Locale;
    sessionRef: string;
  }>;
}

interface AssignmentData {
  id: string;
  title: string;
  slug: string;
  subject_type: string;
  description_html: string;
  starter_code: string;
  language: string;
}

/** Bundled fallback used when no matching assignment is in the database. */
const FALLBACK_PROBLEM: AssignmentData = {
  id: "",
  title: "Two Sum",
  slug: "cs-two-sum",
  subject_type: "CS",
  description_html: `
    <p>Given an array of integers <code>nums</code> and an integer <code>target</code>,
    return the indices of the two numbers that add up to <code>target</code>.</p>
    <ul>
      <li>Each input will have exactly one solution.</li>
      <li>You may not use the same element twice.</li>
      <li>Return the answer in any order.</li>
    </ul>
    <pre><code>Input:  nums = [2,7,11,15], target = 9
Output: [0,1]</code></pre>
  `.trim(),
  starter_code: `def two_sum(nums: list[int], target: int) -> list[int]:
    # Your solution here
    pass
`,
  language: "python",
};

// ---------------------------------------------------------------------------
// Page metadata
// ---------------------------------------------------------------------------

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  return {
    title: dict.meta.appName,
    description: dict.meta.tagline,
  };
}

// ---------------------------------------------------------------------------
// Page component
// ---------------------------------------------------------------------------

export default async function WorkspacePage({ params }: PageProps) {
  const { locale, sessionRef } = await params;
  const dict = await getDictionary(locale);

  const cookieHeader = (await cookies()).toString();
  const apiBase = process.env.DJANGO_API_URL ?? "http://127.0.0.1:8000";

  // ── Step 1: resolve the assignment by slug ──────────────────────────────
  let assignment: AssignmentData = FALLBACK_PROBLEM;

  try {
    const res = await fetch(`${apiBase}/api/v1/assignments/${encodeURIComponent(sessionRef)}`, {
      // Public endpoint — no cookie needed, but we forward it anyway so
      // authenticated professors see draft assignments in future.
      headers: { Cookie: cookieHeader },
      cache: "no-store",
    });

    if (res.ok) {
      assignment = (await res.json()) as AssignmentData;
    } else if (res.status !== 404) {
      console.error(`[WorkspacePage] Assignment lookup '${sessionRef}' → ${res.status}`);
    }
  } catch (err) {
    console.error("[WorkspacePage] Network error fetching assignment:", err);
  }

  // ── Step 2: try to create a telemetry session ────────────────────────────
  // If the student has no session cookie (not logged in) the backend returns
  // 401. We pass sessionId=null to the client and let WorkspaceShell show the
  // StudentNameModal, which calls /guest-login then creates the session
  // client-side — no redirect needed.
  let sessionId: string | null = null;

  if (cookieHeader.includes("sessionid=")) {
    try {
      const res = await fetch(`${apiBase}/api/v1/telemetry/sessions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader,
          "X-CSRFToken": extractCsrfToken(cookieHeader),
        },
        cache: "no-store",
        body: JSON.stringify({
          session_ref: sessionRef,
          meta: { locale },
          ...(assignment.id ? { assignment_id: assignment.id } : {}),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        sessionId = data.session_id as string;
      } else {
        console.error(
          `[WorkspacePage] Failed to create session for ref '${sessionRef}': ${res.status}`
        );
      }
    } catch (err) {
      console.error("[WorkspacePage] Network error creating session:", err);
    }
  }

  // ── Step 3: render the subject-specific workspace ────────────────────────
  // WorkspaceShell is a client component that:
  //   • Shows StudentNameModal when sessionId is null (anonymous student)
  //   • After guest-login completes, creates the telemetry session client-side
  //   • Then renders CodeWorkspace / MathWorkspace with the real session UUID
  return (
    <WorkspaceShell
      sessionId={sessionId}
      assignment={assignment}
      locale={locale}
      dict={dict}
    />
  );
}

// ---------------------------------------------------------------------------
// CSRF helper (server-side)
// ---------------------------------------------------------------------------

function extractCsrfToken(cookieHeader: string): string {
  const match = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("csrftoken="));
  return match ? match.split("=")[1] : "";
}
