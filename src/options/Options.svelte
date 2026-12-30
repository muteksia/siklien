<script lang="ts">
  import { onMount } from "svelte";
  import {
    getHandles,
    queryReadPermission,
    requestReadPermission,
  } from "../lib/handle_store";
  import type ModuleMeta from "../lib/module_meta";
  import {
    getDeveloperMode,
    getHotSwapModuleIds,
    getSavedModules,
    setHotSwapActiveModuleIds,
    setHotSwapModuleIds,
    setDeveloperMode,
    STORAGE_KEYS,
  } from "../lib/storage";
  import {
    isHotSwapping,
    startHotSwap,
    stopAllHotSwaps,
    stopHotSwap,
    type HotSwapStatus,
  } from "../lib/hot_swap";
  import {
    initializeTheme,
    saveThemePreference,
    type ThemePreference,
  } from "../lib/theme";

  interface HotSwapModuleState {
    meta: ModuleMeta;
    status: HotSwapStatus;
    error?: string;
    lastAppliedAt?: number;
  }

  let isHotSwap = $state(false);
  let moduleStates = $state<HotSwapModuleState[]>([]);
  let activeTab = $state<"general" | "developer">("general");
  let themePreference = $state<ThemePreference>("system");
  let developerMode = $state(false);
  let hotSwapModuleIds = $state<Set<string>>(new Set());
  let hotSwapOwner = $state(false);
  let hotSwapRunningCount = $state(0);
  let hotSwapRunningIds = new Set<string>();
  let releaseHotSwapLock: (() => void) | undefined;
  let snapshotShortcut = $state("");
  let snapshotCommandName = $state("Capture snapshot as MHTML");

  async function acquireHotSwapLock() {
    if (!("locks" in navigator)) return;

    await navigator.locks.request("siklien-hot-swap-owner", async () => {
      hotSwapOwner = true;
      isHotSwap = true;
      await syncModulesFromStorage(false);
      if (hotSwapModuleIds.size > 0) activeTab = "developer";

      await new Promise<void>((resolve) => {
        releaseHotSwapLock = resolve;
      });

      releaseHotSwapLock = undefined;
      hotSwapOwner = false;
      stopAllHotSwaps();
    });
  }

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

  async function updateThemePreference(event: Event) {
    const preference = (event.currentTarget as HTMLSelectElement)
      .value as ThemePreference;
    themePreference = preference;
    await saveThemePreference(preference);
  }

  async function updateDeveloperMode(event: Event) {
    const enabled = (event.currentTarget as HTMLInputElement).checked;
    developerMode = enabled;
    await setDeveloperMode(enabled);

    if (!enabled) {
      stop();
      hotSwapRunningCount = 0;
      if (activeTab === "developer") activeTab = "general";
    } else if (hotSwapOwner) {
      void syncModulesFromStorage(false);
    }
  }

  function updateModuleState(
    id: string,
    patch: Partial<HotSwapModuleState>,
  ) {
    moduleStates = moduleStates.map((item) =>
      item.meta.id === id ? { ...item, ...patch } : item,
    );
  }

  function startModuleHotSwap(id: string, dir: FileSystemDirectoryHandle) {
    startHotSwap(id, dir, {
      onStatus: (status, message) => {
        if (status === "active") {
          hotSwapRunningIds.add(id);
        } else {
          hotSwapRunningIds.delete(id);
        }
        hotSwapRunningCount = hotSwapRunningIds.size;
        void setHotSwapActiveModuleIds(Array.from(hotSwapRunningIds));
        updateModuleState(id, {
          status,
          error:
            status === "error" || status === "needs-permission"
              ? message
              : undefined,
        });
      },
      onApplied: (timestamp) => {
        updateModuleState(id, { lastAppliedAt: timestamp, error: undefined });
      },
    });
  }

  async function syncModulesFromStorage(requestPermissions: boolean) {
    const saved = await getSavedModules();
    const activeModules = saved.filter((m) => m.active);
    const activeIds = new Set(activeModules.map((m) => m.id));
    const prunedIds = Array.from(hotSwapModuleIds).filter((id) => activeIds.has(id));
    if (prunedIds.length !== hotSwapModuleIds.size) {
      hotSwapModuleIds = new Set(prunedIds);
      void setHotSwapModuleIds(prunedIds);
    }

    for (const prev of moduleStates) {
      if (!activeIds.has(prev.meta.id) && isHotSwapping(prev.meta.id)) {
        stopHotSwap(prev.meta.id);
      }
    }

    const handles = await getHandles(activeModules.map((m) => m.id));
    const permissions = new Map<string, PermissionState>();

    if (!requestPermissions) {
      await Promise.all(
        activeModules.map(async (m) => {
          const dir = handles.get(m.id);
          if (dir) permissions.set(m.id, await queryReadPermission(dir));
        }),
      );
    }

    const prevMap = new Map(moduleStates.map((s) => [s.meta.id, s]));
    const nextStates: HotSwapModuleState[] = [];

    for (const module of activeModules) {
      const prev = prevMap.get(module.id);
      const dir = handles.get(module.id);

      if (!dir) {
        if (isHotSwapping(module.id)) stopHotSwap(module.id);
        nextStates.push({
          meta: module,
          status: "missing-handle",
          error: "Folder handle not found. Re-add module in popup.",
          lastAppliedAt: prev?.lastAppliedAt,
        });
        continue;
      }

      let perm = permissions.get(module.id) ?? (await queryReadPermission(dir));
      if (perm !== "granted" && requestPermissions) {
        if (await requestReadPermission(dir)) perm = "granted";
      }

      if (perm !== "granted") {
        if (isHotSwapping(module.id)) stopHotSwap(module.id);
        nextStates.push({
          meta: module,
          status: "needs-permission",
          error: "Read permission required to hot-swap this folder.",
          lastAppliedAt: prev?.lastAppliedAt,
        });
        continue;
      }

      if (developerMode && isHotSwap && hotSwapModuleIds.has(module.id)) {
        if (!isHotSwapping(module.id)) {
          startModuleHotSwap(module.id, dir);
        }
        nextStates.push({
          meta: module,
          status:
            prev?.status === "error"
              ? "error"
              : prev?.status === "active"
                ? "active"
                : "stopped",
          error: prev?.status === "error" ? prev.error : undefined,
          lastAppliedAt: prev?.lastAppliedAt,
        });
      } else {
        if (isHotSwapping(module.id)) stopHotSwap(module.id);
        nextStates.push({
          meta: module,
          status: "stopped",
          lastAppliedAt: prev?.lastAppliedAt,
        });
      }
    }

    moduleStates = nextStates;
    hotSwapRunningCount = hotSwapRunningIds.size;
  }

  function stop() {
    stopAllHotSwaps();
    hotSwapRunningIds.clear();
    hotSwapRunningCount = 0;
    void setHotSwapActiveModuleIds([]);
    isHotSwap = false;
    moduleStates = moduleStates.map((item) =>
      item.status === "missing-handle" || item.status === "needs-permission"
        ? item
        : { ...item, status: "stopped", error: undefined },
    );
  }

  onMount(() => {
    void syncSnapshotCommand();
    void initializeTheme().then((preference) => {
      themePreference = preference;
    });
    void getDeveloperMode().then((enabled) => {
      developerMode = enabled;
      if (!enabled && activeTab === "developer") activeTab = "general";
      if (enabled && hotSwapOwner) void syncModulesFromStorage(false);
    });
    void getHotSwapModuleIds().then((ids) => {
      hotSwapModuleIds = new Set(ids);
      if (hotSwapOwner) void syncModulesFromStorage(false);
    });
    void acquireHotSwapLock();

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== "local") return;

      if (changes[STORAGE_KEYS.DEVELOPER_MODE]) {
        const enabled = changes[STORAGE_KEYS.DEVELOPER_MODE].newValue === true;
        developerMode = enabled;
        if (!enabled) {
          stop();
          hotSwapRunningCount = 0;
          if (activeTab === "developer") activeTab = "general";
        }
      }

      if (changes[STORAGE_KEYS.HOT_SWAP_MODULE_IDS]) {
        const ids = changes[STORAGE_KEYS.HOT_SWAP_MODULE_IDS].newValue;
        hotSwapModuleIds = new Set(
          Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [],
        );
        void syncModulesFromStorage(false);
      }

      if (changes[STORAGE_KEYS.SAVED_MODULES]) {
        void syncModulesFromStorage(false);
      }
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    window.addEventListener("focus", syncSnapshotCommand);
    const onPageHide = () => {
      stopAllHotSwaps();
      hotSwapRunningIds.clear();
      void setHotSwapModuleIds([]);
      void setHotSwapActiveModuleIds([]);
    };

    window.addEventListener("pagehide", onPageHide);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      window.removeEventListener("focus", syncSnapshotCommand);
      window.removeEventListener("pagehide", onPageHide);
      void setHotSwapModuleIds([]);
      void setHotSwapActiveModuleIds([]);
      releaseHotSwapLock?.();
      releaseHotSwapLock = undefined;
      stopAllHotSwaps();
    };
  });
