<script lang="ts">
  import { onMount } from "svelte";
  import Logo from "../lib/components/Logo.svelte";
  import {
    getDeveloperMode,
    setDeveloperMode,
    STORAGE_KEYS,
  } from "../lib/storage";
  import {
    initializeTheme,
    saveThemePreference,
    type ThemePreference,
  } from "../lib/theme";

  const appVersion = chrome.runtime.getManifest().version;
  let activeTab = $state<"general" | "developer">("general");
  let themePreference = $state<ThemePreference>("system");
  const themeOptions: readonly [ThemePreference, string][] = [
    ["system", "System"],
    ["light", "Light"],
    ["dark", "Dark"],
  ];
  let developerMode = $state(false);
  let snapshotShortcut = $state("");
  let snapshotCommandName = $state("Capture snapshot as MHTML");

  async function syncSnapshotCommand() {
    const commands = await chrome.commands.getAll();
    const snapshotCommand = commands.find(
      (command) => command.name === "capture_snapshot",
    );

    snapshotCommandName =
      snapshotCommand?.description || "Capture snapshot as MHTML";
    snapshotShortcut = snapshotCommand?.shortcut || "Not set";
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

      if (changes[STORAGE_KEYS.DEVELOPER_MODE]) {
        const enabled = changes[STORAGE_KEYS.DEVELOPER_MODE].newValue === true;
        developerMode = enabled;
        if (!enabled && activeTab === "developer") {
          activeTab = "general";
        }
      }
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    window.addEventListener("focus", syncSnapshotCommand);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      window.removeEventListener("focus", syncSnapshotCommand);
    };
  });
</script>

<main class="min-h-screen bg-canvas text-ink">
  <div class="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
    <header class="mb-7">
      <p
        class="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted"
      >
        <Logo size={14} />
        SiKlien
      </p>
      <h1 class="text-2xl font-semibold">Options</h1>
    </header>

    <div
      class="flex gap-6 border-b border-line"
      role="tablist"
      aria-label="Options sections"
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
        General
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
          Developer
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
          <h2 class="text-base font-semibold">Appearance</h2>
          <p class="text-base text-muted">
            Choose a theme or follow your operating system.
          </p>
        </div>
        <label class="flex shrink-0 items-center gap-3 text-sm">
          <span class="text-muted">Theme</span>
          <div
            class="inline-flex rounded-md border border-line bg-surface p-0.5"
            role="radiogroup"
            tabindex="-1"
            aria-label="Theme"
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
                {label}
              </button>
            {/each}
          </div>
        </label>
      </div>

      <div
        class="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="space-y-1">
          <h2 class="text-base font-semibold">Developer Mode</h2>
          <p class="text-base text-muted">
            Enable Hot Swap and page snapshots.
          </p>
        </div>
        <label class="inline-flex cursor-pointer items-center gap-3 text-sm">
          <span
            class={developerMode ? "font-medium text-active" : "text-muted"}
          >
            {developerMode ? "On" : "Off"}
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
          <h2 class="text-base font-semibold">About</h2>
          <p class="text-base text-muted">
            Manage local client-side modules from the SiKlien popup.
          </p>
        </div>
        <dl class="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 text-sm">
          <dt class="text-muted">Version</dt>
          <dd>{appVersion}</dd>
          <dt class="text-muted">Organization</dt>
          <dd>Tekaja</dd>
          <dt class="text-muted">Developer</dt>
          <dd>Fern Aerell</dd>
          <dt class="text-muted">Source</dt>
          <dd>
            <a
              class="text-active underline decoration-active/40 underline-offset-4 transition-colors hover:text-ink"
              href="https://github.com/tekajaa/siklien"
              target="_blank"
              rel="noopener noreferrer"
            >
              Github repo
            </a>
          </dd>
          <dt class="text-highlight">Report a bug</dt>
          <dd>
            <a
              class="text-highlight underline decoration-highlight/40 underline-offset-4 transition-colors hover:text-ink"
              href="https://github.com/tekajaa/siklien/issues"
              target="_blank"
              rel="noopener noreferrer"
            >
              Open an issue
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
          <h2 class="text-lg font-semibold">Developer tools</h2>
          <p class="text-sm text-muted">
            Tools for developing local client-side modules.
          </p>
          <div
            class="flex items-center justify-between gap-3 rounded-md border border-line bg-surface px-3 py-2.5"
          >
            <div>
              <p class="text-sm font-medium">{snapshotCommandName}</p>
              <p
                class={snapshotShortcut === "Not set"
                  ? "text-xs text-highlight"
                  : "text-xs text-active"}
              >
                Shortcut: {snapshotShortcut}
              </p>
            </div>
            <button
              type="button"
              class="h-9 shrink-0 cursor-pointer rounded-md border border-active/40 bg-active-soft px-3 text-sm font-medium text-active transition-colors hover:border-active hover:bg-active/10"
              onclick={() =>
                chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}
            >
              Change shortcut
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
              Hot Swap
            </h3>
            <p class="text-sm text-muted">
              Apply changes from a module folder without reloading the page.
            </p>
          </div>

          <dl class="space-y-3 text-sm">
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">Where</dt>
              <dd class="text-muted">
                Open the SiKlien popup. Hot Swap appears beside each active
                module.
              </dd>
            </div>
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">How to use</dt>
              <dd class="text-muted">
                Enable Developer Mode, activate the module, then select its Hot
                Swap icon. The popup footer shows how many modules are watching.
              </dd>
            </div>
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">Rules</dt>
              <dd class="text-muted">
                Inactive modules cannot be watched. Folder read permission is
                required, and only a running watcher is counted as active.
              </dd>
            </div>
            <div class="flex flex-col gap-1 sm:flex-row sm:gap-3">
              <dt class="w-28 shrink-0 font-medium">Runtime</dt>
              <dd class="text-muted">
                Hot Swap runs in the background without an extra tab. It stops
                when Developer Mode or module watching is turned off.
              </dd>
            </div>
          </dl>
        </section>
      </div>
    {/if}
  </div>
</main>
