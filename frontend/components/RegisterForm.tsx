"use client";

/**
 * RegisterForm — self-service account creation for Professors.
 * Students no longer sign up here (they use the friction-free modal).
 * This form is now hardcoded to request a TEACHER account and requires
 * the TEACHER_SIGNUP_CODE.
 */

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { postJson, destinationForRole, fieldClass, type AuthRedirectContext } from "./auth";

interface RegisterResponse {
  id: number;
  email: string;
  full_name: string;
  role: string;
}

export default function RegisterForm({ locale, dict }: AuthRedirectContext) {
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // Hardcoded to TEACHER since this page is now only for professors
  const role = "TEACHER";
  const [teacherCode, setTeacherCode] = useState("");

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (password !== confirm) {
      setError(dict.auth.passwordMismatch);
      return;
    }

    setLoading(true);
    const res = await postJson<RegisterResponse>("/api/v1/auth/register", {
      email,
      full_name: fullName,
      password,
      role,
      teacher_code: teacherCode,
    });

    if (res.ok && res.data) {
      // Professor accounts always go to the Django Admin console.
      window.location.href = "/admin/";
      return;
    }

    if (res.status === 0) {
      setError(dict.tutor.networkError);
    } else {
      setError(res.message ?? dict.auth.signUpTitle);
    }
    setLoading(false);
  }

  return (
    <div className="w-full max-w-md">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-900 text-white font-bold select-none">
          S
        </div>
        <span className="text-xl font-semibold text-gray-900">
          {dict.meta.appName}
        </span>
      </div>

      <h1 className="mb-6 text-2xl font-semibold text-gray-900">
        Professor Registration
      </h1>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="fullName" className="text-sm font-medium text-gray-700">
            {dict.auth.fullName}
          </label>
          <input
            id="fullName"
            type="text"
            required
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="text-sm font-medium text-gray-700">
            {dict.auth.email}
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="password" className="text-sm font-medium text-gray-700">
              {dict.auth.password}
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={fieldClass}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="confirm" className="text-sm font-medium text-gray-700">
              {dict.auth.confirmPassword}
            </label>
            <input
              id="confirm"
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={fieldClass}
            />
          </div>
        </div>

        {/* Access Code always required for TEACHER */}
        <div className="flex flex-col gap-1">
          <label htmlFor="teacherCode" className="text-sm font-medium text-gray-700">
            {dict.auth.professorAccessCode}
          </label>
          <p className="mb-1 text-xs text-gray-500">
            Provided by your university administrator.
          </p>
          <input
            id="teacherCode"
            type="password"
            required
            value={teacherCode}
            onChange={(e) => setTeacherCode(e.target.value)}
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
          {loading ? "…" : dict.auth.createAccount}
        </button>
      </form>

      <p className="mt-8 text-center text-sm text-gray-500">
        Already have an account?{" "}
        <a
          href={`/${locale}/professor-login`}
          className="font-medium text-gray-900 underline underline-offset-4 hover:text-gray-600"
        >
          {dict.auth.signInTitle}
        </a>
      </p>
    </div>
  );
}