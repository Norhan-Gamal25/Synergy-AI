"use client";

/**
 * LoginForm — email + password sign-in.
 *
 * On success the server role decides the destination:
 *   STUDENT → student workspace   |   TEACHER/ADMIN → /admin/ console.
 */

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";

import { postJson, destinationForRole, fieldClass, type AuthRedirectContext } from "./auth";

interface LoginResponse {
  id: number;
  email: string;
  full_name: string;
  role: string;
}

export default function LoginForm({ locale, dict }: AuthRedirectContext) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    const res = await postJson<LoginResponse>("/api/v1/auth/login", {
      email,
      password,
    });

    if (res.ok && res.data) {
      // Full page navigation for the Django-admin console; client route for Next pages.
      const dest = destinationForRole(locale, res.data.role);
      if (dest.startsWith("/admin")) {
        window.location.href = dest;
      } else {
        router.push(dest);
      }
      return;
    }

    setError(
      res.message ??
        (res.status === 0 ? dict.tutor.networkError : dict.auth.signInTitle),
    );
    setLoading(false);
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-900 text-white font-bold select-none">
          S
        </div>
        <span className="text-xl font-semibold text-gray-900">
          {dict.meta.appName}
        </span>
      </div>

      <h1 className="mb-6 text-2xl font-semibold text-gray-900">
        {dict.auth.signInTitle}
      </h1>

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
          {dict.auth.signInTitle}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-gray-500">
        {dict.auth.noAccountYet}{" "}
        <a
          href={`/${locale}/register`}
          className="font-medium text-gray-900 underline underline-offset-4 hover:text-gray-600"
        >
          {dict.auth.createAccount}
        </a>
      </p>
    </div>
  );
}
