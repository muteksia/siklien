import enJson from "../locales/en.json";
import idJson from "../locales/id.json";
import type { LocaleMessages } from "../locales/types";

export type LanguagePreference = "browser" | "en" | "id";
export type ResolvedLanguage = "en" | "id";

export interface ResolvedLocale {
  language: ResolvedLanguage;
  fallbackToEnglish: boolean;
}

export const enMessages: LocaleMessages = enJson;
export const idMessages: LocaleMessages = idJson;

export const translations = {
  en: enMessages,
  id: idMessages,
} satisfies Record<ResolvedLanguage, LocaleMessages>;

export type TranslationKey = keyof LocaleMessages;

export function normalizeLocale(locale: string | undefined): string {
  return (locale ?? "").trim().toLowerCase().split("-")[0];
}

export function resolveLocale(
  preference: LanguagePreference,
  browserLocale: string | undefined,
): ResolvedLocale {
  if (preference === "en") return { language: "en", fallbackToEnglish: false };
  if (preference === "id") return { language: "id", fallbackToEnglish: false };

  const primary = normalizeLocale(browserLocale);
  if (primary === "id") return { language: "id", fallbackToEnglish: false };
  if (primary === "en") return { language: "en", fallbackToEnglish: false };
  return { language: "en", fallbackToEnglish: true };
}

export function getBrowserLocale(): string {
  if (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage) {
    return chrome.i18n.getUILanguage();
  }
  return typeof navigator !== "undefined" ? navigator.language : "en";
}

export function translate(
  language: ResolvedLanguage,
  key: TranslationKey,
  values?: Record<string, string | number>,
): string {
  const languageText = (translations[language] as Partial<Record<TranslationKey, string>>)[key];
  const englishText = translations.en[key];
  let text = languageText ?? englishText ?? key;
  for (const [name, value] of Object.entries(values ?? {})) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}
