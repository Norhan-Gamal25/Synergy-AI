/**
 * Professor login page — /[locale]/professor-login
 */
import type { Metadata } from "next";
import type { Locale } from "@/proxy";
import { getDictionary } from "@/lib/i18n";
import ProfessorLoginForm from "@/components/ProfessorLoginForm";

interface PageProps {
  params: Promise<{ locale: Locale }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const dict = await getDictionary((await params).locale);
  return { title: `${dict.auth.signInTitle} — ${dict.meta.appName}` };
}

export default async function ProfessorLoginPage({ params }: PageProps) {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-6 py-24">
      <ProfessorLoginForm locale={locale} dict={dict} />
    </main>
  );
}