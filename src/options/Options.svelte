<script lang="ts">
  import { onMount } from "svelte";
  import {
    getDeveloperMode,
    getLanguagePreference,
    setDeveloperMode,
    setLanguagePreference,
    STORAGE_KEYS,
  } from "../lib/storage";
  import {
    getBrowserLocale,
    resolveLocale,
    translate,
    type LanguagePreference,
    type ResolvedLanguage,
    type TranslationKey,
  } from "../lib/i18n";
  import {
    initializeTheme,
    saveThemePreference,
    type ThemePreference,
  } from "../lib/theme";

  const appVersion = chrome.runtime.getManifest().version;
  let activeTab = $state<"general" | "developer">("general");
  let themePreference = $state<ThemePreference>("system");
  const themeOptions: readonly [ThemePreference, TranslationKey][] = [
    ["system", "system"],
    ["light", "light"],
    ["dark", "dark"],
  ];
  let languagePreference = $state<LanguagePreference>("browser");
  let resolvedLanguage = $state<ResolvedLanguage>("en");
  let fallbackToEnglish = $state(false);
  let developerMode = $state(false);
  let snapshotShortcut = $state("");
  let snapshotCommandName = $state("Capture snapshot as MHTML");

  function t(key: TranslationKey, values?: Record<string, string | number>) {
    return translate(resolvedLanguage, key, values);
  }

  async function syncLocale() {
    const preference = await getLanguagePreference();
    languagePreference = preference;
    const resolved = resolveLocale(preference, getBrowserLocale());
    resolvedLanguage = resolved.language;
    fallbackToEnglish = resolved.fallbackToEnglish;
    void syncSnapshotCommand();
  }

  async function updateLanguagePreference(preference: LanguagePreference) {
    languagePreference = preference;
    await setLanguagePreference(preference);
    await syncLocale();
  }

  async function syncSnapshotCommand() {
    const commands = await chrome.commands.getAll();
    const snapshotCommand = commands.find(
      (command) => command.name === "capture_snapshot",
    );

    snapshotCommandName = t("captureSnapshot");
    snapshotShortcut = snapshotCommand?.shortcut || t("notSet");
  }

  function selectTab(tab: "general" | "developer") {
    activeTab = tab;
    document.getElementById(`tab-${tab}`)?.focus();
  }

  function onTabKeydown(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    if (!developerMode) return;
    selectTab(activeTab === "general" ? "developer" : "general");
  }

  async function updateThemePreferenceValue(preference: ThemePreference) {
    themePreference = preference;
    await saveThemePreference(preference);
  }

  async function updateDeveloperMode(event: Event) {
    const enabled = (event.currentTarget as HTMLInputElement).checked;
    developerMode = enabled;
    await setDeveloperMode(enabled);

    if (!enabled && activeTab === "developer") activeTab = "general";
  }

  onMount(() => {
    void syncLocale();
    void syncSnapshotCommand();
    void initializeTheme().then((preference) => {
      themePreference = preference;
    });
    void getDeveloperMode().then((enabled) => {
      developerMode = enabled;
      if (!enabled && activeTab === "developer") activeTab = "general";
    });

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== "local") return;

      if (changes[STORAGE_KEYS.LANGUAGE_PREFERENCE]) {
        void syncLocale();
      }
      if (changes[STORAGE_KEYS.DEVELOPER_MODE]) {
        const enabled = changes[STORAGE_KEYS.DEVELOPER_MODE].newValue === true;
        developerMode = enabled;
        if (!enabled && activeTab === "developer") {
          activeTab = "general";
        }
      }
    };

    const onVisibilityChanged = () => {
      if (document.visibilityState === "visible") void syncLocale();
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    window.addEventListener("focus", syncSnapshotCommand);
    window.addEventListener("focus", syncLocale);
    document.addEventListener("visibilitychange", onVisibilityChanged);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      window.removeEventListener("focus", syncSnapshotCommand);
      window.removeEventListener("focus", syncLocale);
      document.removeEventListener("visibilitychange", onVisibilityChanged);
    };
  });
</script>

