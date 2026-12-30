import {
  loadOrderedActiveBundles,
  reconcileTab,
} from "./background/reconcile";
import { clearAppliedTabState } from "./lib/applied_store";
import { captureMhtml } from "./lib/mhtml";
import {
  getDeveloperMode,
  getHotSwapModuleIds,
  getSavedModules,
  setHotSwapActiveModuleIds,
  setHotSwapModuleIds,
  STORAGE_KEYS,
} from "./lib/storage";
import { isInjectableUrl } from "./lib/url_matcher";

const LOG = "[SiKlien]";
const tabQueues = new Map<number, Promise<void>>();
const watcherTabIds = new Set<number>();
let ensureWatcherPromise = Promise.resolve();

async function trackExistingWatcherTabs(): Promise<void> {
  const watcherUrl = chrome.runtime.getURL("watcher.html");
  const tabs = await chrome.tabs.query({ url: watcherUrl });
  for (const tab of tabs) {
    if (tab.id !== undefined) watcherTabIds.add(tab.id);
  }
}

async function resetHotSwapAtStartup(): Promise<void> {
  await Promise.all([
    setHotSwapModuleIds([]),
    setHotSwapActiveModuleIds([]),
  ]);

  const watcherUrl = chrome.runtime.getURL("watcher.html");
  const watcherTabs = await chrome.tabs.query({ url: watcherUrl });
  await Promise.all(
    watcherTabs.map((tab) =>
      tab.id === undefined ? Promise.resolve() : chrome.tabs.remove(tab.id),
    ),
  );
}

void resetHotSwapAtStartup();
void trackExistingWatcherTabs();

chrome.runtime.onStartup.addListener(() => {
  void resetHotSwapAtStartup();
});

chrome.runtime.onSuspend.addListener(() => {
  void resetHotSwapAtStartup();
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "update" || details.reason === "install") {
    void resetHotSwapAtStartup();
  }
});

chrome.tabs.onCreated.addListener((tab) => {
  const watcherUrl = chrome.runtime.getURL("watcher.html");
  if (tab.id !== undefined && (tab.url === watcherUrl || tab.pendingUrl === watcherUrl)) {
    watcherTabIds.add(tab.id);
    void queueEnsureWatcherPage();
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const watcherUrl = chrome.runtime.getURL("watcher.html");
  if (tab.url === watcherUrl && tab.pinned === false) {
    await chrome.tabs.update(tabId, { pinned: true });
  }
  if (tab.url === watcherUrl) {
    watcherTabIds.add(tabId);
    void queueEnsureWatcherPage();
  }
  else if (changeInfo.url) watcherTabIds.delete(tabId);
});

function queueEnsureWatcherPage(): Promise<void> {
  ensureWatcherPromise = ensureWatcherPromise
    .catch(() => {})
    .then(ensureWatcherPageIfNeeded);
  return ensureWatcherPromise;
}

async function ensureWatcherPageIfNeeded(): Promise<void> {
  const developerMode = await getDeveloperMode();
  const [selectedIds, modules] = await Promise.all([
    getHotSwapModuleIds(),
    getSavedModules(),
  ]);
  const selected = new Set(selectedIds);
  const hasEligibleHotSwap = modules.some(
    (module) => module.active && selected.has(module.id),
  );
  const watcherUrl = chrome.runtime.getURL("watcher.html");
  if (!developerMode || !hasEligibleHotSwap) {
    const watcherTabs = await chrome.tabs.query({ url: watcherUrl });
    await Promise.all(
      watcherTabs.map((tab) =>
        tab.id === undefined ? Promise.resolve() : chrome.tabs.remove(tab.id),
      ),
    );
    await setHotSwapActiveModuleIds([]);
    return;
  }

  const watcherTabs = await chrome.tabs.query({ url: watcherUrl });
  if (watcherTabs.length > 0) {
    const primary = watcherTabs.find((tab) => tab.id !== undefined);
    if (primary?.id !== undefined) {
      await chrome.tabs.update(primary.id, { pinned: true, active: true });
      await Promise.all(
        watcherTabs
          .filter((tab) => tab.id !== undefined && tab.id !== primary.id)
          .map((tab) => chrome.tabs.remove(tab.id as number)),
      );
    }
    return;
  }

  await chrome.tabs.create({ url: watcherUrl, pinned: true, active: true });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;

  const relevant = [
    STORAGE_KEYS.DEVELOPER_MODE,
    STORAGE_KEYS.HOT_SWAP_MODULE_IDS,
    STORAGE_KEYS.SAVED_MODULES,
  ].some((key) => changes[key]);

  if (relevant) void queueEnsureWatcherPage();
});

