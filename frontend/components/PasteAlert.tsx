"use client";

/**
 * PasteAlert — animated banner shown when a paste is intercepted.
 *
 * Three tones map to the platform's tiered integrity policy:
 *   "note"  — benign small paste (variable name, token): silent-ish,
 *             grey/neutral, no alarm. Coding involves these constantly.
 *   "warn"  — large paste: amber, logged, may be reviewed. Educational
 *             tone, never "illegal".
 *   "alert" — reserved for hard integrity outcomes (Sentinel escalations).
 *
 * The `key` prop on the outer div must change with every new paste event
 * so React remounts the element and restarts the CSS animation even when
 * two pastes happen in quick succession.
 */

import {
  ExclamationTriangleIcon,
  InformationCircleIcon,
  EyeIcon,
} from "@heroicons/react/24/solid";

type Tone = "note" | "warn" | "alert";

const TONE_STYLES: Record<Tone, { wrap: string; text: string; sub: string; icon: string; Icon: typeof ExclamationTriangleIcon }> = {
  note: {
    wrap: "bg-gray-50 border-gray-300 text-gray-700",
    text: "text-gray-800",
    sub: "text-gray-500",
    icon: "text-gray-400",
    Icon: InformationCircleIcon,
  },
  warn: {
    wrap: "bg-amber-50 border-amber-300 text-amber-900",
    text: "text-amber-900",
    sub: "text-amber-700",
    icon: "text-amber-500",
    Icon: EyeIcon,
  },
  alert: {
    wrap: "bg-red-50 border-red-300 text-red-800",
    text: "text-red-800",
    sub: "text-red-700",
    icon: "text-red-500",
    Icon: ExclamationTriangleIcon,
  },
};

interface PasteAlertProps {
  /** Incremented by parent on every paste event to force a re-mount. */
  alertKey: number;
  title: string;
  body: string;
  tone?: Tone;
}

export function PasteAlert({ alertKey, title, body, tone = "warn" }: PasteAlertProps) {
  if (alertKey === 0) return null;

  const s = TONE_STYLES[tone];

  return (
    <div
      key={alertKey}
      role={tone === "alert" ? "alert" : "status"}
      aria-live={tone === "alert" ? "assertive" : "polite"}
      className={[
        // Layout
        "flex items-start gap-3 rounded-md px-4 py-3 shadow-sm",
        // Colour by tone
        s.wrap,
        // Animation — defined in tailwind.config.ts keyframes
        "paste-alert-enter",
      ].join(" ")}
    >
      <s.Icon
        className={`mt-0.5 h-5 w-5 flex-shrink-0 ${s.icon}`}
        aria-hidden="true"
      />
      <div>
        <p className={`text-sm font-semibold leading-tight ${s.text}`}>{title}</p>
        <p className={`mt-0.5 text-xs ${s.sub}`}>{body}</p>
      </div>
    </div>
  );
}
