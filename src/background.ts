import {
  loadOrderedActiveBundles,
  reconcileTab,
} from "./background/reconcile";
import { clearAppliedTabState } from "./lib/applied_store";
import { captureMhtml } from "./lib/mhtml";
import { getDeveloperMode, STORAGE_KEYS } from "./lib/storage";
import { isInjectableUrl } from "./lib/url_matcher";

const LOG = "[SiKlien]";
const tabQueues = new Map<number, Promise<void>>();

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
});
