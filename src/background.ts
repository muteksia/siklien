import {
  loadOrderedActiveBundles,
  reconcileTab,
} from "./background/reconcile";
import { clearAppliedTabState } from "./lib/applied_store";
import { STORAGE_KEYS } from "./lib/storage";
import { isInjectableUrl } from "./lib/url_matcher";

const LOG = "[Client Side Studio]";
const tabQueues = new Map<number, Promise<void>>();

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
