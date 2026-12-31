export type ThemePreference = "system" | "light" | "dark";

const THEME_STORAGE_KEY = "themePreference";

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function applyTheme(preference: ThemePreference) {
  if (preference === "system") {
    delete document.documentElement.dataset.theme;
    return;
  }

  document.documentElement.dataset.theme = preference;
}

let themeListenerAttached = false;

export async function initializeTheme(): Promise<ThemePreference> {
  const stored = await chrome.storage.local.get(THEME_STORAGE_KEY);
  const preference = isThemePreference(stored[THEME_STORAGE_KEY])
    ? stored[THEME_STORAGE_KEY]
    : "system";

  applyTheme(preference);

  if (!themeListenerAttached) {
    themeListenerAttached = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !(THEME_STORAGE_KEY in changes)) return;
      const next = changes[THEME_STORAGE_KEY].newValue;
      applyTheme(isThemePreference(next) ? next : "system");
    });
  }

  return preference;
}

export async function saveThemePreference(preference: ThemePreference) {
  applyTheme(preference);
  await chrome.storage.local.set({ [THEME_STORAGE_KEY]: preference });
}