import {
  getHandles,
  queryReadPermission,
} from "./lib/handle_store";
import {
  isHotSwapping,
  startHotSwap,
  stopAllHotSwaps,
  stopHotSwap,
} from "./lib/hot_swap";

const runningIds = new Set<string>();

async function syncWatchers(payload: {
  developerMode: boolean;
  selectedIds: string[];
  savedModules: Array<{ id: string; name: string; active: boolean }>;
}): Promise<void> {
  const { developerMode, selectedIds, savedModules } = payload;

  const activeModules = savedModules.filter(
    (module) => module.active && selectedIds.includes(module.id),
  );

  if (!developerMode) {
    stopAllHotSwaps();
    runningIds.clear();
    void chrome.runtime.sendMessage({
      type: "siklien-hot-swap-state",
      runningIds: [],
      disableSelections: true,
    });
    return;
  }

  for (const id of Array.from(runningIds)) {
    if (!activeModules.some((module) => module.id === id)) {
      stopHotSwap(id);
      runningIds.delete(id);
    }
  }

  const handles = await getHandles(activeModules.map((module) => module.id));

  for (const module of activeModules) {
    const dir = handles.get(module.id);
    if (!dir) {
      stopHotSwap(module.id);
      runningIds.delete(module.id);
      continue;
    }

    if ((await queryReadPermission(dir)) !== "granted") {
      stopHotSwap(module.id);
      runningIds.delete(module.id);
      continue;
    }

    if (!isHotSwapping(module.id)) {
      startHotSwap(module.id, dir, {
        isModuleActive: async (id) =>
          activeModules.some((item) => item.id === id),
        getStoredBundle: async (id) => {
          const response = await chrome.runtime.sendMessage({
            type: "siklien-hot-swap-get-bundle",
            id,
          });
          return response?.bundle;
        },
        setStoredBundle: async (id, bundle) => {
          await chrome.runtime.sendMessage({
            type: "siklien-hot-swap-set-bundle",
            id,
            bundle,
          });
        },
        onStatus: (status) => {
          if (status === "active") runningIds.add(module.id);
          else runningIds.delete(module.id);
          void chrome.runtime.sendMessage({
            type: "siklien-hot-swap-state",
            runningIds: Array.from(runningIds),
          });
        },
      });
    }
  }

  void chrome.runtime.sendMessage({
    type: "siklien-hot-swap-state",
    runningIds: Array.from(runningIds),
  });
}

async function stopWatchers(): Promise<void> {
  stopAllHotSwaps();
  runningIds.clear();
  void chrome.runtime.sendMessage({
    type: "siklien-hot-swap-state",
    runningIds: [],
    disableSelections: true,
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "siklien-hot-swap-sync") {
    void syncWatchers(message.payload)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    return true;
  }

  if (message?.type === "siklien-hot-swap-stop") {
    void stopWatchers()
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    return true;
  }

  return false;
});

