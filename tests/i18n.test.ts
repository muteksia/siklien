import { describe, expect, it } from "bun:test";
import enMessages from "../src/locales/en.json";
import idMessages from "../src/locales/id.json";
import {
  normalizeLocale,
  resolveLocale,
  translate,
  type TranslationKey,
} from "../src/lib/i18n";

describe("i18n locale resolution", () => {
  it("normalizes primary locale subtags", () => {
    expect(normalizeLocale("id-ID")).toBe("id");
    expect(normalizeLocale("EN-us")).toBe("en");
    expect(normalizeLocale("  ")).toBe("");
  });

  it("follows supported browser locales in browser mode", () => {
    expect(resolveLocale("browser", "id-ID")).toEqual({
      language: "id",
      fallbackToEnglish: false,
    });
    expect(resolveLocale("browser", "en-US")).toEqual({
      language: "en",
      fallbackToEnglish: false,
    });
  });

  it("falls back to English without changing browser preference", () => {
    expect(resolveLocale("browser", "fr-FR")).toEqual({
      language: "en",
      fallbackToEnglish: true,
    });
    expect(resolveLocale("browser", undefined)).toEqual({
      language: "en",
      fallbackToEnglish: true,
    });
  });

  it("explicit preferences override browser locale", () => {
    expect(resolveLocale("en", "id-ID").language).toBe("en");
    expect(resolveLocale("id", "en-US").language).toBe("id");
  });

  it("keeps JSON catalogs complete and preserves placeholders", () => {
    expect(Object.keys(idMessages).sort()).toEqual(Object.keys(enMessages).sort());

    for (const [key, englishValue] of Object.entries(enMessages)) {
      const translated = (idMessages as Record<string, string>)[key];
      expect(translated?.trim().length).toBeGreaterThan(0);

      const englishPlaceholders = englishValue.match(/\{[^}]+\}/g)?.sort() ?? [];
      const translatedPlaceholders = translated.match(/\{[^}]+\}/g)?.sort() ?? [];
      expect(translatedPlaceholders).toEqual(englishPlaceholders);
    }
  });

  it("interpolates and falls back safely", () => {
    expect(translate("en", "moduleCount", { count: 3 })).toBe("3 modules");
    expect(translate("id", "moduleCount", { count: 3 })).toBe("3 modul");
    expect(translate("en", "unknownKey" as TranslationKey)).toBe("unknownKey");
  });
});