</script>

<main class="min-h-screen bg-canvas text-ink">
  <div class="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
    <header class="mb-7">
      <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-accent">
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
          ? 'border-accent text-ink'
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
          ? 'border-accent text-ink'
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
        <div class="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between">
          <div class="space-y-1">
            <h2 class="text-base font-semibold">Appearance</h2>
            <p class="text-sm text-muted">
              Choose a theme or follow your operating system.
            </p>
          </div>
          <label class="flex shrink-0 items-center gap-3 text-sm">
            <span class="text-muted">Theme</span>
            <select
              class="h-9 min-w-32 rounded-md border border-line bg-surface px-3 text-ink"
              value={themePreference}
              onchange={updateThemePreference}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </div>

        <div class="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between">
          <div class="space-y-1">
            <h2 class="text-base font-semibold">Developer Mode</h2>
            <p class="text-sm text-muted">
              Enable Hot Swap and page snapshots.
            </p>
          </div>
          <label class="inline-flex cursor-pointer items-center gap-3 text-sm">
            <span class="text-muted">{developerMode ? "On" : "Off"}</span>
            <input
              type="checkbox"
              role="switch"
              class="h-5 w-9 cursor-pointer accent-accent"
              checked={developerMode}
              onchange={updateDeveloperMode}
            />
          </label>
        </div>

        <div class="space-y-1 py-6">
          <h2 class="text-base font-semibold">About</h2>
          <p class="text-sm text-muted">
            Manage local client-side modules from the SiKlien popup.
          </p>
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
          <div class="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2.5">
            <div>
              <p class="text-sm font-medium">{snapshotCommandName}</p>
              <p class="text-xs text-muted">Shortcut: {snapshotShortcut}</p>
            </div>
            <button
              type="button"
              class="h-8 shrink-0 cursor-pointer rounded-md border border-line bg-surface px-3 text-xs font-medium transition-colors hover:bg-surface-raised"
              onclick={() => chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}
            >
              Change shortcut
            </button>
          </div>
        </header>

        <section class="space-y-5" aria-labelledby="hot-swap-heading">
          <div class="space-y-1">
            <h3 id="hot-swap-heading" class="text-base font-semibold">Hot Swap</h3>
            <p class="text-sm text-muted">
              Enable Hot Swap for active modules from the popup.
            </p>
          </div>

          {#if hotSwapRunningCount > 0}
            <p class="border-l-2 border-warn bg-warn-soft px-3 py-2.5 text-sm text-ink">
              Keep this Options tab open while Hot Swap is running. Closing it stops the watcher.
            </p>
          {:else if hotSwapOwner && hotSwapModuleIds.size > 0}
            <p class="border-l-2 border-warn bg-warn-soft px-3 py-2.5 text-sm text-ink">
              Selected modules need permission or are not ready yet.
            </p>
          {:else if !hotSwapOwner}
            <p class="border-l-2 border-warn bg-warn-soft px-3 py-2.5 text-sm text-ink">
              Another Options page currently owns the Hot Swap watcher.
            </p>
          {/if}

          <p class="text-sm text-muted">
            Watching <span class="font-medium text-ink">{hotSwapRunningCount}</span> active module{hotSwapRunningCount === 1 ? "" : "s"}.
          </p>
        </section>
    </div>
    {/if}
  </div>
</main>
