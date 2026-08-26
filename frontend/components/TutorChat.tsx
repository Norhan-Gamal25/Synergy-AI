"use client";

/**
 * TutorChat — interactive Socratic tutor panel.
 *
 * Renders inside the right-hand column of CodeWorkspace.
 * Students type a question, hit Send (or Ctrl+Enter), and the
 * multi-agent pipeline response appears in the chat thread.
 *
 * State machine
 * -------------
 *  idle      → user types a question, hits Send
 *  loading   → request in-flight; spinner shown, input disabled
 *  response  → tutor_response rendered in thread; cleared/blocked banner shown
 *  error     → error message shown inline; user can retry
 *
 * The component does NOT call the API directly — it uses the `ask` callback
 * passed from CodeWorkspace so the parent can coordinate telemetry state.
 */

import { useState, useRef, useEffect, useCallback, KeyboardEvent } from "react";
import type { AskResponse } from "../lib/useAsk";
import type { Dictionary } from "../lib/i18n/types";

// ---------------------------------------------------------------------------
// Message types
// ---------------------------------------------------------------------------

type MessageRole = "student" | "tutor" | "system";

interface ChatMessage {
  id: number;
  role: MessageRole;
  text: string;
  /** Risk level from the Sentinel — only set for tutor messages */
  riskLevel?: string;
  /** Was this message blocked by the Sentinel? */
  blocked?: boolean;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface TutorChatProps {
  /** UUID of the active SessionLog */
  sessionId: string;
  /** Current struggle level tracked by the parent */
  struggleLevel: number;
  /** Called when the user submits a question — returns the pipeline response */
  onAsk: (query: string) => Promise<AskResponse | null>;
  /** True while a request is in-flight (passed from parent's useAsk) */
  loading: boolean;
  /** Translated strings */
  dict: Dictionary;
}

// ---------------------------------------------------------------------------
// Sentinel risk badge colours
// ---------------------------------------------------------------------------

const RISK_COLOURS: Record<string, string> = {
  NONE:     "bg-green-100 text-green-800",
  LOW:      "bg-yellow-100 text-yellow-800",
  MEDIUM:   "bg-orange-100 text-orange-800",
  HIGH:     "bg-red-100 text-red-700",
  CRITICAL: "bg-red-600 text-white",
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

let _msgId = 0;
function nextId() { return ++_msgId; }

export default function TutorChat({
  sessionId: _sessionId,
  struggleLevel,
  onAsk,
  loading,
  dict,
}: TutorChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-scroll to newest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ── Submit handler ─────────────────────────────────────────────────────────
  const handleSubmit = useCallback(async () => {
    const trimmed = query.trim();
    if (!trimmed || loading) return;

    // Add student message immediately for snappy feel
    setMessages((prev) => [
      ...prev,
      { id: nextId(), role: "student", text: trimmed },
    ]);
    setQuery("");
    setError(null);

    const result = await onAsk(trimmed);

    if (!result) {
      setError(dict.tutor.networkError);
      return;
    }

    // Sentinel blocked — show system notice
    if (!result.cleared) {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: "system",
          text: dict.tutor.refusedBySentinel,
          riskLevel: result.risk_level,
          blocked: true,
        },
      ]);
      return;
    }

    setMessages((prev) => [
      ...prev,
      {
        id: nextId(),
        role: "tutor",
        text: result.tutor_response || dict.tutor.emptyResponse,
        riskLevel: result.risk_level,
      },
    ]);
  }, [query, loading, onAsk, dict]);

  // ── Ctrl+Enter / Cmd+Enter submit ─────────────────────────────────────────
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void handleSubmit();
      }
    },
    [handleSubmit]
  );

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-full flex-col">

      {/* ── Thread ── */}
      <div
        className="flex-1 overflow-y-auto space-y-3 p-4"
        aria-live="polite"
        aria-label={dict.a11y.tutorRegion}
      >
        {messages.length === 0 && (
          <p className="text-xs text-gray-400 text-center pt-8">
            {dict.tutor.inputPlaceholder}
          </p>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={[
              "flex flex-col gap-1",
              msg.role === "student" ? "items-end" : "items-start",
            ].join(" ")}
          >
            {/* Bubble */}
            <div
              className={[
                "max-w-[90%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words",
                msg.role === "student"
                  ? "bg-synergy-500 text-white"
                  : msg.role === "system"
                  ? "bg-red-50 border border-red-200 text-red-800"
                  : "bg-gray-100 text-gray-900",
              ].join(" ")}
            >
              {msg.text}
            </div>

            {/* Risk badge (tutor and system messages only) */}
            {msg.riskLevel && msg.riskLevel !== "NONE" && (
              <span
                className={[
                  "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                  RISK_COLOURS[msg.riskLevel] ?? "bg-gray-100 text-gray-600",
                ].join(" ")}
              >
                {dict.tutor.riskLabel}: {msg.riskLevel}
              </span>
            )}
          </div>
        ))}

        {/* Loading indicator */}
        {loading && (
          <div className="flex items-start gap-2">
            <div className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-400">
              <span className="animate-pulse">{dict.tutor.thinking}</span>
            </div>
          </div>
        )}

        {/* Error message */}
        {error && (
          <p className="text-xs text-red-600 text-center">{error}</p>
        )}

        {/* Scroll anchor */}
        <div ref={bottomRef} />
      </div>

      {/* ── Struggle level indicator ── */}
      {struggleLevel > 0 && (
        <div className="border-t border-gray-100 px-4 py-1.5 text-xs text-gray-400">
          {dict.tutor.struggleLevelLabel}: {struggleLevel}/4
        </div>
      )}

      {/* ── Input area ── */}
      <div className="border-t border-gray-200 p-3">
        <div className="flex flex-col gap-2">
          <textarea
            ref={textareaRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={dict.tutor.inputPlaceholder}
            disabled={loading}
            rows={3}
            aria-label={dict.tutor.inputPlaceholder}
            className={[
              "w-full resize-none rounded-md border border-gray-300 bg-white",
              "px-3 py-2 text-sm text-gray-900 placeholder-gray-400",
              "focus:border-synergy-500 focus:outline-none focus:ring-1 focus:ring-synergy-500",
              "disabled:bg-gray-50 disabled:text-gray-400",
            ].join(" ")}
          />
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={loading || !query.trim()}
            className={[
              "self-end rounded px-4 py-1.5 text-xs font-semibold",
              "bg-synergy-500 text-white",
              "hover:bg-synergy-600 transition-colors",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-synergy-500",
            ].join(" ")}
          >
            {loading ? dict.tutor.thinking : dict.tutor.sendButton}
          </button>
        </div>
      </div>
    </div>
  );
}
