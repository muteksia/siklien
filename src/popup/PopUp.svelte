<script lang="ts">
  import { onMount } from "svelte";
  import iconSearchPng from "../assets/icon-search.png";
  import {
    deleteHandle,
    getHandles,
    getHandleWithReadPermission,
    saveHandle,
  } from "../lib/handle_store";
  import type ModuleMeta from "../lib/module_meta";
  import { buildBundle, readManifest } from "../lib/module_utils";
  import {
    activateModuleBundle,
    getDeveloperMode,
    getHotSwapActiveModuleIds,
    getHotSwapModuleIds,
    getSavedModules,
    removeBundle,
    setHotSwapActiveModuleIds,
    setHotSwapModuleIds,
    setSavedModules,
    STORAGE_KEYS,
  } from "../lib/storage";
  import { initializeTheme } from "../lib/theme";
  import ModuleRow from "./ModuleRow.svelte";
  import Logo from "../lib/components/Logo.svelte";

  // Must match the row height class in ModuleRow.svelte (h-8 = 32px).
  const ROW_HEIGHT = 32;

  let modules = $state<ModuleMeta[]>([]);
  let query = $state("");
  let addError = $state("");
  let developerMode = $state(false);
  let hotSwapModuleIds = $state<Set<string>>(new Set());
  let hotSwapActiveModuleIds = $state<Set<string>>(new Set());
  let hotSwapPendingIds = $state<Set<string>>(new Set());

  let dragId = $state<string | null>(null);
  let dragStartY = $state(0);
  let dragOffset = $state(0);
  let dragStartIndex = $state(0);
  let dragTargetIndex = $state(0);

  const activeCount = $derived(
    modules.filter((module) => module.active).length,
  );

  const isFiltering = $derived(query.trim().length > 0);

  const visibleModules = $derived(
    modules.filter((module) =>
      module.name.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );

  async function addModuleFromFolder() {
    addError = "";

    if (!("showDirectoryPicker" in window)) {
      addError = "This browser does not support module selection.";
      return;
    }

    let handle: FileSystemDirectoryHandle;
    try {
      handle = await window.showDirectoryPicker();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      addError = "Failed to open module folder.";
      return;
    }

    let moduleName: string;
    try {
      const manifest = await readManifest(handle);
      moduleName = manifest.name;
    } catch (err) {
      addError =
        err instanceof Error
          ? err.message
          : `"${handle.name}" does not contain a valid manifest.json.`;
      return;
    }

    const existingHandles = await getHandles(modules.map((m) => m.id));
    for (const existing of existingHandles.values()) {
      if (await existing.isSameEntry(handle)) {
        addError = "This module is already in the list.";
        return;
      }
    }

    const id = crypto.randomUUID();
    await saveHandle(id, handle);

    modules = [...modules, { id, name: moduleName, active: false }];
    await setSavedModules($state.snapshot(modules));
  }

  async function removeModule(id: string) {
    modules = modules.filter((module) => module.id !== id);
    const nextHotSwapIds = new Set(hotSwapModuleIds);
    nextHotSwapIds.delete(id);
    hotSwapModuleIds = nextHotSwapIds;
    const nextActiveHotSwapIds = new Set(hotSwapActiveModuleIds);
    nextActiveHotSwapIds.delete(id);
    hotSwapActiveModuleIds = nextActiveHotSwapIds;
    await setSavedModules($state.snapshot(modules));
    await setHotSwapModuleIds(Array.from(nextHotSwapIds));
    await setHotSwapActiveModuleIds(Array.from(nextActiveHotSwapIds));
    await deleteHandle(id);
    await removeBundle(id);
  }

  async function toggleActive(id: string) {
    addError = "";
    const current = modules.find((m) => m.id === id);
    if (!current) return;

    const willBeActive = !current.active;
    const nextModules = modules.map((m) =>
      m.id === id ? { ...m, active: willBeActive } : m,
    );

    if (willBeActive) {
      const dir = await getHandleWithReadPermission(id);
      if (!dir) {
        addError = "Access permission to the module is denied.";
        return;
      }
      try {
        const bundle = await buildBundle(dir);
        modules = nextModules;
        await activateModuleBundle($state.snapshot(modules), id, bundle);
      } catch (err) {
        addError =
          err instanceof Error ? err.message : "Failed to load module files.";
      }
    } else {
      modules = nextModules;
      const nextHotSwapIds = new Set(hotSwapModuleIds);
      nextHotSwapIds.delete(id);
      hotSwapModuleIds = nextHotSwapIds;
      const nextActiveHotSwapIds = new Set(hotSwapActiveModuleIds);
      nextActiveHotSwapIds.delete(id);
      hotSwapActiveModuleIds = nextActiveHotSwapIds;
      await setSavedModules($state.snapshot(modules));
      await setHotSwapActiveModuleIds(Array.from(nextActiveHotSwapIds));
      await setHotSwapModuleIds(Array.from(nextHotSwapIds));
      await removeBundle(id);
    }
  }

  async function toggleHotSwap(id: string) {
    if (hotSwapPendingIds.has(id)) return;
    addError = "";
    const module = modules.find((item) => item.id === id);
    if (!developerMode || !module?.active) return;

    const next = new Set(hotSwapModuleIds);
    if (next.has(id)) {
      const pendingNext = new Set(hotSwapPendingIds);
      pendingNext.add(id);
      hotSwapPendingIds = pendingNext;
      next.delete(id);
      hotSwapModuleIds = next;
      await setHotSwapModuleIds(Array.from(next));
      const activeNext = new Set(hotSwapActiveModuleIds);
      activeNext.delete(id);
      hotSwapActiveModuleIds = activeNext;
      await setHotSwapActiveModuleIds(Array.from(activeNext));
      const pendingDone = new Set(hotSwapPendingIds);
      pendingDone.delete(id);
      hotSwapPendingIds = pendingDone;
      return;
    }

    const enablePending = new Set(hotSwapPendingIds);
    enablePending.add(id);
    hotSwapPendingIds = enablePending;

    const dir = await getHandleWithReadPermission(id);
    if (!dir) {
      const pendingDone = new Set(hotSwapPendingIds);
      pendingDone.delete(id);
      hotSwapPendingIds = pendingDone;
      addError = "Read permission is required to enable Hot Swap for this module.";
      return;
    }

    next.add(id);
    hotSwapModuleIds = next;
    await setHotSwapModuleIds(Array.from(next));
    const pendingDone = new Set(hotSwapPendingIds);
    pendingDone.delete(id);
    hotSwapPendingIds = pendingDone;
  }

  function onDragStart(e: PointerEvent, id: string) {
    // Reordering is disabled while filtering because visible indices differ from `modules`.
    if (isFiltering) return;

    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);

    dragId = id;
    dragStartY = e.clientY;
    dragOffset = 0;
    dragStartIndex = modules.findIndex((module) => module.id === id);
    dragTargetIndex = dragStartIndex;
  }

  function onDragMove(e: PointerEvent) {
    if (!dragId) return;

    dragOffset = e.clientY - dragStartY;
    const steps = Math.round(dragOffset / ROW_HEIGHT);
    dragTargetIndex = Math.min(
      Math.max(dragStartIndex + steps, 0),
      modules.length - 1,
    );
  }

  async function onDragEnd() {
    if (!dragId) return;

    if (dragTargetIndex !== dragStartIndex) {
      const next = [...modules];
      const [moved] = next.splice(dragStartIndex, 1);
      next.splice(dragTargetIndex, 0, moved);
      modules = next;
      await setSavedModules($state.snapshot(modules));
    }

    dragId = null;
    dragOffset = 0;
  }

  async function reorderModule(id: string, direction: -1 | 1) {
    const currentIndex = modules.findIndex((module) => module.id === id);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= modules.length)
      return;

    const next = [...modules];
    const [moved] = next.splice(currentIndex, 1);
    next.splice(nextIndex, 0, moved);
    modules = next;
    await setSavedModules($state.snapshot(modules));
  }

  function rowOffset(index: number): number {
    if (!dragId) return 0;
    if (index === dragStartIndex) return dragOffset;
    if (dragStartIndex < index && index <= dragTargetIndex) return -ROW_HEIGHT;
    if (dragTargetIndex <= index && index < dragStartIndex) return ROW_HEIGHT;
    return 0;
  }

  onMount(() => {
    void initializeTheme();
    void getSavedModules().then((saved) => {
      modules = saved;
    });
    void getDeveloperMode().then((enabled) => {
      developerMode = enabled;
    });
    void getHotSwapModuleIds().then((ids) => {
      hotSwapModuleIds = new Set(ids);
    });
    void getHotSwapActiveModuleIds().then((ids) => {
      hotSwapActiveModuleIds = new Set(ids);
    });

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== "local") return;
      if (changes[STORAGE_KEYS.DEVELOPER_MODE]) {
        developerMode = changes[STORAGE_KEYS.DEVELOPER_MODE].newValue === true;
      }
      if (changes[STORAGE_KEYS.HOT_SWAP_MODULE_IDS]) {
        const ids = changes[STORAGE_KEYS.HOT_SWAP_MODULE_IDS].newValue;
        hotSwapModuleIds = new Set(
          Array.isArray(ids)
            ? ids.filter((id): id is string => typeof id === "string")
            : [],
        );
      }
      if (changes[STORAGE_KEYS.HOT_SWAP_ACTIVE_MODULE_IDS]) {
        const ids = changes[STORAGE_KEYS.HOT_SWAP_ACTIVE_MODULE_IDS].newValue;
        hotSwapActiveModuleIds = new Set(
          Array.isArray(ids)
            ? ids.filter((id): id is string => typeof id === "string")
            : [],
        );
      }
      if (changes[STORAGE_KEYS.SAVED_MODULES]) {
        const saved = changes[STORAGE_KEYS.SAVED_MODULES].newValue;
        if (Array.isArray(saved)) modules = saved as ModuleMeta[];
      }
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    return () => chrome.storage.onChanged.removeListener(onStorageChanged);
  });
