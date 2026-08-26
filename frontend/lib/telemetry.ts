/**
 * Telemetry client — browser-side helper that fires events to the
 * Django Ninja ingest endpoint.
 *
 * Design constraints
 * ------------------
 * • Must work during page-unload (sendBeacon) so events aren't lost.
 * • Must not block the UI thread on the hot path.
 * • Must not throw — telemetry failures are logged but never surface
 *   to the student as an error.
 * • Session ID is taken from a module-level variable initialised once
 *   per page load.  It is set by the workspace page server component
 *   and injected into the client via a data attribute or context.
 *
 * CSRF strategy
 * -------------
 * Django Ninja is configured with csrf=False (the default), so session-
 * cookie auth alone is sufficient for the API routes.  We still forward
 * the X-CSRFToken header in the async fetch() path as defence-in-depth
 * in case the setting changes in future.  navigator.sendBeacon() cannot
 * carry custom headers — this is safe because of the csrf=False default.
 */

const INGEST_URL = "/api/v1/telemetry/ingest";

// ---------------------------------------------------------------------------
// Types mirroring telemetry/schemas.py
// ---------------------------------------------------------------------------

export type TelemetryEventType =
  | "keystroke"
  | "paste_attempt"
  | "paste_small" // benign tier (< 40 chars) — never escalates risk
  | "copy_attempt"
  | "idle"
  | "focus_lost"
  | "focus_gained"
  | "tab_switch"
  | "mouse_leave"
  | "custom";

export interface TelemetryEvent {
  event_type: TelemetryEventType;
  timestamp: string; // ISO 8601 with timezone offset
  payload: Record<string, unknown>;
}

export interface BatchIngestPayload {
  session_id: string;
  events: TelemetryEvent[];
}

// ---------------------------------------------------------------------------
// In-memory buffer — events are queued and flushed in batches
// ---------------------------------------------------------------------------

const FLUSH_INTERVAL_MS = 5_000;   // flush every 5 seconds
const FLUSH_BATCH_SIZE  = 200;     // or when 200 events accumulate

let _sessionId: string | null = null;
let _buffer: TelemetryEvent[] = [];
let _flushTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Initialise the telemetry client for a session.
 * Call once when the workspace page mounts.
 */
export function initTelemetry(sessionId: string): void {
  _sessionId = sessionId;
  _buffer = [];

  // Periodic flush
  _flushTimer = setInterval(() => {
    if (_buffer.length > 0) void flush();
  }, FLUSH_INTERVAL_MS);

  // Flush on page unload via Beacon API (non-blocking, survives navigation)
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && _buffer.length > 0) {
      flushSync(); // sendBeacon — synchronous handoff to the browser
    }
  });
}

/** Tear down the periodic timer. Call in the workspace unmount effect. */
export function destroyTelemetry(): void {
  if (_flushTimer !== null) {
    clearInterval(_flushTimer);
    _flushTimer = null;
  }
  if (_buffer.length > 0) flushSync();
  _sessionId = null;
  _buffer = [];
}

// ---------------------------------------------------------------------------
// Event recording
// ---------------------------------------------------------------------------

/**
 * Record a single telemetry event.
 * Fires a flush immediately when the buffer hits FLUSH_BATCH_SIZE.
 */
export function recordEvent(
  eventType: TelemetryEventType,
  payload: Record<string, unknown> = {}
): void {
  if (!_sessionId) return; // silently no-op if not initialised

  _buffer.push({
    event_type: eventType,
    timestamp: new Date().toISOString(), // always UTC with "Z" suffix
    payload,
  });

  if (_buffer.length >= FLUSH_BATCH_SIZE) {
    void flush();
  }
}

// ---------------------------------------------------------------------------
// CSRF helper (client-side)
// ---------------------------------------------------------------------------

/**
 * Read the CSRF token from the Django session cookie.
 * Returns an empty string in SSR / test contexts where `document` is absent.
 */
function getCsrf(): string {
  if (typeof document === "undefined") return "";
  return (
    document.cookie
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("csrftoken="))
      ?.split("=")[1] ?? ""
  );
}

// ---------------------------------------------------------------------------
// Flush helpers
// ---------------------------------------------------------------------------

/**
 * Async fetch-based flush — used during normal operation.
 * Non-blocking; swallows errors after logging.
 */
export async function flush(): Promise<void> {
  if (!_sessionId || _buffer.length === 0) return;

  const batch = _buffer.splice(0, _buffer.length); // drain buffer atomically

  const body: BatchIngestPayload = {
    session_id: _sessionId,
    events: batch,
  };

  try {
    await fetch(INGEST_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Defence-in-depth: forward the CSRF token so this client survives
        // if the API is ever reconfigured with csrf=True.
        // sendBeacon (used in flushSync) cannot set custom headers — that
        // path is safe because Django Ninja defaults to csrf=False.
        "X-CSRFToken": getCsrf(),
      },
      body: JSON.stringify(body),
      // keepalive keeps the request alive past page navigation.
      keepalive: true,
      // credentials: "include" sends the Django session cookie cross-origin.
      credentials: "include",
    });
  } catch (err) {
    // Re-buffer dropped events so they can be retried on the next flush.
    _buffer.unshift(...batch);
    console.warn("[Telemetry] flush failed — events re-queued.", err);
  }
}

/**
 * Synchronous Beacon-based flush — used on page unload only.
 * navigator.sendBeacon is fire-and-forget; returns false if the UA
 * refuses the request (quota exceeded, etc.).
 */
export function flushSync(): void {
  if (!_sessionId || _buffer.length === 0) return;

  const batch = _buffer.splice(0, _buffer.length);
  const body: BatchIngestPayload = {
    session_id: _sessionId,
    events: batch,
  };

  const ok = navigator.sendBeacon(
    INGEST_URL,
    new Blob([JSON.stringify(body)], { type: "application/json" })
  );

  if (!ok) {
    // Put events back — they will be lost on unload, but at least they
    // are available if the component hasn't fully unmounted yet.
    _buffer.unshift(...batch);
    console.warn("[Telemetry] sendBeacon refused — events re-queued.");
  }
}
