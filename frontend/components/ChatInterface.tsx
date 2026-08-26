"use client";

/**
 * ChatInterface â€” student-facing chat panel wired to POST /api/ai/chat.
 *
 * This is the primary chat component for the workspace. It differs from the
 * earlier TutorChat in one key way: it receives the student's **live code
 * state** from the parent (CodeWorkspace) and sends it with every message,
 * giving the multi-agent pipeline full context about what the student has
 * written so far.
 *
 * Sentinel warning UI
 * -------------------
 * When the Django pipeline returns `sentinel_flag: true` (MEDIUM/HIGH/CRITICAL
 * risk level), the response is rendered as a full-width red integrity banner
 * rather than a normal tutor bubble. The banner communicates:
 *   â€¢ What was detected (risk_level + triggered rule IDs)
 *   â€¢ What action will be taken (recommended_action)
 *   â€¢ A hard visual break so the student cannot mistake it for normal feedback
 *
 * Risk levels that do NOT trigger the flag (NONE, LOW) are surfaced only as
 * a small subdued badge â€” no disruptive banner.
 *
 * Layout
 * ------
 *  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
 *  â”‚  [message thread â€” scrollable]         â”‚
 *  â”‚    student bubble (right-aligned)      â”‚
 *  â”‚    tutor bubble   (left-aligned)       â”‚
 *  â”‚    âš  SENTINEL WARNING (full-width red) â”‚
 *  â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤
 *  â”‚  [code snapshot badge â€” optional]      â”‚
 *  â”‚  [textarea]  [Send / Ctrl+Enter]       â”‚
 *  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
 */

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type KeyboardEvent,
} from "react";
import { ExclamationTriangleIcon, ShieldExclamationIcon } from "@heroicons/react/24/solid";

import { useChatApi, type ChatApiResponse } from "../lib/useChatApi";
import type { Dictionary } from "../lib/i18n/types";

// ---------------------------------------------------------------------------
// Internal message model
// ---------------------------------------------------------------------------

type MessageRole = "student" | "tutor" | "sentinel";

interface ChatMessage {
  id: number;
  role: MessageRole;
  text: string;
  /** Set for every server response â€” drives badge + warning UI */
  response?: ChatApiResponse;
}

// ---------------------------------------------------------------------------
// Sentinel action severity â€” drives badge copy and border colour
// ---------------------------------------------------------------------------

const ACTION_STYLES: Record<string, { border: string; badge: string; label: string }> = {
  WARN_STUDENT: {
    border: "border-orange-400",
    badge: "bg-orange-100 text-orange-800",
    label: "Warning",
  },
  NOTIFY_TEACHER: {
    border: "border-red-500",
    badge: "bg-red-100 text-red-800",
    label: "Teacher Notified",
  },
  LOCK_SESSION: {
    border: "border-red-700",
    badge: "bg-red-700 text-white",
    label: "Session Locked",
  },
};

const RISK_BADGE: Record<string, string> = {
  LOW:      "bg-yellow-100 text-yellow-800",
  MEDIUM:   "bg-orange-100 text-orange-800",
  HIGH:     "bg-red-100  text-red-800",
  CRITICAL: "bg-red-700  text-white",
};

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface ChatInterfaceProps {
  /** UUID of the active SessionLog â€” required for every API call */
  sessionId: string;
  /**
   * Live code string from the Monaco editor.
   * Passed directly to the API so the Sentinel can inspect what the
   * student has typed and the Tutor can reference their actual code.
   */
  code: string;
  /** Current struggle level 0–4 tracked by CodeWorkspace */
  struggleLevel: number;
  /**
   * Programming language of the assignment — the tutor reasons in
   * this syntax: "python" | "c" | "cpp" | "java" | "javascript".
   */
  language?: string;
  /**
   * Optional label override for the "context attached" indicator
   * (e.g. "Work attached" in the math workspace).
   */
  contextLabel?: string;
  /** Translated strings */
  dict: Dictionary;
}

// ---------------------------------------------------------------------------
// Monotonic message ID
// ---------------------------------------------------------------------------

