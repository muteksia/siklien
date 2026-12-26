import type ModuleBundle from "./lib/module_bundle";
import type ModuleMeta from "./lib/module_meta";

const LOG = "[Client Side Studio]";

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;

  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith("bundle_")) continue;

    const bundle = (change.newValue ?? change.oldValue) as ModuleBundle | undefined;
    if (!bundle) continue;

    await reloadTabsMatching(bundle.url);
  }
});

async function reloadTabsMatching(patterns: string[]) {
  const regexes = patterns.map((p) => new RegExp(p));
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url) continue;
    if (regexes.some((re) => re.test(tab.url!))) {
      await chrome.tabs.reload(tab.id);
    }
  }
}

async function applyBundle(tabId: number, url: string, bundle: ModuleBundle) {
  if (!bundle.url.some((p) => new RegExp(p).test(url))) return;

  for (const css of bundle.css) {
    await chrome.scripting.insertCSS({ target: { tabId }, css });
  }

  for (const html of bundle.html) {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (html: string) => {
        document.body.insertAdjacentHTML("beforeend", html);
      },
      args: [html],
    });
  }

  for (const code of bundle.js) {
    await chrome.userScripts.execute({
      target: { tabId },
      js: [{ code }],
    });
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !tab.url) return;

  const { saved_modules } = (await chrome.storage.local.get(
    "saved_modules",
  )) as {
    saved_modules?: ModuleMeta[];
  };

  for (const meta of (saved_modules ?? []).filter((m) => m.active)) {
    const key = `bundle_${meta.id}`;
    const stored = (await chrome.storage.local.get(key))[key] as
      | ModuleBundle
      | undefined;
    if (!stored) {
      console.warn(
        LOG,
        meta.name,
        "bundle not found, please reactivate the modul.",
      );
      continue;
    }
    try {
      await applyBundle(tabId, tab.url, stored);
    } catch (err) {
      console.error(LOG, `${meta.name} failed:`, err);
    }
  }
});
