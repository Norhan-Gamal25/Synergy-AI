/**
 * useChatApi — fetch hook for POST /api/ai/chat.
 *
 * Wraps the Django Ninja /api/v1/ai/chat endpoint (proxied by Next.js to
 * /api/ai/chat) and exposes a typed `sendMessage(params)` function together
 * with reactive `loading` and `error` state.
 *
 * Differences from useAsk
 * -----------------------
 * • Sends `message` + `code` as separate fields (the backend merges them).
 * • Returns `ChatApiResponse` which includes `sentinel_flag: boolean` — a
 *   pre-computed signal the UI can use without inspecting risk_level strings.
 * • Targets /api/ai/chat (the path alias), not /api/v1/agents/ask.
 */

"use client";

import { useState, useCallback } from "react";

// ---------------------------------------------------------------------------
// Types — mirror agents/api.py ChatRequest / ChatResponse schemas
// ---------------------------------------------------------------------------

export interface ChatApiRequest {
  /** UUID of the active SessionLog. */
  session_id: string;
  /** The student's natural-language question or comment. */
  message: string;
  /** Current editor code — may be empty string if the editor is blank. */
  code: string;
  /** Number of prior failed attempts, 0–4. Defaults to 0. */
  struggle_level?: number;
  /** Assignment programming language: python | c | cpp | java | javascript. */
  language?: string;
}

export interface ChatApiResponse {
  session_id: string;
  /** Socratic tutor reply, or the Sentinel refusal message if blocked. */
  tutor_response: string;
  /**
   * True when the Sentinel detected a MEDIUM/HIGH/CRITICAL integrity violation.
   * When true the ChatInterface MUST render the red warning UI.
   */
  sentinel_flag: boolean;
  /** Raw Sentinel risk level: NONE | LOW | MEDIUM | HIGH | CRITICAL */
  risk_level: string;
  /** ALLOW | WARN_STUDENT | NOTIFY_TEACHER | LOCK_SESSION */
  recommended_action: string;
  /** Triggered Sentinel rule IDs, e.g. ["RULE-01", "RULE-03"] */
  flags: string[];
}

// ---------------------------------------------------------------------------
// Hook return type
// ---------------------------------------------------------------------------

export interface UseChatApiReturn {
  /**
   * Submit a message + code snapshot to the pipeline.
   * Resolves with the structured response, or null on network error.
   */
  sendMessage: (params: ChatApiRequest) => Promise<ChatApiResponse | null>;
  /** True while the request is in-flight. */
  loading: boolean;
  /** Last error message, or null when healthy. */
  error: string | null;
  /** Clear the last error (useful when the user edits their message). */
  clearError: () => void;
}

// ---------------------------------------------------------------------------
// Hook implementation
// ---------------------------------------------------------------------------

export function useChatApi(): UseChatApiReturn {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendMessage = useCallback(
    async (params: ChatApiRequest): Promise<ChatApiResponse | null> => {
      setLoading(true);
      setError(null);

      try {
        const res = await fetch("/api/v1/ai/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // Django NinjaAPI requires the CSRF token in this header when
            // csrf=True is set on the NinjaAPI instance.
            "X-CSRFToken": readCsrfCookie(),
          },
          // Include the Django session cookie so the auth backend can
          // identify request.user inside the view.
          credentials: "include",
          body: JSON.stringify({
            session_id: params.session_id,
            message: params.message,
            code: params.code,
            struggle_level: params.struggle_level ?? 0,
            language: params.language ?? "python",
          }),
        });

        if (!res.ok) {
          // Attempt to parse a Django Ninja error envelope; fall back to
          // status text if the body is not JSON.
          let detail: string;
          try {
            const body = await res.json();
            detail = body?.detail ?? body?.message ?? res.statusText;
          } catch {
            detail = res.statusText;
          }
          throw new Error(`${res.status}: ${detail}`);
        }

        const data: ChatApiResponse = await res.json();
        return data;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unknown error");
        return null;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const clearError = useCallback(() => setError(null), []);

  return { sendMessage, loading, error, clearError };
}

// ---------------------------------------------------------------------------
// CSRF cookie helper
// ---------------------------------------------------------------------------

function readCsrfCookie(): string {
  if (typeof document === "undefined") return "";
  const entry = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("csrftoken="));
  return entry ? entry.split("=")[1] : "";
}