let _id = 0;
const uid = () => ++_id;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ChatInterface({
  sessionId,
  code,
  struggleLevel,
  language = "python",
  contextLabel,
  dict,
}: ChatInterfaceProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { sendMessage, loading, error, clearError } = useChatApi();

  // â”€â”€ Auto-scroll â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // â”€â”€ Submit â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    // Optimistically add the student bubble
    setMessages((prev) => [
      ...prev,
      { id: uid(), role: "student", text: trimmed },
    ]);
    setInput("");
    clearError();

    const res = await sendMessage({
      session_id: sessionId,
      message: trimmed,
      code,
      struggle_level: struggleLevel,
      language,
    });

    if (!res) {
      // Network / server error â€” error string is already in `error` state
      return;
    }

    if (res.sentinel_flag) {
      // Sentinel detected a violation â€” render the dedicated warning message
      setMessages((prev) => [
        ...prev,
        {
          id: uid(),
          role: "sentinel",
          text: res.tutor_response,
          response: res,
        },
      ]);
    } else {
      // Cleared â€” render normal tutor bubble (with optional low-risk badge)
      setMessages((prev) => [
        ...prev,
        { id: uid(), role: "tutor", text: res.tutor_response, response: res },
      ]);
    }
  }, [input, loading, sendMessage, sessionId, code, struggleLevel, language, clearError]);

  // â”€â”€ Ctrl+Enter / Cmd+Enter shortcut â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void handleSend();
      }
    },
    [handleSend]
  );

  // â”€â”€ Render â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  return (
    <div className="flex h-full flex-col text-sm">

      {/* â”€â”€ Message thread â”€â”€ */}
      <div
        role="log"
        aria-label={dict.a11y.tutorRegion}
        aria-live="polite"
        className="flex-1 overflow-y-auto space-y-3 p-4"
      >
        {messages.length === 0 && (
          <p className="pt-8 text-center text-xs text-gray-400">
            {dict.tutor.inputPlaceholder}
          </p>
        )}

        {messages.map((msg) => {
          if (msg.role === "student") {
            return <StudentBubble key={msg.id} text={msg.text} />;
          }
          if (msg.role === "sentinel") {
            return (
              <SentinelWarning
                key={msg.id}
                response={msg.response!}
                dict={dict}
              />
            );
          }
          // tutor
          return (
            <TutorBubble
              key={msg.id}
              text={msg.text}
              response={msg.response}
              dict={dict}
            />
          );
        })}

        {/* In-flight typing indicator */}
        {loading && (
          <div className="flex items-start">
            <div className="max-w-[85%] rounded-lg rounded-tl-none bg-gray-100 px-3 py-2 text-gray-400">
              <span className="inline-flex gap-1">
                <span className="animate-bounce [animation-delay:0ms]">â€¢</span>
                <span className="animate-bounce [animation-delay:150ms]">â€¢</span>
                <span className="animate-bounce [animation-delay:300ms]">â€¢</span>
              </span>
            </div>
          </div>
        )}

        {/* Network error */}
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            <ExclamationTriangleIcon className="h-4 w-4 flex-shrink-0" aria-hidden />
            <span>{dict.tutor.networkError}</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* â”€â”€ Code snapshot indicator â”€â”€ */}
      {code.trim().length > 0 && (
        <div className="flex items-center gap-1.5 border-t border-gray-100 bg-gray-50 px-4 py-1.5 text-[11px] text-gray-400">
          <span className="inline-block h-2 w-2 rounded-sm bg-synergy-500 opacity-70" aria-hidden />
          {contextLabel ?? dict.chat.codeContextActive}
          <span className="ms-auto font-mono">
            {code.split("\n").length} {dict.chat.lines}
          </span>
        </div>
      )}

      {/* â”€â”€ Input area â”€â”€ */}
      <div className="border-t border-gray-200 p-3">
        <div className="flex flex-col gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => { setInput(e.target.value); clearError(); }}
            onKeyDown={handleKeyDown}
            placeholder={dict.tutor.inputPlaceholder}
            disabled={loading}
            rows={3}
            aria-label={dict.tutor.inputPlaceholder}
            className={[
              "w-full resize-none rounded-md border bg-white",
              "px-3 py-2 text-sm text-gray-900 placeholder-gray-400",
              "focus:border-synergy-500 focus:outline-none focus:ring-1 focus:ring-synergy-500",
              "disabled:bg-gray-50 disabled:text-gray-400",
              error ? "border-red-300" : "border-gray-300",
            ].join(" ")}
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-gray-400">
              {dict.chat.ctrlEnterHint}
            </span>
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={loading || !input.trim()}
              className={[
                "rounded px-4 py-1.5 text-xs font-semibold",
                "bg-synergy-500 text-white hover:bg-synergy-600",
                "transition-colors focus-visible:outline-none",
                "focus-visible:ring-2 focus-visible:ring-synergy-500",
                "disabled:cursor-not-allowed disabled:opacity-50",
              ].join(" ")}
            >
              {loading ? dict.tutor.thinking : dict.tutor.sendButton}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Right-aligned bubble for student messages */
function StudentBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-lg rounded-tr-none bg-synergy-500 px-3 py-2 text-sm text-white whitespace-pre-wrap break-words">
        {text}
      </p>
    </div>
  );
}

/** Left-aligned bubble for cleared Tutor responses */
function TutorBubble({
  text,
  response,
  dict,
}: {
  text: string;
  response?: ChatApiResponse;
  dict: Dictionary;
}) {
  const riskLevel = response?.risk_level ?? "NONE";
  const showBadge = riskLevel === "LOW"; // LOW shows a muted badge, not a warning

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="max-w-[85%] rounded-lg rounded-tl-none bg-gray-100 px-3 py-2 text-sm text-gray-900 whitespace-pre-wrap break-words">
        {text}
      </div>
      {showBadge && (
        <span
          className={[
            "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
            RISK_BADGE[riskLevel] ?? "bg-gray-100 text-gray-600",
          ].join(" ")}
        >
          {dict.tutor.riskLabel}: {riskLevel}
        </span>
      )}
    </div>
  );
}

/**
 * Full-width Sentinel warning banner.
 *
 * Rendered instead of a tutor bubble when `sentinel_flag` is true.
 * The visual treatment escalates with severity:
 *   WARN_STUDENT    â†’ orange border + warning icon
 *   NOTIFY_TEACHER  â†’ red border + shield icon
 *   LOCK_SESSION    â†’ dark red border + shield icon + session locked badge
 */
function SentinelWarning({
  response,
  dict,
}: {
  response: ChatApiResponse;
  dict: Dictionary;
}) {
  const action = response.recommended_action;
  const style = ACTION_STYLES[action] ?? ACTION_STYLES["WARN_STUDENT"];
  const isLock = action === "LOCK_SESSION";

  return (
    <div
      role="alert"
      aria-label={dict.chat.sentinelWarningLabel}
      className={[
        "w-full rounded-lg border-2 bg-red-50 p-4",
        style.border,
      ].join(" ")}
    >
      {/* â”€â”€ Header row â”€â”€ */}
      <div className="flex items-start gap-3">
        <ShieldExclamationIcon
          className={[
            "mt-0.5 h-5 w-5 flex-shrink-0",
            isLock ? "text-red-700" : "text-red-500",
          ].join(" ")}
          aria-hidden
        />
        <div className="flex-1">
          <p className="font-semibold text-red-900 leading-snug">
            {dict.chat.sentinelWarningTitle}
          </p>
          <p className="mt-1 text-xs text-red-800 leading-relaxed">
            {response.tutor_response}
          </p>
        </div>
      </div>

      {/* â”€â”€ Meta row: risk level + action badge â”€â”€ */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span
          className={[
            "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
            RISK_BADGE[response.risk_level] ?? "bg-red-100 text-red-800",
          ].join(" ")}
        >
          {dict.tutor.riskLabel}: {response.risk_level}
        </span>
        <span
          className={[
            "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
            style.badge,
          ].join(" ")}
        >
          {style.label}
        </span>
      </div>

      {/* â”€â”€ Triggered rules â”€â”€ */}
      {response.flags.length > 0 && (
        <div className="mt-2 border-t border-red-200 pt-2">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-red-700">
            {dict.chat.detectedRules}
          </p>
          <ul className="flex flex-wrap gap-1">
            {response.flags.map((flag) => (
              <li
                key={flag}
                className="rounded bg-red-100 px-1.5 py-0.5 font-mono text-[10px] text-red-800"
              >
                {flag}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

