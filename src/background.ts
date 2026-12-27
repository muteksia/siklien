import {
  clearAppliedTabState,
  getAppliedTabState,
  removeAppliedModuleState,
  setAppliedModuleState,
  type AppliedModuleRecord,
} from "./lib/applied_store";
import type ModuleBundle from "./lib/module_bundle";
import type ModuleMeta from "./lib/module_meta";
import { areBundlesEqual, areStringArraysEqual } from "./lib/module_utils";

const LOG = "[Client Side Studio]";
const tabQueues = new Map<number, Promise<void>>();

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

function matchesUrl(url: string, patterns: string[]): boolean {
  if (!isInjectableUrl(url)) return false;
  return compileRegexes(patterns).some((re) => re.test(url));
}

async function insertCssList(tabId: number, cssList: string[]) {
  const validCss = cssList.filter((c) => c.trim().length > 0);
  for (const css of validCss) {
    await chrome.scripting.insertCSS({ target: { tabId }, css });
  }
}

async function removeCssList(tabId: number, cssList: string[]) {
  const validCss = cssList.filter((c) => c.trim().length > 0);
  for (const css of validCss) {
    try {
      await chrome.scripting.removeCSS({ target: { tabId }, css });
    } catch (err) {
      console.warn(LOG, `removeCSS warning on tab ${tabId}:`, err);
    }
  }
}

function removeInjectedHtmlInPage(moduleId: string) {
  if (!document.body) return;
  const startTag = `css-studio-start:${moduleId}`;
  const endTag = `css-studio-end:${moduleId}`;
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_COMMENT,
  );
  let startNode: Comment | null = null;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node.nodeValue === startTag) {
      startNode = node as Comment;
      break;
    }
  }
  if (!startNode) return;

  let curr: Node | null = startNode.nextSibling;
  while (
    curr &&
    !(curr.nodeType === Node.COMMENT_NODE && curr.nodeValue === endTag)
  ) {
    const next = curr.nextSibling;
    curr.parentNode?.removeChild(curr);
    curr = next;
  }
  if (curr) curr.parentNode?.removeChild(curr);
  startNode.parentNode?.removeChild(startNode);
}

async function removeHtmlBlock(tabId: number, moduleId: string) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: removeInjectedHtmlInPage,
    args: [moduleId],
  });
}

async function applyHtmlList(
  tabId: number,
  moduleId: string,
  htmlList: string[],
) {
  await removeHtmlBlock(tabId, moduleId);
  if (htmlList.length === 0) return;

  await chrome.scripting.executeScript({
    target: { tabId },
    func: (id: string, items: string[]) => {
      if (!document.body) return;
      const start = document.createComment(`css-studio-start:${id}`);
      const end = document.createComment(`css-studio-end:${id}`);
      document.body.appendChild(start);
      for (const html of items) {
        document.body.insertAdjacentHTML("beforeend", html);
      }
      document.body.appendChild(end);
    },
    args: [moduleId, htmlList],
  });
}

function buildTeardownScript(moduleId: string): string {
  const idLiteral = JSON.stringify(moduleId);
  return `(function () {
    const root = globalThis.__cssStudio;
    if (!root) return;
    const controller = root.controllers?.get(${idLiteral});
    if (controller) {
      try { controller.abort(); } catch (err) { console.error(err); }
      root.controllers.delete(${idLiteral});
    }
    const list = root.cleanups?.get(${idLiteral});
    if (list) {
      for (const fn of list) {
        try { fn(); } catch (err) { console.error(err); }
      }
      list.clear();
    }
  })();`;
}

function buildWrappedJs(moduleId: string, code: string): string {
  const idLiteral = JSON.stringify(moduleId);
  return `(async function () {
    const root = (globalThis.__cssStudio ??= {
      cleanups: new Map(),
      controllers: new Map(),
    });
    const moduleId = ${idLiteral};
    let controller = root.controllers.get(moduleId);
    if (!controller) {
      controller = new AbortController();
      root.controllers.set(moduleId, controller);
    }
    let list = root.cleanups.get(moduleId);
    if (!list) {
      list = new Set();
      root.cleanups.set(moduleId, list);
    }
    const onCleanup = (fn) => {
      if (typeof fn === "function") list.add(fn);
    };
    const signal = controller.signal;
    ${code}
  })();`;
}

async function teardownJsModule(tabId: number, moduleId: string) {
  if (!chrome.userScripts?.execute) return;
  try {
    await chrome.userScripts.execute({
      target: { tabId },
      js: [{ code: buildTeardownScript(moduleId) }],
    });
  } catch (err) {
    console.warn(LOG, `teardownJs warning on tab ${tabId}:`, err);
  }
}

async function executeJsList(tabId: number, moduleId: string, jsList: string[]) {
  if (jsList.length === 0) return;
  if (!chrome.userScripts?.execute) {
    throw new Error(
      "chrome.userScripts is unavailable. Enable Developer Mode or 'Allow User Scripts' in chrome://extensions.",
    );
  }

  await teardownJsModule(tabId, moduleId);

  for (const code of jsList) {
    await chrome.userScripts.execute({
      target: { tabId },
      js: [{ code: buildWrappedJs(moduleId, code) }],
    });
  }
}

