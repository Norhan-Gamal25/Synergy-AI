"use client";

/**
 * WorkspaceShell — client-side orchestrator for the workspace page.
 *
 * Demo-reliable name flow
 * -----------------------
 * The server passes sessionId=null when the student has no session cookie.
 * BUT even if they have a cookie (returning visit), we still want to know
 * their name for the demo. We store the name in localStorage under the key
 * "synergy_student_name". If it's missing, we always show the modal.
 *
 * This means:
 *   • First visit ever        → modal (no cookie, no name)
 *   • New tab, same browser   → no modal (cookie + name in localStorage)
 *   • Cleared localStorage    → modal again (asks for name, reuses session)
 *   • Incognito window        → modal (fresh start)
 */

import { useState, useCallback, useEffect } from "react";
import StudentNameModal from "./StudentNameModal";
import CodeWorkspace from "./CodeWorkspace";
import type { Dictionary } from "../lib/i18n/types";

const NAME_KEY = "synergy_student_name";

interface AssignmentData {
  id: string;
  title: string;
  slug: string;
  subject_type: string;
  description_html: string;
  starter_code: string;
  language: string;
}

interface Props {
  sessionId: string | null;
  assignment: AssignmentData;
  locale: string;
  dict: Dictionary;
}

export default function WorkspaceShell({
  sessionId: initialSessionId,
  assignment,
  locale,
  dict,
}: Props) {
  const [sessionId, setSessionId] = useState<string | null>(initialSessionId);
  // null = not yet checked (SSR), "" = checked but missing, "name" = known
  const [studentName, setStudentName] = useState<string | null>(null);

  // On mount, read name from localStorage (client-only).
  useEffect(() => {
    const saved = localStorage.getItem(NAME_KEY) ?? "";
    setStudentName(saved);
  }, []);

  // Called by StudentNameModal after the student submits their name.
  const handleNameComplete = useCallback(
    async (name: string) => {
      // Persist name so returning visits skip the modal.
      localStorage.setItem(NAME_KEY, name);
      setStudentName(name);

      // If we already have a sessionId (returning student with cookie), done.
      if (sessionId) return;

      // Otherwise create the telemetry session now that we are authenticated.
      try {
        const csrf =
          document.cookie
            .split(";")
            .map((c) => c.trim())
            .find((c) => c.startsWith("csrftoken="))
            ?.split("=")[1] ?? "";

        const res = await fetch("/api/v1/telemetry/sessions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": csrf,
          },
          credentials: "include",
          body: JSON.stringify({
            session_ref: assignment.slug,
            meta: { locale },
            ...(assignment.id ? { assignment_id: assignment.id } : {}),
          }),
        });

        if (res.ok) {
          const data = await res.json();
          setSessionId(data.session_id as string);
          return;
        }
      } catch {
        // Network error — proceed with fallback so student is not blocked.
      }

      // Fallback: client-generated UUID keeps telemetry buffer happy.
      setSessionId(crypto.randomUUID());
    },
    [sessionId, assignment, locale]
  );

  // ── Render logic ─────────────────────────────────────────────────────────

  // Still checking localStorage (avoids SSR/hydration mismatch).
  if (studentName === null) return null;

  // No name yet → show the Cat modal.
  if (!studentName) {
    return <StudentNameModal dict={dict} onComplete={handleNameComplete} />;
  }

  // Have a name but still waiting for sessionId (post-modal flow).
  // Show a brief loading state rather than the workspace with a null session.
  if (!sessionId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-gray-400 text-sm animate-pulse">Starting your session…</p>
      </div>
    );
  }

  // All good — render the workspace.
  return (
    <CodeWorkspace
      sessionId={sessionId}
      problem={{
        title: assignment.title,
        descriptionHtml: assignment.description_html,
        starterCode: assignment.starter_code,
        language: assignment.language || "python",
      }}
      locale={locale}
      assignmentSlug={assignment.slug}
      struggleLevel={0}
      dict={dict}
    />
  );
}