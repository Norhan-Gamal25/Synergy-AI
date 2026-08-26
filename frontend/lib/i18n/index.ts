/**
 * Dictionary loader — dynamically imports the correct locale bundle.
 *
 * Using dynamic import (not a static require) means each locale's
 * dictionary is code-split into its own chunk and only loaded when
 * that locale is actually requested, keeping the initial JS payload small.
 */

import type { Locale } from "@/proxy";
import type { Dictionary } from "./types";

const loaders: Record<Locale, () => Promise<{ default: Dictionary }>> = {
  en: () => import("./dictionaries/en"),
  ar: () => import("./dictionaries/ar"),
};

export async function getDictionary(locale: Locale): Promise<Dictionary> {
  const loader = loaders[locale] ?? loaders["en"];
  const module = await loader();
  return module.default;
}

export type { Dictionary };