</script>

<main
  class="flex h-100 w-100 flex-col overflow-hidden border border-line bg-canvas text-ink"
>
  <header class="flex items-center justify-between px-4 py-3">
    <div class="flex items-center gap-2.5">
      <span
        class="flex h-7 w-7 items-center justify-center rounded-md bg-surface-raised text-ink"
        aria-hidden="true"
      >
        <Logo size={16} />
      </span>
      <h1 class="text-lg font-semibold leading-none">SiKlien</h1>
    </div>
    <button
      class="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-accent/40 bg-accent-soft text-accent transition-colors hover:border-accent hover:cursor-pointer"
      aria-label="Add module"
      onclick={addModuleFromFolder}
    >
      <svg
        class="h-3.5 w-3.5 fill-none stroke-current stroke-2"
        viewBox="0 0 24 24"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  </header>

  <section
    class="flex min-h-0 flex-1 flex-col gap-3 border-y border-line px-4 py-3"
  >
    {#if addError}
      <p
        class="rounded-md bg-danger-soft px-2.5 py-2 text-xs text-danger"
        role="alert"
      >
        {addError}
      </p>
    {/if}

    <label
      class="flex h-10 cursor-text items-center gap-2 rounded-md border border-line bg-surface px-3 transition-colors focus-within:border-active"
    >
      <img src={iconSearchPng} alt="" class="h-3.5 w-3.5 shrink-0" />
      <input
        type="text"
        placeholder="Search modules..."
        aria-label="Search modules"
        bind:value={query}
        class="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none!"
      />
    </label>

    <ul
      class="min-h-0 flex-1 overflow-y-auto rounded-md border border-line bg-surface p-1"
    >
      {#each visibleModules as module, index (module.id)}
        <ModuleRow
          {module}
          isDragging={dragId === module.id}
          dragDisabled={isFiltering}
          offsetY={rowOffset(index)}
          {onDragStart}
          {onDragMove}
          {onDragEnd}
          {reorderModule}
          onToggle={toggleActive}
          onRemove={removeModule}
          hotSwapVisible={developerMode}
          hotSwapActive={hotSwapActiveModuleIds.has(module.id)}
          hotSwapPending={hotSwapPendingIds.has(module.id)}
          onHotSwapToggle={toggleHotSwap}
        />
      {:else}
        <li class="flex min-h-10 flex-col items-center justify-center gap-1 py-3 text-center text-sm text-muted">
          {#if modules.length === 0}
            <span class="text-ink">No modules yet</span>
            <span class="text-xs">Click + to add a module folder</span>
          {:else}
            <span>No modules found</span>
          {/if}
        </li>
      {/each}
    </ul>
  </section>

  <footer class="flex items-center justify-between gap-2 px-4 py-3">
    <p class="min-w-0 truncate text-xs text-muted">
      {modules.length} modules ·
      <span class="text-active/80">{activeCount} active</span>{#if developerMode} ·
      <span class="rounded-full bg-highlight-soft px-1.5 py-0.5 text-highlight">{hotSwapActiveModuleIds.size} watching</span>{/if}
    </p>
    <div class="flex flex-row gap-2">
      <button
        class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-surface text-muted transition-colors hover:bg-surface-raised hover:text-ink"
        aria-label="About and credits"
        title="About and credits"
        onclick={() => chrome.runtime.openOptionsPage()}
      >
        <svg
          class="h-4 w-4 fill-none stroke-current stroke-2"
          viewBox="0 0 24 24"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </button>
      <button
        class="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface-raised"
        onclick={() => chrome.runtime.openOptionsPage()}
      >
        Options
      </button>
    </div>
  </footer>
</main>

<style>
  ::-webkit-scrollbar {
    width: 13px;
    height: 13px;
  }

  ::-webkit-scrollbar-track {
    background: transparent;
  }

  ::-webkit-scrollbar-thumb {
    background-color: var(--ui-line);
    border: 4px solid transparent;
    border-radius: 999px;
    background-clip: padding-box;
  }

  ::-webkit-scrollbar-thumb:hover {
    background-color: var(--ui-muted);
    border: 4px solid transparent;
    border-radius: 999px;
    background-clip: padding-box;
  }
</style>
