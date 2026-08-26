/**
 * Login page — /[locale]/login
 *
 * Server component: resolves locale + dictionary, renders the client form.
 * Redirects students into the workspace and professors into /admin/.
 */

import type { Metadata } from "next";
import type { Locale } from "@/proxy";
import { getDictionary } from "@/lib/i18n";
import LoginForm from "@/components/LoginForm";

interface PageProps {
  params: Promise<{ locale: Locale }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const dict = await getDictionary((await params).locale);
  return { title: dict.auth.signInTitle };
}

export default async function LoginPage({ params }: PageProps) {
  const { locale } = await params;
  const dict = await getDictionary(locale);

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-24">
      <LoginForm locale={locale} dict={dict} />
    </main>
  );
}
