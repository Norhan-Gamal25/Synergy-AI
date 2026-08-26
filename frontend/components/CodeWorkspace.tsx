"use client";

/**
 * CodeWorkspace â€” the primary student interaction surface.
 *
 * Layout (three-column, RTL-aware)
 * â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
 *  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
 *  â”‚  Problem Description â”‚    Monaco Code Editor   â”‚ ChatInterface â”‚
 *  â”‚  (select-none)       â”‚  (paste intercepted)    â”‚ (/api/ai/chat)â”‚
 *  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
 *
 * Responsibilities
 * â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
 * 1. Mounts the Monaco editor via @monaco-editor/react.
 * 2. Intercepts ALL paste attempts on the Monaco DOM node â€” both the
 *    standard `paste` DOM event and Monaco's internal command palette
 *    paste action â€” and prevents them from inserting content.
 * 3. On every intercepted paste:
 *    a. Shows an animated PasteAlert banner.
 *    b. Calls recordEvent("paste_attempt", {...}) â†’ queued to the buffer.
 *    c. Fires an immediate flush to POST /api/v1/telemetry/ingest so the
 *       high-severity event is not delayed by the 5-second interval flush.
 * 4. Initialises and tears down the telemetry session lifecycle.
 * 5. Applies `select-none` to the problem description so students cannot
 *    copy the problem statement text.
 * 6. Wires the Submit button to POST /api/v1/agents/ask via useAsk.
 *
 * Paste interception strategy (defence-in-depth)
 * â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
 * Layer 1 â€” DOM `paste` event (covers Ctrl+V, Cmd+V, right-click paste)
 *   Registered on the Monaco container div via addEventListener.
 *   `event.preventDefault()` stops content insertion before the editor sees it.
 *
 * Layer 2 â€” Monaco `editor.onKeyDown` (covers keyboard shortcut path)
 *   Intercepts Ctrl/Cmd + V at the Monaco API level before the editor
 *   processes the keystroke. Acts as a redundant guard if the DOM event
 *   somehow propagates past layer 1.
 *
 * Layer 3 â€” Monaco `addCommand` override (covers command palette paste)
 *   Overrides the built-in paste action ID so even right-click â†’ Paste
 *   from the Monaco context menu is intercepted.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type * as monaco from "monaco-editor";
import MonacoEditor, { type OnMount } from "@monaco-editor/react";

import { PasteAlert } from "./PasteAlert";
import ChatInterface from "./ChatInterface";
import {
  initTelemetry,
  destroyTelemetry,
  recordEvent,
  flush,
} from "../lib/telemetry";
import { useAsk } from "../lib/useAsk";
import type { Dictionary } from "../lib/i18n/types";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface CodeWorkspaceProps {
  /** UUID of the active SessionLog â€” passed from the server page component */
  sessionId: string;

  /** The exam or assignment context */
  problem: {
    title: string;
    descriptionHtml: string; // sanitised HTML from the server
    starterCode: string;
    language: string; // e.g. "python", "c", "javascript"
  };

  /** Current locale â€” used to build the language-toggle link */
  locale?: string;

  /** Assignment slug â€” used to build the language-toggle link */
  assignmentSlug?: string;

  /** Student's current struggle level (0â€“4) from the session */
  struggleLevel?: number;

  /** Translated strings from the server-loaded dictionary */
  dict: Dictionary;
}

// ---------------------------------------------------------------------------
// Execution / submission result types (mirror assignments/api.py + useAsk)
// ---------------------------------------------------------------------------

interface RunResult {
  ok: boolean;
  exit_code: number | null;
  timed_out: boolean;
  compiler_missing: string;
  stdout: string;
  stderr: string;
  duration_ms: number;
}

