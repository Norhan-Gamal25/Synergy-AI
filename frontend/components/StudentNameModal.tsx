"use client";

/**
 * StudentNameModal — shown once before a student enters the workspace.
 *
 * Asks for a display name, calls POST /api/v1/auth/guest-login to create
 * (or retrieve) a lightweight student account, then calls onComplete()
 * so the workspace can proceed with a valid session cookie.
 *
 * The modal is rendered as a full-screen overlay so it cannot be dismissed
 * by clicking outside — the student must provide a name to continue.
 */

import { useState, FormEvent, useEffect } from "react";
import type { Dictionary } from "../lib/i18n/types";

interface Props {
  dict: Dictionary;
  onComplete: (studentName: string) => void;
}

export default function StudentNameModal({ dict, onComplete }: Props) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Auto-focus the input when the modal mounts.
  useEffect(() => {
    document.getElementById("student-name-input")?.focus();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(dict.studentEntry.nameRequired);
      return;
    }
    setError("");
    setLoading(true);

    try {
      // Get CSRF token from cookie.
      const csrf = document.cookie
        .split(";")
        .map((c) => c.trim())
        .find((c) => c.startsWith("csrftoken="))
        ?.split("=")[1] ?? "";

      const res = await fetch("/api/v1/auth/guest-login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
        credentials: "include",
        body: JSON.stringify({ display_name: trimmed }),
      });

      if (res.ok) {
        onComplete(trimmed);
        return;
      }
    } catch {
      // Network error — still proceed locally so the student is not blocked.
    }

    // Fallback: proceed even if the server is unreachable.
    onComplete(trimmed);
  }

  return (
    /* Full-screen overlay */
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-2xl">
        {/* Cat icon */}
        <div className="mb-4 text-4xl text-center select-none" aria-hidden>
          🐱
        </div>

        <h2 id="modal-title" className="mb-1 text-xl font-bold text-center text-gray-900">
          {dict.studentEntry.modalTitle}
        </h2>
        <p className="mb-6 text-sm text-center text-gray-500">
          {dict.studentEntry.modalBody}
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <input
            id="student-name-input"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={dict.studentEntry.namePlaceholder}
            className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900"
            autoComplete="given-name"
          />

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-gray-900 py-2.5 text-sm font-semibold text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
          >
            {loading ? "…" : dict.studentEntry.startButton}
          </button>
        </form>
      </div>
    </div>
  );
}