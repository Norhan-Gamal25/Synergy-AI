"use client";

/**
 * ProfessorLoginForm — email + password sign-in for professors only.
 *
 * On success always redirects to /admin/ (the Django Admin dashboard).
 * Never shown to students — they enter the workspace directly from the home page.
 */

import { useState, FormEvent } from "react";
import type { Dictionary } from "../lib/i18n/types";
import { postJson, fieldClass } from "./auth";

interface LoginResponse {
  id: number;
  email: string;
  full_name: string;
  role: string;
}

interface Props {
  locale: string;
  dict: Dictionary;
}

export default function ProfessorLoginForm({ locale, dict }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    const res = await postJson<LoginResponse>("/api/v1/auth/login", { email, password });

    if (res.ok && res.data) {
      // Professors always go to the Django Admin console.
      window.location.href = "/admin/";
      return;
    }

    setError(dict.auth.invalidProfessorCredentials);
    setLoading(false);
  }

  return (
    <div className="w-full max-w-sm">
      {/* Logo */}
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-900 text-white font-bold select-none">
          S
        </div>
        <span className="text-xl font-semibold text-gray-900">{dict.meta.appName}</span>
      </div>

      <h1 className="mb-1 text-2xl font-semibold text-gray-900">{dict.auth.signInTitle}</h1>
      <p className="mb-6 text-sm text-gray-500">
        {dict.meta.tagline}
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="text-sm font-medium text-gray-700">
            {dict.auth.email}
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="password" className="text-sm font-medium text-gray-700">
            {dict.auth.password}
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={fieldClass}
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="mt-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          {loading ? "…" : dict.auth.enterDashboard}
        </button>
      </form>

      {/* Sign-up Button for new professors */}
      <div className="mt-6 flex flex-col gap-3 border-t border-gray-200 pt-6">
        <p className="text-center text-sm text-gray-500">Don't have a professor account yet?</p>
        <a
          href={`/${locale}/register`}
          className="flex w-full items-center justify-center rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
        >
          Sign up as Professor
        </a>
      </div>

      {/* Back to student home */}
      <p className="mt-3 text-center text-sm text-gray-400">
        <a
          href={`/${locale}`}
          className="underline underline-offset-4 hover:text-gray-700 transition-colors"
        >
          {dict.nav.backToHome}
        </a>
      </p>
    </div>
  );
}