function safeName(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (clean || "page").slice(0, 60);
}

function timestamp(): string {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
}

function toBase64UrlData(data: string): string {
  const bytes = new TextEncoder().encode(data);
  const chunkSize = 0x8000;
  let binary = "";

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return `data:multipart/related;base64,${btoa(binary)}`;
}

function downloadSnapshot(data: string, filename: string): Promise<number> {
  return chrome.downloads.download({
    url: toBase64UrlData(data),
    filename,
    saveAs: false,
  });
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "capture_snapshot") return;
  if (!(await getDeveloperMode())) return;

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (tab?.id === undefined) {
      throw new Error("Active tab not found.");
    }

    const data = await captureMhtml(tab.id);
    const filename = `${safeName(tab.title ?? "")} - ${timestamp()}.mhtml`;
    await downloadSnapshot(data, filename);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(LOG, "Snapshot failed:", message);
  }
});

/** Serializes all state mutations and script injections per tab to avoid races. */
function withTabLock(tabId: number, task: () => Promise<void>): Promise<void> {
  const prev = tabQueues.get(tabId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  const cleanup = next.finally(() => {
    if (tabQueues.get(tabId) === cleanup) {
      tabQueues.delete(tabId);
    }
  });
  tabQueues.set(tabId, cleanup);
  return next;
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;

  const hasRelevantChange = Object.keys(changes).some(
    (key) => key === STORAGE_KEYS.SAVED_MODULES || key.startsWith("bundle_"),
  );
  if (!hasRelevantChange) return;

  const { orderedBottomToTop, bundlesById } = await loadOrderedActiveBundles();
  const tabs = await chrome.tabs.query({});

  await Promise.allSettled(
    tabs.map(async (tab) => {
      if (tab.id === undefined || !tab.url || !isInjectableUrl(tab.url)) {
        return;
      }
      const tabId = tab.id;
      const tabUrl = tab.url;

      if (tab.discarded) {
        await withTabLock(tabId, () => clearAppliedTabState(tabId));
        return;
      }

      try {
        await withTabLock(tabId, () =>
          reconcileTab(tabId, tabUrl, orderedBottomToTop, bundlesById),
        );
      } catch (err) {
        console.error(LOG, `Failed to reconcile tab ${tabId}:`, err);
      }
    }),
  );
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading") {
    await withTabLock(tabId, () => clearAppliedTabState(tabId));
    return;
  }

  if (tab.status !== "complete" || (!changeInfo.status && !changeInfo.url)) {
    return;
  }
  if (!tab.url || !isInjectableUrl(tab.url)) return;

  const tabUrl = tab.url;
  const { orderedBottomToTop, bundlesById } = await loadOrderedActiveBundles();

  try {
    await withTabLock(tabId, () =>
      reconcileTab(tabId, tabUrl, orderedBottomToTop, bundlesById),
    );
  } catch (err) {
    console.error(LOG, `Failed to reconcile tab ${tabId}:`, err);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void withTabLock(tabId, () => clearAppliedTabState(tabId));

  if (watcherTabIds.delete(tabId)) {
    const watcherUrl = chrome.runtime.getURL("watcher.html");
    void chrome.tabs.query({ url: watcherUrl }).then((remainingTabs) => {
      if (remainingTabs.length === 0) {
        void Promise.all([
          setHotSwapModuleIds([]),
          setHotSwapActiveModuleIds([]),
        ]);
      }
    });
  }
});
