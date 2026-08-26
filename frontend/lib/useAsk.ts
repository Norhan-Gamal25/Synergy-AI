/**
 * useAsk — React hook that submits a student query to the multi-agent pipeline.
 *
 * Wraps POST /api/v1/agents/ask and exposes a simple
 * `ask(query)` function plus reactive loading / error state.
 *
 * The hook does NOT manage conversation history — that lives in TutorChat.
 * It is purely concerned with one request/response cycle.
 */

"use client";

import { useState, useCallback } from "react";

// ---------------------------------------------------------------------------
// Types mirroring agents/api.py schemas
// ---------------------------------------------------------------------------

export interface AskRequest {
  session_id: string;
  student_query: string;
  struggle_level?: number; // 0–4, default 0
  language?: string; // assignment programming language, default "python"
}

export interface AskResponse {
  session_id: string;
  route: string;
  cleared: boolean;
  risk_level: string;
  recommended_action: string;
  flags: string[];
  tutor_response: string;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface UseAskReturn {
  /** Submit a query to the pipeline. Resolves with the pipeline response. */
  ask: (request: AskRequest) => Promise<AskResponse | null>;
  /** True while the request is in-flight. */
  loading: boolean;
  /** Last network/parsing error message, or null. */
  error: string | null;
}

export function useAsk(): UseAskReturn {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(async (request: AskRequest): Promise<AskResponse | null> => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/v1/agents/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Django CSRF: the cookie is read by the server; the header is
          // expected by NinjaAPI when csrf=True.
          "X-CSRFToken": getCsrfToken(),
        },
        credentials: "include", // send session cookie
        body: JSON.stringify({
          session_id: request.session_id,
          student_query: request.student_query,
          struggle_level: request.struggle_level ?? 0,
          language: request.language ?? "python",
        }),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => response.statusText);
        throw new Error(`${response.status}: ${text}`);
      }

      const data: AskResponse = await response.json();
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  return { ask, loading, error };
}

// ---------------------------------------------------------------------------
// CSRF helper
// ---------------------------------------------------------------------------

function getCsrfToken(): string {
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("csrftoken="));
  return match ? match.split("=")[1] : "";
}
