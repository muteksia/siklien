import "../global.css";
import {
  getHandles,
  queryReadPermission,
  requestReadPermission,
} from "../lib/handle_store";
import {
  getDeveloperMode,
  getHotSwapActiveModuleIds,
  getHotSwapModuleIds,
  getSavedModules,
  setHotSwapActiveModuleIds,
  setHotSwapModuleIds,
  STORAGE_KEYS,
} from "../lib/storage";
import {
  isHotSwapping,
  startHotSwap,
  stopAllHotSwaps,
  stopHotSwap,
} from "../lib/hot_swap";

const app = document.getElementById("app");
if (!app) throw new Error("Watcher root not found.");

app.innerHTML = `
  <main class="flex min-h-screen items-center justify-center bg-canvas px-6 text-ink">
    <div class="max-w-lg space-y-4 text-center">
      <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-accent/40 bg-accent-soft text-accent">
        <svg class="h-6 w-6 fill-none stroke-current stroke-2" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 11a8 8 0 1 1-2.34-5.66M20 4v7h-7" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </div>
      <h1 class="text-xl font-semibold">Hot Swap Watcher</h1>
      <p id="watcher-message" class="text-sm text-muted">
        Keep this tab open while Hot Swap is active.
      </p>
      <ul id="watcher-status-list" class="mx-auto max-w-sm space-y-2 text-left"></ul>
      <p class="rounded-md border border-warn/40 bg-warn-soft px-4 py-3 text-sm text-ink">
        Closing this tab will stop and disable every active Hot Swap.
      </p>
    </div>
  </main>
`;

const runningIds = new Set<string>();
const statusByModuleId = new Map<string, { name: string; status: string }>();
let isWatcherOwner = false;
let releaseWatcherLock: (() => void) | undefined;

function updateWatcherStatus(): void {
  const message = document.getElementById("watcher-message");
  if (message) {
    message.textContent = runningIds.size > 0
      ? `${runningIds.size} Hot Swap watcher${runningIds.size === 1 ? "" : "s"} active.`
      : "Waiting for active modules and folder permissions.";
  }

  const list = document.getElementById("watcher-status-list");
  if (!list) return;

  list.innerHTML = Array.from(statusByModuleId.entries())
    .map(([id, item]) => {
      const running = runningIds.has(id);
      const label = running ? "Active" : item.status;
      const color = running
        ? "text-good"
        : item.status === "Error" || item.status === "Permission required"
          ? "text-danger"
          : "text-warn";
      return `<li class="flex items-center justify-between rounded-md border border-line bg-surface px-3 py-2 text-sm"><span class="min-w-0 truncate font-medium">${item.name.replace(/[<>&]/g, "")}</span><span class="shrink-0 ${color}">${label}</span></li>`;
    })
    .join("");

  void setHotSwapActiveModuleIds(Array.from(runningIds));
}

async function syncWatchers(): Promise<void> {
  if (!isWatcherOwner) return;

  const [developerMode, selectedIds, saved] = await Promise.all([
    getDeveloperMode(),
    getHotSwapModuleIds(),
    getSavedModules(),
  ]);

  const activeModules = saved.filter((module) =>
    module.active && selectedIds.includes(module.id),
  );

  if (!developerMode || activeModules.length === 0) {
    stopAllHotSwaps();
    runningIds.clear();
    statusByModuleId.clear();
    await setHotSwapActiveModuleIds([]);
    await setHotSwapModuleIds([]);
    updateWatcherStatus();
    window.close();
    return;
  }

  const activeIds = new Set(activeModules.map((module) => module.id));

  for (const id of Array.from(statusByModuleId.keys())) {
    if (!activeIds.has(id)) statusByModuleId.delete(id);
  }

  for (const id of Array.from(runningIds)) {
    if (!activeIds.has(id)) {
      stopHotSwap(id);
      runningIds.delete(id);
    }
  }

  for (const id of Array.from(new Set(selectedIds))) {
    if (!activeIds.has(id)) {
      stopHotSwap(id);
      runningIds.delete(id);
    }
  }

  const handles = await getHandles(activeModules.map((module) => module.id));

  for (const module of activeModules) {
    const dir = handles.get(module.id);
    statusByModuleId.set(module.id, { name: module.name, status: "Waiting" });

    if (!dir) {
      stopHotSwap(module.id);
      runningIds.delete(module.id);
      statusByModuleId.set(module.id, { name: module.name, status: "Folder unavailable" });
      continue;
    }

    let permission = await queryReadPermission(dir);
    if (permission !== "granted") {
      permission = (await requestReadPermission(dir)) ? "granted" : "denied";
    }

    if (permission !== "granted") {
      stopHotSwap(module.id);
      runningIds.delete(module.id);
      statusByModuleId.set(module.id, { name: module.name, status: "Permission required" });
      continue;
    }

    if (!isHotSwapping(module.id)) {
      startHotSwap(module.id, dir, {
        onStatus: (status, message) => {
          if (status === "active") {
            runningIds.add(module.id);
            statusByModuleId.set(module.id, { name: module.name, status: "Active" });
          } else {
            runningIds.delete(module.id);
            statusByModuleId.set(module.id, {
              name: module.name,
              status: status === "needs-permission"
                ? "Permission required"
                : status === "error"
                  ? "Error"
                  : "Waiting",
            });
          }
          updateWatcherStatus();
        },
      });
    } else {
      runningIds.add(module.id);
      statusByModuleId.set(module.id, { name: module.name, status: "Active" });
    }
  }

  updateWatcherStatus();
}

async function acquireWatcherLock(): Promise<void> {
  if (!("locks" in navigator)) {
    window.close();
    return;
  }

  await navigator.locks.request(
    "siklien-hot-swap-watcher",
    { ifAvailable: true },
    async (lock) => {
      if (!lock) {
        window.close();
        return;
      }

      isWatcherOwner = true;
      await syncWatchers();

      await new Promise<void>((resolve) => {
        releaseWatcherLock = resolve;
      });

      releaseWatcherLock = undefined;
      isWatcherOwner = false;
      stopAllHotSwaps();
    },
  );
}

void acquireWatcherLock();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (
    changes[STORAGE_KEYS.DEVELOPER_MODE] ||
    changes[STORAGE_KEYS.HOT_SWAP_MODULE_IDS] ||
    changes[STORAGE_KEYS.SAVED_MODULES]
  ) {
    void syncWatchers();
  }
});

async function disableOnClose() {
  stopAllHotSwaps();
  await Promise.all([
    setHotSwapModuleIds([]),
    setHotSwapActiveModuleIds([]),
  ]);
}

window.addEventListener("storage", () => {
  void syncWatchers();
});

window.addEventListener("pagehide", () => {
  if (isWatcherOwner) {
    void disableOnClose();
  }
  releaseWatcherLock?.();
  releaseWatcherLock = undefined;
});