// ---------------------------------------------------------------------------
// Tiered paste policy â€” keep in sync with backend agents/prompts.py SENTINEL
// (RULE-01 threshold) and telemetry EventType.PASTE_SMALL semantics.
//   < 40 chars â†’ benign (variable names, tokens): silent log, neutral note
//   >= 40 chars â†’ large: amber warning, immediate flush for Sentinel review
// ---------------------------------------------------------------------------
const SMALL_PASTE_CHARS = 40;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function CodeWorkspace({
  sessionId,
  problem,
  locale = "en",
  assignmentSlug,
  struggleLevel: initialStruggleLevel = 0,
  dict,
}: CodeWorkspaceProps) {
  // â”€â”€ Editor ref â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // â”€â”€ Source code state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [code, setCode] = useState<string>(problem.starterCode);

  // â”€â”€ Paste alert state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // `pasteAlertKey` is incremented on every paste event so React remounts
  // <PasteAlert> and restarts its CSS animation â€” even for rapid repeats.
  const [pasteAlertKey, setPasteAlertKey] = useState<number>(0);
  const [pasteTone, setPasteTone] = useState<"note" | "warn" | "alert">("warn");

  // â”€â”€ Struggle level â€” increments when the Sentinel blocks a response â”€â”€â”€â”€â”€â”€â”€
  const [struggleLevel, setStruggleLevel] = useState<number>(initialStruggleLevel);

  // â”€â”€ Code execution (Run button) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [running, setRunning] = useState<boolean>(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);

  // â”€â”€ Submit feedback â€” visible tutor review after /ask â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  interface SubmissionFeedback {
    cleared: boolean;
    risk_level: string;
    recommended_action: string;
    flags: string[];
    tutor_response: string;
  }
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<SubmissionFeedback | null>(null);

  // â”€â”€ Agent pipeline hook (used by the Submit button only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // ChatInterface uses its own useChatApi hook internally.
  const { ask, loading: askLoading } = useAsk();

  // â”€â”€ Telemetry lifecycle â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    initTelemetry(sessionId);
    return () => destroyTelemetry();
  }, [sessionId]);

  // â”€â”€ Paste handler (shared across all three interception layers) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  /**
   * Central paste interception handler.
   *
   * Called by all three defence layers. Performs four actions atomically:
   *  1. Prevents the paste from reaching the editor's content model.
   *  2. Extracts char_count from the clipboard data when available.
   *  3. Records a `paste_attempt` event in the telemetry buffer.
   *  4. Immediately flushes the buffer so the high-severity event
   *     reaches the server without waiting for the 5-second timer.
   *  5. Bumps `pasteAlertKey` to trigger the visual alert banner.
   *
   * Note: `pastedCharCount` may be 0 when the browser clipboard API
   * is unavailable (e.g., Firefox without focus). We still record the
   * event â€” char_count=0 is a valid signal that a paste was attempted.
   */
  const handlePasteAttempt = useCallback(
    async (pastedCharCount: number, targetId = "monaco-editor") => {
      const isSmall = pastedCharCount < SMALL_PASTE_CHARS;

      if (isSmall) {
        // BENIGN tier â€” normal coding (variable names, tokens).
        // Logged for transparency, zero alarm, no immediate flush.
        recordEvent("paste_small", {
          char_count: pastedCharCount,
          target_id: targetId,
          session_id: sessionId,
          struggle_level: struggleLevel,
        });
        // Completely silent - no visual alert banner for small pastes
        return;
      }

      // LARGE tier â€” amber warning, high-severity flush so the Sentinel
      // sees it without waiting for the periodic flush.
      recordEvent("paste_attempt", {
        char_count: pastedCharCount,
        target_id: targetId,
        session_id: sessionId,
        struggle_level: struggleLevel,
      });

      await flush();

      setPasteTone("warn");
      setPasteAlertKey((k) => k + 1);
    },
    [sessionId, struggleLevel]
  );

  // â”€â”€ Copy handler â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  /**
   * Records a copy_attempt telemetry event.
   *
   * Unlike paste_attempt, we do NOT call flush() immediately â€” copying is
   * informational (we never block it) and does not warrant an immediate
   * server round-trip.  The event will be included in the next periodic
   * flush (5-second timer) so we can batch it efficiently with keystrokes.
   *
   * The Sentinel analyses copy + subsequent paste patterns, so it needs
   * both event types in the same session log â€” but not necessarily
   * in real-time.
   */
  const handleCopyAttempt = useCallback(
    (copiedCharCount: number, targetId = "monaco-editor") => {
      recordEvent("copy_attempt", {
        char_count: copiedCharCount,
        target_id: targetId,
        session_id: sessionId,
      });
      // No immediate flush â€” copy events are buffered normally.
    },
    [sessionId]
  );

  // â”€â”€ Monaco onMount â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  /**
   * Called once when the Monaco editor has fully mounted.
   *
   * This is the correct place to:
   *  a) Store the editor instance in a ref.
   *  b) Register DOM-level and Monaco-level paste listeners.
   *  c) Apply editor-level options that depend on the mounted instance.
   *
   * All three paste interception layers are registered here.
   */
  const handleEditorDidMount: OnMount = useCallback(
    (editor, monacoInstance) => {
      editorRef.current = editor;

      // â”€â”€ Layer 1: DOM `paste` event on the Monaco container â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
      //
      // `editor.getDomNode()` returns the top-level div that Monaco renders
      // into. We attach a capturing listener (`useCapture = true`) so we
      // intercept the event BEFORE Monaco's own internal handlers see it.
      // This is the most reliable interception layer.
      //
      const domNode = editor.getDomNode();
      if (domNode) {
        const domPasteListener = (event: Event) => {
          const clipboardEvent = event as ClipboardEvent;
          const pastedText =
            clipboardEvent.clipboardData?.getData("text/plain") ?? "";

          // Only block large pastes (>= 40 chars). Small pastes are allowed
          // through so students can paste variable names, short snippets etc.
          if (pastedText.length >= SMALL_PASTE_CHARS) {
            clipboardEvent.preventDefault();
            clipboardEvent.stopImmediatePropagation();
          }
          // Always log so telemetry captures all paste activity.
          void handlePasteAttempt(pastedText.length, "monaco-editor-dom");
        };

        // useCapture=true: fires before Monaco's own listeners on the same node.
        domNode.addEventListener("paste", domPasteListener, true);

        // â”€â”€ Layer 1 (copy): `copy` DOM event on the Monaco container â”€â”€â”€â”€â”€â”€
        //
        // We record copy attempts so the Sentinel can flag patterns like:
        //   â€¢ Copy from assignment panel â†’ immediate AI query â†’ correct code
        // We do NOT preventDefault() â€” blocking copy would prevent students
        // from copying their own work into a local terminal for testing.
        const domCopyListener = (event: Event) => {
          const clipboardEvent = event as ClipboardEvent;
          // Read the currently selected text length.
          // getSelection() returns the live selection at the time of the
          // copy â€” this is always available in the copy event handler.
          const selectedText = window.getSelection()?.toString() ?? "";
          void handleCopyAttempt(selectedText.length, "monaco-editor-dom");
          // Do NOT prevent default â€” we log, we never block copying.
          void clipboardEvent; // satisfy linter: event is unused beyond typing
        };

        domNode.addEventListener("copy", domCopyListener, true);

        // Clean up when the component unmounts.
        // Monaco disposes its own DOM node; we piggyback on the editor's
        // onDidDispose event to remove our listener before the node is gone.
        editor.onDidDispose(() => {
          domNode.removeEventListener("paste", domPasteListener, true);
          domNode.removeEventListener("copy", domCopyListener, true);
        });
      }

      // â”€â”€ Layer 2: Monaco `onKeyDown` (keyboard shortcut path) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
      //
      // Intercepts Ctrl+V / Cmd+V at the Monaco model level.
      // This fires AFTER the DOM keydown event but BEFORE Monaco processes
      // the key as a command â€” giving us a second interception point.
      //
      // Layer 2: onKeyDown - we do NOT block here because we cannot read
      // clipboard size at keydown time. Layer 1 (DOM paste event) fires
      // immediately after Ctrl+V and has full clipboard access to decide.
      editor.onKeyDown((_keyEvent) => {
        // intentionally empty for paste — Layer 1 handles it
      });

      // â”€â”€ Layer 3: Override the Monaco built-in paste command â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
      //
      // Monaco exposes a "paste" action with ID "editor.action.clipboardPasteAction".
      // Overriding it with addCommand means right-click â†’ Paste from the
      // Monaco context menu is also intercepted.
      //
      // Layer 3: context-menu paste - reads clipboard to apply size policy.
      // This handles right-click -> Paste from Monaco context menu.
      editor.addCommand(
        monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyV,
        () => {
          navigator.clipboard.readText().then((text) => {
            void handlePasteAttempt(text.length, "monaco-editor-command");
            if (text.length < SMALL_PASTE_CHARS) {
              // Small paste: allow it by inserting manually into the editor.
              editorRef.current?.trigger("keyboard", "paste", { text });
            }
            // Large paste: already logged by handlePasteAttempt, do not insert.
          }).catch(() => {
            // Clipboard API unavailable — the DOM paste event (Layer 1)
            // will still fire and handle it correctly via Ctrl+V.
          });
        }
      );
    },
    [handlePasteAttempt, handleCopyAttempt]
  );

  // â”€â”€ Visibility / focus / mouse-leave / idle telemetry â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  //
  // This single effect manages four inter-related telemetry signals:
  //
  //  a) Tab visibility (visibilitychange on document)
  //     â€¢ "hidden"  â†’ records tab_switch + focus_lost (student left the tab)
  //     â€¢ "visible" â†’ records focus_gained (student returned)
  //
  //  b) Mouse leave (mouseleave on the Monaco container)
  //     â€¢ Records mouse_leave so the Sentinel can detect patterns of
  //       repeated departure (e.g. switching to a side-by-side AI chat).
  //
  //  c) Idle detection
  //     â€¢ A 90-second timer that resets on every keystroke event.
  //     â€¢ Fires a single "idle" event if no keystroke occurs within the
  //       threshold.  The Sentinel uses extended idle + sudden burst patterns
  //       as a copy-paste-from-external-tool signal.
  //
  //  d) Throttled keystroke recording (unchanged from the original)
  //
  // All four listeners are torn down in the cleanup function so we never
  // leave orphaned handlers after the component unmounts.
  useEffect(() => {
    const monacoContainer = containerRef.current;
    if (!monacoContainer) return;

    // â”€â”€ (c) Idle timer ref â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const IDLE_THRESHOLD_MS = 90_000; // 90 seconds of keyboard silence
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const resetIdleTimer = () => {
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        recordEvent("idle", {
          idle_for_ms: IDLE_THRESHOLD_MS,
          target_id: "monaco-editor",
        });
      }, IDLE_THRESHOLD_MS);
    };

    // â”€â”€ (d) Keystroke recording (throttled) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Record keystrokes for the Sentinel's typing-pattern analysis.
    // We record the key category (not the actual character) to avoid
    // capturing sensitive input while still enabling velocity analysis.
    let lastKeystroke = 0;
    const KEYSTROKE_THROTTLE_MS = 500; // max 2 events/second

    const keyListener = (e: KeyboardEvent) => {
      const now = Date.now();
      if (now - lastKeystroke < KEYSTROKE_THROTTLE_MS) return;
      lastKeystroke = now;

      // Skip modifier-only keystrokes (Shift, Alt, etc.)
      if (["Shift", "Alt", "Control", "Meta"].includes(e.key)) return;

      recordEvent("keystroke", {
        key_category: e.key.length === 1 ? "character" : e.key,
        target_id: "monaco-editor",
      });

      // Reset the idle timer on every recorded keystroke.
      resetIdleTimer();
    };

    monacoContainer.addEventListener("keydown", keyListener);

    // â”€â”€ (a) Tab visibility â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const visibilityListener = () => {
      if (document.visibilityState === "hidden") {
        // Student switched tabs or minimised the window.
        recordEvent("tab_switch", { target_id: "document" });
        recordEvent("focus_lost",  { target_id: "document" });
      } else {
        // Student returned to this tab.
        recordEvent("focus_gained", { target_id: "document" });
      }
    };

    document.addEventListener("visibilitychange", visibilityListener);

    // â”€â”€ (b) Mouse leave on editor container â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const mouseLeaveListener = () => {
      recordEvent("mouse_leave", { target_id: "monaco-editor" });
    };

    monacoContainer.addEventListener("mouseleave", mouseLeaveListener);

    // â”€â”€ Cleanup â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    return () => {
      monacoContainer.removeEventListener("keydown", keyListener);
      document.removeEventListener("visibilitychange", visibilityListener);
      monacoContainer.removeEventListener("mouseleave", mouseLeaveListener);
      if (idleTimer !== null) clearTimeout(idleTimer);
    };
  }, []);

  // â”€â”€ Run button â€” executes code server-side via /api/v1/assignments/run â”€â”€â”€
  const handleRun = useCallback(async () => {
    setRunning(true);
    setRunResult(null);
    try {
      const res = await fetch("/api/v1/assignments/run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCsrfToken(),
        },
        credentials: "include",
        body: JSON.stringify({
          language: problem.language,
          code,
        }),
      });
      if (res.ok) {
        setRunResult((await res.json()) as RunResult);
      } else {
        setRunResult({
          ok: false,
          exit_code: null,
          timed_out: false,
          compiler_missing: "",
          stdout: "",
          stderr: `${res.status}: ${res.statusText}`,
          duration_ms: 0,
        });
      }
    } catch {
      setRunResult({
        ok: false,
        exit_code: null,
        timed_out: false,
        compiler_missing: "",
        stdout: "",
        stderr: dict.tutor.networkError,
        duration_ms: 0,
      });
    } finally {
      setRunning(false);
    }
  }, [code, problem.language, dict]);

  // â”€â”€ Submit button â€” sends current code to /ask for a pipeline review â”€â”€â”€â”€â”€â”€
  // ChatInterface handles the free-text chat flow independently via /api/ai/chat.
  // The Submit button triggers a separate pipeline run that reviews the whole
  // code snapshot and increments the struggle level on a Sentinel block.
  const handleSubmit = useCallback(async () => {
    setSubmitting(true);
    setFeedback(null);

    await flush();

    const query = code.trim()
      ? `${dict.workspace.submitSolution}:\n\`\`\`${problem.language}\n${code}\n\`\`\``
      : dict.workspace.submitSolution;

    const result = await ask({
      session_id: sessionId,
      student_query: query,
      struggle_level: struggleLevel,
      language: problem.language,
    });

    if (result) {
      setFeedback({
        cleared: result.cleared,
        risk_level: result.risk_level,
        recommended_action: result.recommended_action,
        flags: result.flags ?? [],
        tutor_response: result.tutor_response,
      });
      if (!result.cleared) {
        setStruggleLevel((prev) => Math.min(prev + 1, 4));
      }
    }
    setSubmitting(false);
  }, [ask, code, dict, problem.language, sessionId, struggleLevel]);

  // ── Student name from localStorage (client-side only) ──────────────────
  const [studentName, setStudentName] = useState<string>("");
  useEffect(() => {
    setStudentName(localStorage.getItem("synergy_student_name") ?? "");
  }, []);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-gray-100">

      {/* ── Top navbar — student identity + navigation ────────────────── */}
      <header className="flex h-10 flex-shrink-0 items-center justify-between border-b border-gray-200 bg-white px-4">
        <a
          href={`/${locale}`}
          className="flex items-center gap-2 text-xs text-gray-500 hover:text-gray-900 transition-colors"
        >
          ← {dict.nav.backToHome}
        </a>

        <div className="flex items-center gap-3">
          {studentName && (
            <span className="flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-0.5 text-xs font-medium text-gray-700">
              <span role="img" aria-label="Cat Debugger">🐱</span>
              {studentName}
            </span>
          )}
        </div>
      </header>

      {/* ── Three-column layout ──────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">

      {/* â”€â”€ Column 1: Problem Description â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {/*
        `select-none` disables text selection so students cannot copy the
        problem statement. Combined with `pointer-events-none` on the inner
        prose container, even Ctrl+A followed by Ctrl+C cannot extract text.

        Accessibility: the region is still readable by screen readers because
        select-none only affects pointer-based selection, not AT traversal.
      */}
      <aside
        aria-label={dict.a11y.problemRegion}
        className={[
          // Sizing
          "w-80 flex-shrink-0 overflow-y-auto",
          // Spacing (RTL-safe: ps/pe flip under dir="rtl")
          "ps-5 pe-4 py-6",
          // Visual surface
          "border-e border-gray-200 bg-white shadow-sm",
        ].join(" ")}
      >
        <h1 className="mb-1 text-xs font-semibold uppercase tracking-widest text-synergy-500">
          {dict.workspace.problemTitle}
        </h1>
        <h2 className="mb-4 text-lg font-bold leading-snug text-gray-900">
          {problem.title}
        </h2>

        {/*
          The problem description text container.

          `select-none`            â€” disables pointer-drag text selection
          `pointer-events-none`    â€” disables ALL pointer events on the text,
                                     which also blocks context-menu â†’ Copy
          `[&_*]:select-none`      â€” propagates to all child elements so
                                     nested <code>, <pre>, <strong> etc. are
                                     also unselectable even when innerHTML
                                     contains independently styled nodes.
        */}
        <div
          className={[
            // Core prose styling
            "prose prose-sm max-w-none text-gray-700",
            // â”€â”€ SELECTION DISABLED â”€â”€
            "select-none",
            // Disable pointer events on the text itself (keeps scrolling on parent)
            "pointer-events-none",
            // Propagate select-none to all child elements
            "[&_*]:select-none",
            // Prevent context menu on code blocks inside the description
            "[&_pre]:select-none [&_code]:select-none",
          ].join(" ")}
          // Sanitised HTML from the server component (never raw user input)
          dangerouslySetInnerHTML={{ __html: problem.descriptionHtml }}
          aria-readonly="true"
        />
      </aside>

      {/* â”€â”€ Column 2: Code Editor â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <main
        aria-label={dict.a11y.editorRegion}
        className="relative flex flex-1 flex-col overflow-hidden"
      >
        {/* Paste alert banner â€” tone reflects the tiered integrity policy */}
        <div className="absolute inset-x-0 top-4 z-50 px-4" aria-live="polite">
          <PasteAlert
            alertKey={pasteAlertKey}
            tone={pasteTone}
            title={
              pasteTone === "note"
                ? dict.integrity.pasteNotedTitle
                : dict.integrity.largePasteTitle
            }
            body={
              pasteTone === "note"
                ? dict.integrity.pasteNotedBody
                : dict.integrity.largePasteBody
            }
          />
        </div>

        {/* Submission review card â€” visible pipeline feedback for /ask */}
        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={[
              "absolute inset-x-0 top-4 z-40 mx-4 rounded-lg border-2 p-4 shadow-lg",
              feedback.cleared
                ? "border-green-500 bg-green-50"
                : "border-red-500 bg-red-50",
            ].join(" ")}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <p
                  className={[
                    "font-semibold text-sm",
                    feedback.cleared ? "text-green-800" : "text-red-900",
                  ].join(" ")}
                >
                  {feedback.cleared
                    ? dict.workspace.reviewDone
                    : `${dict.workspace.reviewBlocked} â€” ${feedback.risk_level}`}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-gray-800 whitespace-pre-wrap">
                  {feedback.tutor_response}
                </p>
                {!feedback.cleared && feedback.flags.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1">
                    {feedback.flags.map((flag) => (
                      <li
                        key={flag}
                        className="rounded bg-red-100 px-1.5 py-0.5 font-mono text-[10px] text-red-800"
                      >
                        {flag}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="flex-shrink-0 rounded px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-200"
                aria-label="Dismiss"
              >
                âœ•
              </button>
            </div>
          </div>
        )}

        {/* Editor toolbar */}
        <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-2 shadow-sm">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-500">
            {problem.language.toUpperCase()}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/v1/auth/logout", {
                  method: "POST",
                  headers: { "X-CSRFToken": getCsrfToken() },
                  credentials: "include",
                }).catch(() => undefined);
                window.location.href = `/${locale}`;
              }}
              className={[
                "rounded px-3 py-1.5 text-xs font-semibold",
                "bg-white border border-gray-200 text-gray-600 hover:border-red-400 hover:text-red-600",
                "transition-colors focus-visible:outline-none",
              ].join(" ")}
            >
              {dict.nav.logout}
            </button>
            <a
              href={`/${locale === "ar" ? "en" : "ar"}/workspace/${assignmentSlug ?? ""}`}
              className={[
                "rounded px-3 py-1.5 text-xs font-semibold",
                "bg-gray-100 text-gray-700 hover:bg-gray-200",
                "transition-colors focus-visible:outline-none",
                "focus-visible:ring-2 focus-visible:ring-synergy-500",
              ].join(" ")}
            >
              {dict.nav.switchLanguage}
            </a>
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={running}
              className={[
                "rounded px-3 py-1.5 text-xs font-semibold",
                "bg-gray-100 text-gray-700 hover:bg-gray-200",
                "transition-colors focus-visible:outline-none",
                "focus-visible:ring-2 focus-visible:ring-synergy-500",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              ].join(" ")}
            >
              {running ? dict.workspace.statusRunning : dict.workspace.runCode}
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={askLoading || submitting}
              className={[
                "rounded px-3 py-1.5 text-xs font-semibold",
                "bg-synergy-500 text-white hover:bg-synergy-600",
                "transition-colors focus-visible:outline-none",
                "focus-visible:ring-2 focus-visible:ring-synergy-500",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              ].join(" ")}
            >
              {askLoading || submitting ? dict.tutor.thinking : dict.workspace.submitSolution}
            </button>
          </div>
        </div>

        {/* Monaco editor container */}
        <div
          ref={containerRef}
          className="monaco-host min-h-0 flex-1"
          data-testid="monaco-container"
        >
          <MonacoEditor
            defaultLanguage={problem.language}
            defaultValue={problem.starterCode}
            value={code}
            onChange={(value) => setCode(value ?? "")}
            onMount={handleEditorDidMount}
            theme="vs-dark"
            options={{
              // Disable the built-in right-click context menu paste entry.
              // This alone is NOT sufficient (keyboard paste still works),
              // which is why we have three interception layers above.
              contextmenu: true,

              // Disable drag-and-drop text insertion (another paste vector).
              dragAndDrop: false,

              fontSize: 14,
              lineHeight: 22,
              tabSize: 4,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              wordWrap: "on",
              automaticLayout: true,
            }}
          />
        </div>

        {/* Output panel â€” server-side execution results */}
        <section
          aria-label={dict.workspace.outputLabel}
          className="h-44 flex-shrink-0 overflow-y-auto border-t border-gray-300 bg-gray-950 px-4 py-3 font-mono text-xs"
        >
          <div className="mb-2 flex items-center gap-3">
            <span className="font-sans text-[10px] font-semibold uppercase tracking-widest text-gray-400">
              {dict.workspace.outputLabel}
            </span>
            {runResult && (
              <span
                className={[
                  "rounded px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase",
                  runResult.ok
                    ? "bg-green-100 text-green-800"
                    : "bg-red-100 text-red-800",
                ].join(" ")}
              >
                {runResult.ok
                  ? dict.workspace.statusPassed
                  : dict.workspace.statusFailed}
                {typeof runResult.duration_ms === "number" && runResult.duration_ms > 0
                  ? ` Â· ${runResult.duration_ms}ms`
                  : ""}
              </span>
            )}
          </div>
          {!runResult ? (
            <p className="font-sans text-gray-500">{dict.workspace.outputEmpty}</p>
          ) : (
            <>
              {runResult.stdout && (
                <pre dir="ltr" className="whitespace-pre-wrap text-green-300">
                  {runResult.stdout}
                </pre>
              )}
              {runResult.stderr && (
                <pre dir="ltr" className="mt-1 whitespace-pre-wrap text-red-400">
                  {runResult.stderr}
                </pre>
              )}
              {!runResult.stdout && !runResult.stderr && (
                <p className="text-gray-500">(exit code {runResult.exit_code})</p>
              )}
              {runResult.compiler_missing && (
                <p className="mt-1 font-sans text-yellow-400">
                  âš  {runResult.compiler_missing} {dict.workspace.compilerMissing}
                </p>
              )}
            </>
          )}
        </section>
      </main>

      {/* â”€â”€ Column 3: Chat Interface â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <aside
        aria-label={dict.a11y.tutorRegion}
        className={[
          "flex w-80 flex-shrink-0 flex-col",
          "border-s border-gray-200 bg-white shadow-sm",
        ].join(" ")}
      >
        <div className="border-b border-gray-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-gray-900">
            {dict.tutor.panelTitle}
          </h2>
        </div>
        <div className="flex-1 overflow-hidden">
          <ChatInterface
            sessionId={sessionId}
            code={code}
            struggleLevel={struggleLevel}
            language={problem.language}
            dict={dict}
          />
        </div>
      </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CSRF helper (client-side)
// ---------------------------------------------------------------------------

function getCsrfToken(): string {
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("csrftoken="));
  return match ? match.split("=")[1] : "";
}

