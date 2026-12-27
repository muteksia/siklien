<script lang="ts">
  import { onMount } from "svelte";
  import {
    getHandle,
    getHandles,
    queryReadPermission,
    requestReadPermission,
  } from "../lib/handle_store";
  import type ModuleMeta from "../lib/module_meta";
  import { getSavedModules, STORAGE_KEYS } from "../lib/storage";
  import {
    isHotSwapping,
    startHotSwap,
    stopAllHotSwaps,
    stopHotSwap,
    type HotSwapStatus,
  } from "../lib/hot_swap";

  interface HotSwapModuleState {
    meta: ModuleMeta;
    status: HotSwapStatus;
    error?: string;
    lastAppliedAt?: number;
  }

  let isHotSwap = $state(false);
  let moduleStates = $state<HotSwapModuleState[]>([]);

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

      if (isHotSwap) {
        if (!isHotSwapping(module.id)) {
          startModuleHotSwap(module.id, dir);
        }
        nextStates.push({
          meta: module,
          status: prev?.status === "error" ? "error" : "active",
          error: prev?.status === "error" ? prev.error : undefined,
          lastAppliedAt: prev?.lastAppliedAt,
        });
      } else {
        nextStates.push({
          meta: module,
          status: "stopped",
          lastAppliedAt: prev?.lastAppliedAt,
        });
      }
    }

    moduleStates = nextStates;
  }

  async function start() {
    isHotSwap = true;
    await syncModulesFromStorage(true);
  }

  function stop() {
    stopAllHotSwaps();
    isHotSwap = false;
    moduleStates = moduleStates.map((item) =>
      item.status === "missing-handle" || item.status === "needs-permission"
        ? item
        : { ...item, status: "stopped", error: undefined },
    );
  }

  async function grantPermission(id: string) {
    const dir = (await getHandle(id)) as FileSystemDirectoryHandle | undefined;
    if (!dir) {
      updateModuleState(id, {
        status: "missing-handle",
        error: "Folder handle not found. Re-add module in popup.",
      });
      return;
    }

    const granted = await requestReadPermission(dir);
    if (!granted) return;

    if (isHotSwap) {
      startModuleHotSwap(id, dir);
      updateModuleState(id, { status: "active", error: undefined });
    } else {
      updateModuleState(id, { status: "stopped", error: undefined });
    }
  }

  function formatStatusLabel(status: HotSwapStatus): string {
    switch (status) {
      case "active":
        return "Hot Swapping";
      case "stopped":
        return "Stopped";
      case "needs-permission":
        return "Needs Permission";
      case "missing-handle":
        return "Missing Handle";
      case "error":
        return "Error";
    }
  }

  function formatTime(ts: number): string {
    return new Date(ts).toLocaleTimeString();
  }

  onMount(() => {
    void syncModulesFromStorage(false);

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== "local" || !changes[STORAGE_KEYS.SAVED_MODULES]) return;
      void syncModulesFromStorage(false);
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    window.addEventListener("pagehide", stopAllHotSwaps);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      window.removeEventListener("pagehide", stopAllHotSwaps);
      stopAllHotSwaps();
    };
  });
</script>

<main
  class="min-h-screen bg-neutral-100 p-8 text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100"
>
  <div class="mx-auto max-w-xl space-y-6">
    <h1 class="text-2xl font-semibold">SiKlien Options</h1>

    <section
      class="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-700 dark:bg-neutral-800"
    >
      <div class="space-y-1">
        <h2 class="text-lg font-medium">Hot Swap</h2>
        <p class="text-sm text-neutral-600 dark:text-neutral-400">
          Keep this options page open to hot-swap active client-side modules when local files change.
        </p>
      </div>

      <div
        class="rounded-lg border-l-4 border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      >
        <strong>Note:</strong> Keep this tab open. Closing it stops Hot Swap.
      </div>

      <button
        class="cursor-pointer rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 active:scale-95"
        onclick={isHotSwap ? stop : start}
      >
        {isHotSwap ? "Stop Hot Swap" : "Start Hot Swap"}
      </button>

      <div class="space-y-2 border-t border-neutral-200 pt-4 dark:border-neutral-700">
        <h3 class="text-sm font-medium text-neutral-700 dark:text-neutral-300">
          Active Modules ({moduleStates.length})
        </h3>

        {#if moduleStates.length === 0}
          <p class="text-sm text-neutral-500 dark:text-neutral-400">
            No active modules. Activate a client-side module from the SiKlien popup.
          </p>
        {:else}
          <ul class="space-y-2">
            {#each moduleStates as item (item.meta.id)}
              <li
                class="flex items-start justify-between gap-3 rounded-lg border border-neutral-200 p-3 text-sm dark:border-neutral-700"
              >
                <div class="min-w-0 space-y-1">
                  <div class="flex items-center gap-2">
                    <span class="truncate font-medium">{item.meta.name}</span>
                    <span
                      class="rounded px-2 py-0.5 text-xs font-medium {item.status === 'active'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : item.status === 'needs-permission'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : item.status === 'error' || item.status === 'missing-handle'
                            ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-300'}"
                    >
                      {formatStatusLabel(item.status)}
                    </span>
                  </div>

                  {#if item.error}
                    <p class="text-xs text-red-600 dark:text-red-400">
                      {item.error}
                    </p>
                  {/if}

                  {#if item.lastAppliedAt}
                    <p class="text-xs text-neutral-500 dark:text-neutral-400">
                      Last applied: {formatTime(item.lastAppliedAt)}
                    </p>
                  {/if}
                </div>

                {#if item.status === "needs-permission"}
                  <button
                    class="shrink-0 cursor-pointer rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700"
                    onclick={() => grantPermission(item.meta.id)}
                  >
                    Grant Permission
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>
  </div>
</main>
