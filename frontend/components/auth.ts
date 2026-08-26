"use client";

/**
 * Shared auth plumbing for LoginForm / RegisterForm.
 *
 * Redirect policy — the product's front door depends on who you are:
 *   STUDENT           → /{locale}/workspace/<default assignment>
 *   TEACHER / ADMIN   → /admin/  (professor console, same origin via proxy)
 */

import type { Dictionary } from "../lib/i18n/types";

export interface AuthRedirectContext {
  locale: string;
  dict: Dictionary;
}

/** Default assignment students land in after sign-in. */
export const DEFAULT_WORKSPACE = "cs-two-sum";

export function destinationForRole(locale: string, role: string): string {
  if (role === "STUDENT") {
    return `/${locale}/workspace/${DEFAULT_WORKSPACE}`;
  }
  // Professors land on the Django-Admin console (proxied same-origin).
  return "/admin/";
}

export async function postJson<T>(
  url: string,
  body: unknown,
): Promise<{ ok: boolean; status: number; data: T | null; message?: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": getCsrfToken(),
      },
      credentials: "include",
      body: JSON.stringify(body),
    });

    let data: T | null = null;
    let message: string | undefined;
    try {
      const parsed = await res.json();
      data = parsed as T;
      message =
        (parsed as { message?: string; detail?: string })?.message ??
        (parsed as { detail?: string })?.detail;
    } catch {
      // non-JSON error body
    }

    return { ok: res.ok, status: res.status, data, message };
  } catch {
    return { ok: false, status: 0, data: null, message: "network" };
  }
}

function getCsrfToken(): string {
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("csrftoken="));
  return match ? match.split("=")[1] : "";
}

/** Field-level styling shared by both forms. */
export const fieldClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900";
