import {
  loadOrderedActiveBundles,
  reconcileTab,
} from "./background/reconcile";
import { clearAppliedTabState } from "./lib/applied_store";
import { captureMhtml } from "./lib/mhtml";
import {
  getDeveloperMode,
  getBundle,
  getHotSwapModuleIds,
  getSavedModules,
  setBundle,
  setHotSwapActiveModuleIds,
  setHotSwapModuleIds,
  STORAGE_KEYS,
} from "./lib/storage";
import { isInjectableUrl } from "./lib/url_matcher";

const LOG = "[SiKlien]";
const tabQueues = new Map<number, Promise<void>>();
const OFFSCREEN_URL = "offscreen.html";
let ensureOffscreenPromise = Promise.resolve();

async function hasOffscreenDocument(): Promise<boolean> {
  if (typeof chrome.offscreen.hasDocument === "function") {
    return chrome.offscreen.hasDocument();
  }

  if (typeof chrome.runtime.getContexts !== "function") return false;

  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  return contexts.length > 0;
}

async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: [chrome.offscreen.Reason.WORKERS],
    justification: "Run the local Hot Swap file watchers in a persistent DOM context.",
  });
}

async function closeOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) {
    await chrome.offscreen.closeDocument();
  }
}

async function sendOffscreenMessage(message: object): Promise<void> {
  await ensureOffscreenDocument();
  await chrome.runtime.sendMessage(message);
}

async function resetHotSwapAtStartup(): Promise<void> {
  await Promise.all([
    setHotSwapModuleIds([]),
    setHotSwapActiveModuleIds([]),
  ]);

  await closeOffscreenDocument();
}

void resetHotSwapAtStartup();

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

function queueEnsureOffscreen(): Promise<void> {
  ensureOffscreenPromise = ensureOffscreenPromise
    .catch(() => {})
    .then(syncOffscreenIfNeeded);
  return ensureOffscreenPromise;
}

async function syncOffscreenIfNeeded(): Promise<void> {
  const developerMode = await getDeveloperMode();
  const [selectedIds, modules] = await Promise.all([
    getHotSwapModuleIds(),
    getSavedModules(),
  ]);
  const selected = new Set(selectedIds);
  const hasEligibleHotSwap = modules.some(
    (module) => module.active && selected.has(module.id),
  );
  if (!developerMode || !hasEligibleHotSwap) {
    await closeOffscreenDocument();
    await setHotSwapActiveModuleIds([]);
    return;
  }

  await sendOffscreenMessage({
    type: "siklien-hot-swap-sync",
    payload: {
      developerMode,
      selectedIds,
      savedModules: modules,
    },
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "siklien-hot-swap-state") {
    void (async () => {
      await setHotSwapActiveModuleIds(message.runningIds ?? []);
      if (message.disableSelections === true) {
        await setHotSwapModuleIds([]);
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message?.type === "siklien-hot-swap-get-bundle") {
    void getBundle(message.id).then((bundle) => sendResponse({ bundle }));
    return true;
  }

  if (message?.type === "siklien-hot-swap-set-bundle") {
    void setBundle(message.id, message.bundle).then(() => sendResponse({ ok: true }));
    return true;
  }

  return false;
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;

  const relevant = [
    STORAGE_KEYS.DEVELOPER_MODE,
    STORAGE_KEYS.HOT_SWAP_MODULE_IDS,
    STORAGE_KEYS.SAVED_MODULES,
  ].some((key) => changes[key]);

  if (relevant) void queueEnsureOffscreen();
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

chrome.webNavigation.onDOMContentLoaded.addListener((details) => {
  if (details.frameId === 0 || !isInjectableUrl(details.url)) return;

  void withTabLock(details.tabId, async () => {
    const tab = await chrome.tabs.get(details.tabId);
    if (!tab.url || !isInjectableUrl(tab.url)) return;

    const { orderedBottomToTop, bundlesById } = await loadOrderedActiveBundles();
    await reconcileTab(
      details.tabId,
      tab.url,
      orderedBottomToTop,
      bundlesById,
    );
  }).catch((err) => {
    console.error(LOG, `Failed to reconcile iframe tab ${details.tabId}:`, err);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void withTabLock(tabId, () => clearAppliedTabState(tabId));
});