<main class="min-h-screen bg-canvas text-ink">
  <div class="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
    <header class="mb-7">
      <p
        class="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted"
      >
        SiKlien
      </p>
      <h1 class="text-2xl font-semibold">{t("options")}</h1>
    </header>

    <div
      class="flex gap-6 border-b border-line"
      role="tablist"
      aria-label={t("optionsSections")}
      tabindex="-1"
      onkeydown={onTabKeydown}
    >
      <button
        id="tab-general"
        type="button"
        role="tab"
        aria-selected={activeTab === "general"}
        aria-controls="panel-general"
        tabindex={activeTab === "general" ? 0 : -1}
        class="border-b-2 px-1 pb-3 text-sm font-medium transition-colors {activeTab ===
        'general'
          ? 'border-accent/60 text-ink'
          : 'border-transparent text-muted hover:text-ink'}"
        onclick={() => (activeTab = "general")}
      >
        {t("general")}
      </button>
      {#if developerMode}
        <button
          id="tab-developer"
          type="button"
          role="tab"
          aria-selected={activeTab === "developer"}
          aria-controls="panel-developer"
          tabindex={activeTab === "developer" ? 0 : -1}
          class="border-b-2 px-1 pb-3 text-sm font-medium transition-colors {activeTab ===
          'developer'
            ? 'border-accent/60 text-ink'
            : 'border-transparent text-muted hover:text-ink'}"
          onclick={() => (activeTab = "developer")}
        >
          {t("developer")}
        </button>
      {/if}
    </div>

    <div
      id="panel-general"
      role="tabpanel"
      aria-labelledby="tab-general"
      tabindex="0"
      hidden={activeTab !== "general"}
      class="divide-y divide-line"
    >
      <div
        class="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="space-y-1">
          <h2 class="text-base font-semibold">{t("language")}</h2>
        </div>
        <label class="flex shrink-0 items-center gap-3 text-sm">
          <select
            class="h-10 rounded-md border border-line bg-surface px-3 text-ink"
            value={languagePreference}
            aria-label={t("language")}
            onchange={(event) =>
              updateLanguagePreference(
                (event.currentTarget as HTMLSelectElement).value as LanguagePreference,
              )}
          >
            <option value="browser">{t("browserLanguage")}</option>
            <option value="en">{t("english")}</option>
            <option value="id">{t("indonesian")}</option>
          </select>
        </label>
      </div>
      {#if fallbackToEnglish && languagePreference === "browser"}
        <p class="rounded-md bg-highlight-soft px-3 py-2 text-sm text-highlight">
          {t("languageFallback")}
        </p>
      {/if}
      <div
        class="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="space-y-1">
          <h2 class="text-base font-semibold">{t("appearance")}</h2>
          <p class="text-base text-muted">
            {t("appearanceDescription")}
          </p>
        </div>
        <label class="flex shrink-0 items-center gap-3 text-sm">
          <span class="text-muted">{t("theme")}</span>
          <div
            class="inline-flex rounded-md border border-line bg-surface p-0.5"
            role="radiogroup"
            tabindex="-1"
            aria-label={t("theme")}
            onkeydown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return;
              event.preventDefault();
              const order: ThemePreference[] = ["system", "light", "dark"];
              const current = order.indexOf(themePreference);
              const step = event.key === "ArrowRight" ? 1 : -1;
              const next =
                order[(current + step + order.length) % order.length];
              void updateThemePreferenceValue(next);
              document
                .querySelector<HTMLButtonElement>(
                  `[data-theme-option="${next}"]`,
                )
                ?.focus();
            }}
          >
            {#each themeOptions as [value, label] (value)}
              <button
                type="button"
                role="radio"
                data-theme-option={value}
                aria-checked={themePreference === value}
                tabindex={themePreference === value ? 0 : -1}
                class="h-10 min-w-16 cursor-pointer rounded px-3 text-sm font-medium transition-colors {themePreference ===
                value
                  ? 'bg-accent-soft text-accent'
                  : 'text-muted hover:bg-surface-raised hover:text-ink'}"
                onclick={() => updateThemePreferenceValue(value)}
              >
                {t(label)}
              </button>
            {/each}
          </div>
        </label>
      </div>

      <div
        class="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="space-y-1">
          <h2 class="text-base font-semibold">{t("developerMode")}</h2>
          <p class="text-base text-muted">
            {t("developerModeDescription")}
          </p>
        </div>
        <label class="inline-flex cursor-pointer items-center gap-3 text-sm">
          <span
            class={developerMode ? "font-medium text-active" : "text-muted"}
          >
            {developerMode ? t("on") : t("off")}
          </span>
          <input
            type="checkbox"
            role="switch"
            class="h-5 w-9 cursor-pointer accent-active"
            checked={developerMode}
            onchange={updateDeveloperMode}
          />
        </label>
      </div>

      <div id="about" class="space-y-4 py-6">
        <div class="space-y-1">
          <h2 class="text-base font-semibold">{t("about")}</h2>
          <p class="text-base text-muted">
            {t("aboutDescription")}
          </p>
        </div>
        <dl class="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 text-sm">
          <dt class="text-muted">{t("version")}</dt>
          <dd>{appVersion}</dd>
          <dt class="text-muted">{t("organization")}</dt>
          <dd>Tekaja</dd>
          <dt class="text-muted">{t("developer")}</dt>
          <dd>Fern Aerell</dd>
          <dt class="text-muted">{t("source")}</dt>
          <dd>
            <a
              class="text-active underline decoration-active/40 underline-offset-4 transition-colors hover:text-ink"
              href="https://github.com/tekajaa/siklien"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("githubRepo")}
            </a>
          </dd>
          <dt class="text-highlight">{t("reportBug")}</dt>
          <dd>
            <a
              class="text-highlight underline decoration-highlight/40 underline-offset-4 transition-colors hover:text-ink"
              href="https://github.com/tekajaa/siklien/issues"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("openIssue")}
            </a>
          </dd>
        </dl>
      </div>
    </div>
    {#if developerMode}
      <div
        id="panel-developer"
        role="tabpanel"
        aria-labelledby="tab-developer"
        tabindex="0"
        hidden={activeTab !== "developer"}
        class="space-y-6 pt-6"
      >
        <header class="space-y-3">
          <h2 class="text-lg font-semibold">{t("developerTools")}</h2>
          <p class="text-sm text-muted">
            {t("developerToolsDescription")}
          </p>
          <div
            class="flex items-center justify-between gap-3 rounded-md border border-line bg-surface px-3 py-2.5"
          >
            <div>
              <p class="text-sm font-medium">{snapshotCommandName}</p>
              <p
                class={snapshotShortcut === t("notSet")
                  ? "text-xs text-highlight"
                  : "text-xs text-active"}
              >
                {t("shortcut")}: {snapshotShortcut}
              </p>
            </div>
            <button
              type="button"
              class="h-9 shrink-0 cursor-pointer rounded-md border border-active/40 bg-active-soft px-3 text-sm font-medium text-active transition-colors hover:border-active hover:bg-active/10"
              onclick={() =>
                chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}
            >
              {t("changeShortcut")}
            </button>
          </div>
        </header>

        <section
          class="space-y-3 border-t border-line pt-5"
          aria-labelledby="hot-swap-info-heading"
        >
          <div class="space-y-1">
            <h3
              id="hot-swap-info-heading"
              class="text-base font-semibold text-ink"
            >
              {t("hotSwap")}
            </h3>
            <p class="text-sm text-muted">
              {t("hotSwapDescription")}
            </p>
          </div>

          <dl class="space-y-3 text-sm">
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">{t("where")}</dt>
              <dd class="text-muted">
                {t("whereDescription")}
              </dd>
            </div>
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">{t("howToUse")}</dt>
              <dd class="text-muted">
                {t("howToUseDescription")}
              </dd>
            </div>
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">{t("rules")}</dt>
              <dd class="text-muted">
                {t("rulesDescription")}
              </dd>
            </div>
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">{t("runtime")}</dt>
              <dd class="text-muted">
                {t("runtimeDescription")}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    {/if}
  </div>
</main>