async function applyModuleToTab(
  tabId: number,
  moduleId: string,
  bundle: ModuleBundle,
) {
  await insertCssList(tabId, bundle.css);
  await applyHtmlList(tabId, moduleId, bundle.html);

  try {
    await executeJsList(tabId, moduleId, bundle.js);
    await setAppliedModuleState(tabId, moduleId, { bundle });
  } catch (err) {
    await setAppliedModuleState(tabId, moduleId, {
      bundle: { ...bundle, js: [] },
    });
    throw err;
  }
}

async function unapplyModuleFromTab(
  tabId: number,
  moduleId: string,
  fallbackCss: string[] = [],
) {
  const state = await getAppliedTabState(tabId);
  const record = state[moduleId];
  const cssToRemove = record ? record.bundle.css : fallbackCss;

  await removeCssList(tabId, cssToRemove);
  if (!record || record.bundle.html.length > 0) {
    await removeHtmlBlock(tabId, moduleId);
  }
  if (!record || record.bundle.js.length > 0) {
    await teardownJsModule(tabId, moduleId);
  }

  await removeAppliedModuleState(tabId, moduleId);
}

async function updateModuleOnTab(
  tabId: number,
  moduleId: string,
  newBundle: ModuleBundle,
  record: AppliedModuleRecord,
) {
  const prev = record.bundle;

  if (!areStringArraysEqual(prev.css, newBundle.css)) {
    await removeCssList(tabId, prev.css);
    await insertCssList(tabId, newBundle.css);
  }

  if (!areStringArraysEqual(prev.html, newBundle.html)) {
    await applyHtmlList(tabId, moduleId, newBundle.html);
  }

  if (!areStringArraysEqual(prev.js, newBundle.js)) {
    if (newBundle.js.length === 0) {
      await teardownJsModule(tabId, moduleId);
      await setAppliedModuleState(tabId, moduleId, { bundle: newBundle });
    } else {
      try {
        await executeJsList(tabId, moduleId, newBundle.js);
        await setAppliedModuleState(tabId, moduleId, { bundle: newBundle });
      } catch (err) {
        await setAppliedModuleState(tabId, moduleId, {
          bundle: { ...newBundle, js: [] },
        });
        throw err;
      }
    }
    return;
  }

  await setAppliedModuleState(tabId, moduleId, { bundle: newBundle });
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;

  const bundleChanges: Array<
    [string, ModuleBundle | undefined, ModuleBundle | undefined]
  > = [];

  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith("bundle_")) continue;
    const moduleId = key.slice("bundle_".length);
    bundleChanges.push([
      moduleId,
      change.oldValue as ModuleBundle | undefined,
      change.newValue as ModuleBundle | undefined,
    ]);
  }

  if (bundleChanges.length === 0) return;

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url || !isInjectableUrl(tab.url)) continue;
    const tabId = tab.id;
    const tabUrl = tab.url;

    await withTabLock(tabId, async () => {
      const appliedMap = await getAppliedTabState(tabId);

      for (const [moduleId, oldBundle, newBundle] of bundleChanges) {
        const record = appliedMap[moduleId];
        try {
          if (!newBundle) {
            if (record || (oldBundle && matchesUrl(tabUrl, oldBundle.url))) {
              await unapplyModuleFromTab(
                tabId,
                moduleId,
                oldBundle?.css ?? [],
              );
            }
          } else if (matchesUrl(tabUrl, newBundle.url)) {
            if (record) {
              await updateModuleOnTab(tabId, moduleId, newBundle, record);
            } else {
              await applyModuleToTab(tabId, moduleId, newBundle);
            }
          } else if (
            record ||
            (oldBundle && matchesUrl(tabUrl, oldBundle.url))
          ) {
            await unapplyModuleFromTab(tabId, moduleId, oldBundle?.css ?? []);
          }
        } catch (err) {
          console.error(LOG, `Failed to sync module ${moduleId} on tab ${tabId}:`, err);
        }
      }
    });
  }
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

  await withTabLock(tabId, async () => {
    const { saved_modules } = (await chrome.storage.local.get(
      "saved_modules",
    )) as { saved_modules?: ModuleMeta[] };

    const activeModules = (saved_modules ?? []).filter((m) => m.active);
    const activeIds = new Set(activeModules.map((m) => m.id));
    const appliedMap = await getAppliedTabState(tabId);

    for (const appliedId of Object.keys(appliedMap)) {
      if (!activeIds.has(appliedId)) {
        try {
          await unapplyModuleFromTab(tabId, appliedId);
        } catch (err) {
          console.error(LOG, `Failed to unapply ${appliedId}:`, err);
        }
      }
    }

    for (const meta of activeModules) {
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

      const record = appliedMap[meta.id];
      try {
        if (matchesUrl(tabUrl, stored.url)) {
          if (!record) {
            await applyModuleToTab(tabId, meta.id, stored);
          } else if (!areBundlesEqual(record.bundle, stored)) {
            await updateModuleOnTab(tabId, meta.id, stored, record);
          }
        } else if (record) {
          await unapplyModuleFromTab(tabId, meta.id);
        }
      } catch (err) {
        console.error(LOG, `${meta.name} failed:`, err);
      }
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void withTabLock(tabId, () => clearAppliedTabState(tabId));
});
