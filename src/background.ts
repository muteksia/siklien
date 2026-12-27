import type ModuleBundle from "./lib/module_bundle";
import type ModuleMeta from "./lib/module_meta";

const LOG = "[Client Side Studio]";

function isInjectableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:" &&
      parsed.protocol !== "file:"
    ) {
      return false;
    }

    if (
      parsed.hostname === "chromewebstore.google.com" ||
      (parsed.hostname === "chrome.google.com" &&
        parsed.pathname.startsWith("/webstore"))
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function compileRegexes(patterns: string[]): RegExp[] {
  const regexes: RegExp[] = [];
  for (const pattern of patterns) {
    try {
      regexes.push(new RegExp(pattern));
    } catch (err) {
      console.warn(LOG, "Invalid URL regex:", pattern, err);
    }
  }
  return regexes;
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;

  const patterns = new Set<string>();
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith("bundle_")) continue;

    const oldBundle = change.oldValue as ModuleBundle | undefined;
    const newBundle = change.newValue as ModuleBundle | undefined;

    for (const pattern of oldBundle?.url ?? []) patterns.add(pattern);
    for (const pattern of newBundle?.url ?? []) patterns.add(pattern);
  }

  if (patterns.size === 0) return;

  const tabIds = await collectMatchingTabIds(Array.from(patterns));
  for (const tabId of tabIds) {
    try {
      await chrome.tabs.reload(tabId);
    } catch (err) {
      console.warn(LOG, `Failed to reload tab ${tabId}:`, err);
    }
  }
});

async function collectMatchingTabIds(patterns: string[]): Promise<Set<number>> {
  const regexes = compileRegexes(patterns);
  const matched = new Set<number>();
  if (regexes.length === 0) return matched;

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url || !isInjectableUrl(tab.url)) continue;
    if (regexes.some((re) => re.test(tab.url!))) {
      matched.add(tab.id);
    }
  }

  return matched;
}

async function applyBundle(tabId: number, url: string, bundle: ModuleBundle) {
  if (!isInjectableUrl(url)) return;

  const regexes = compileRegexes(bundle.url);
  if (!regexes.some((re) => re.test(url))) return;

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

  if (bundle.js.length > 0) {
    if (!chrome.userScripts?.execute) {
      throw new Error(
        "chrome.userScripts is unavailable. Enable Developer Mode or 'Allow User Scripts' in chrome://extensions.",
      );
    }
    for (const code of bundle.js) {
      await chrome.userScripts.execute({
        target: { tabId },
        js: [{ code }],
      });
    }
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !tab.url || !isInjectableUrl(tab.url)) {
    return;
  }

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
        "bundle not found, please reactivate the module.",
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
