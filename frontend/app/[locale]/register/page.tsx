/**
 * Registration page — /[locale]/register
 *
 * Self-service account creation for Students and Professors.
 * Server component: resolves locale + dictionary, renders the client form.
 */

import type { Metadata } from "next";
import type { Locale } from "@/proxy";
import { getDictionary } from "@/lib/i18n";
import RegisterForm from "@/components/RegisterForm";

interface PageProps {
  params: Promise<{ locale: Locale }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const dict = await getDictionary((await params).locale);
  return { title: dict.auth.signUpTitle };
}

export default async function RegisterPage({ params }: PageProps) {
  const { locale } = await params;
  const dict = await getDictionary(locale);

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-24">
      <RegisterForm locale={locale} dict={dict} />
    </main>
  );
}
