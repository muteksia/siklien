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
    getSavedModules,
    removeBundle,
    setSavedModules,
  } from "../lib/storage";
  import ModuleRow from "./ModuleRow.svelte";

  // Must match the row height class in ModuleRow.svelte (h-8 = 32px).
  const ROW_HEIGHT = 32;

  let modules = $state<ModuleMeta[]>([]);
  let query = $state("");
  let addError = $state("");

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
    await setSavedModules($state.snapshot(modules));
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
      await setSavedModules($state.snapshot(modules));
      await removeBundle(id);
    }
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

  function rowOffset(index: number): number {
    if (!dragId) return 0;
    if (index === dragStartIndex) return dragOffset;
    if (dragStartIndex < index && index <= dragTargetIndex) return -ROW_HEIGHT;
    if (dragTargetIndex <= index && index < dragStartIndex) return ROW_HEIGHT;
    return 0;
  }

  onMount(async () => {
    modules = await getSavedModules();
  });
</script>

<main
  class="flex h-100 w-100 flex-col overflow-hidden border border-[#4d4b56] bg-[#26262b] text-white"
>
  <header class="flex items-center justify-between px-4 py-3">
    <h1 class="text-sm font-medium leading-none">SiKlien</h1>
    <button
      class="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded border border-[#4d4b56] text-white hover:cursor-pointer hover:bg-[#33333a]"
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
    class="flex min-h-0 flex-1 flex-col gap-3 border-y border-[#4d4b56] px-4 py-3"
  >
    {#if addError}
      <p class="text-[11px] text-[#dd7c7c]">{addError}</p>
    {/if}

    <label
      class="flex h-8 cursor-text items-center gap-2 rounded-md border border-[#4d4b56] px-2"
    >
      <img src={iconSearchPng} alt="" class="h-3.5 w-3.5 shrink-0" />
      <input
        type="text"
        placeholder="Search modules..."
        bind:value={query}
        class="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-[#9a999e] focus:outline-none"
      />
    </label>

    <ul
      class="min-h-0 flex-1 overflow-y-auto rounded-md border border-[#4d4b56] p-1"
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
          onToggle={toggleActive}
          onRemove={removeModule}
        />
      {:else}
        <li class="flex h-8 items-center justify-center text-xs text-[#9a999e]">
          {modules.length === 0 ? "No modules yet" : "No modules found"}
        </li>
      {/each}
    </ul>
  </section>

  <footer class="flex items-center justify-between px-4 py-3">
    <p class="text-[11px] text-[#9a999e]">
      Total modules: {modules.length} ({activeCount} active)
    </p>
    <button
      class="cursor-pointer rounded border border-[#4d4b56] px-2 py-0.5 text-[11px] text-[#c0c0c5] hover:bg-[#33333a]"
      onclick={() => chrome.runtime.openOptionsPage()}
    >
      Hot Swap
    </button>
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
    background-color: #4d4b56;
    border: 4px solid transparent;
    border-radius: 999px;
    background-clip: padding-box;
  }

  ::-webkit-scrollbar-thumb:hover {
    background-color: #5a5764;
    border: 4px solid transparent;
    border-radius: 999px;
    background-clip: padding-box;
  }
</style>
