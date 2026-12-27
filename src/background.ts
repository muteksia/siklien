import {
  clearAppliedTabState,
  getAppliedTabState,
  saveAppliedTabState,
  type AppliedModuleRecord,
  type AppliedTabState,
} from "./lib/applied_store";
import type ModuleBundle from "./lib/module_bundle";
import type ModuleMeta from "./lib/module_meta";
import { areStringArraysEqual } from "./lib/module_utils";

const LOG = "[Client Side Studio]";
const tabQueues = new Map<number, Promise<void>>();

interface DesiredModule {
  id: string;
  meta: ModuleMeta;
  bundle: ModuleBundle;
}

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

function hasNonEmptyCss(cssList: string[]): boolean {
  return cssList.some((c) => c.trim().length > 0);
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

function findDivergenceIndex(
  prevIds: string[],
  desired: DesiredModule[],
  isSameContent: (prevBundle: ModuleBundle, nextBundle: ModuleBundle) => boolean,
  prevModules: Record<string, AppliedModuleRecord>,
): number {
  let i = 0;
  while (i < desired.length && i < prevIds.length) {
    const target = desired[i];
    if (prevIds[i] !== target.id) break;
    const prevRecord = prevModules[target.id];
    if (!prevRecord || !isSameContent(prevRecord.bundle, target.bundle)) break;
    i++;
  }
  return i;
}

async function reconcileTab(
  tabId: number,
  tabUrl: string,
  orderedBottomToTop: ModuleMeta[],
  bundlesById: Map<string, ModuleBundle>,
) {
  const desiredList: DesiredModule[] = [];
  for (const meta of orderedBottomToTop) {
    const bundle = bundlesById.get(meta.id);
    if (!bundle) continue;
    if (matchesUrl(tabUrl, bundle.url)) {
      desiredList.push({ id: meta.id, meta, bundle });
    }
  }

  const desiredIdSet = new Set(desiredList.map((d) => d.id));
  const prevState = await getAppliedTabState(tabId);

  for (const oldId of prevState.order) {
    if (desiredIdSet.has(oldId)) continue;
    const oldRecord = prevState.modules[oldId];
    if (!oldRecord) continue;

    await removeCssList(tabId, oldRecord.bundle.css);
    if (oldRecord.bundle.html.length > 0) {
      await removeHtmlBlock(tabId, oldId);
    }
    if (oldRecord.bundle.js.length > 0) {
      await teardownJsModule(tabId, oldId);
    }
  }

  const remainingOrder = prevState.order.filter((id) => desiredIdSet.has(id));

  // Reconcile CSS layer (bottom-to-top)
  const prevCssIds = remainingOrder.filter((id) =>
    hasNonEmptyCss(prevState.modules[id]?.bundle.css ?? []),
  );
  const desiredCss = desiredList.filter((d) => hasNonEmptyCss(d.bundle.css));
  const desiredCssIdSet = new Set(desiredCss.map((d) => d.id));

  for (const id of prevCssIds) {
    if (!desiredCssIdSet.has(id)) {
      await removeCssList(tabId, prevState.modules[id].bundle.css);
    }
  }
  const activePrevCssIds = prevCssIds.filter((id) => desiredCssIdSet.has(id));
  const cssDivIdx = findDivergenceIndex(
    activePrevCssIds,
    desiredCss,
    (a, b) => areStringArraysEqual(a.css, b.css),
    prevState.modules,
  );

  for (const item of desiredCss.slice(cssDivIdx)) {
    const prevCss = prevState.modules[item.id]?.bundle.css;
    if (prevCss && prevCss.length > 0) {
      await removeCssList(tabId, prevCss);
    }
  }
  for (const item of desiredCss.slice(cssDivIdx)) {
    await insertCssList(tabId, item.bundle.css);
  }

  // Reconcile HTML layer (bottom-to-top)
  const prevHtmlIds = remainingOrder.filter(
    (id) => (prevState.modules[id]?.bundle.html.length ?? 0) > 0,
  );
  const desiredHtml = desiredList.filter((d) => d.bundle.html.length > 0);
  const desiredHtmlIdSet = new Set(desiredHtml.map((d) => d.id));

  for (const id of prevHtmlIds) {
    if (!desiredHtmlIdSet.has(id)) {
      await removeHtmlBlock(tabId, id);
    }
  }
  const activePrevHtmlIds = prevHtmlIds.filter((id) =>
    desiredHtmlIdSet.has(id),
  );
  const htmlDivIdx = findDivergenceIndex(
    activePrevHtmlIds,
    desiredHtml,
    (a, b) => areStringArraysEqual(a.html, b.html),
    prevState.modules,
  );

  for (const item of desiredHtml.slice(htmlDivIdx)) {
    if ((prevState.modules[item.id]?.bundle.html.length ?? 0) > 0) {
      await removeHtmlBlock(tabId, item.id);
    }
  }
  for (const item of desiredHtml.slice(htmlDivIdx)) {
    await applyHtmlList(tabId, item.id, item.bundle.html);
  }

  // Reconcile JS layer (bottom-to-top)
  const prevJsIds = remainingOrder.filter(
    (id) => (prevState.modules[id]?.bundle.js.length ?? 0) > 0,
  );
  const desiredJs = desiredList.filter((d) => d.bundle.js.length > 0);
  const desiredJsIdSet = new Set(desiredJs.map((d) => d.id));

  for (const id of prevJsIds) {
    if (!desiredJsIdSet.has(id)) {
      await teardownJsModule(tabId, id);
    }
  }
  const activePrevJsIds = prevJsIds.filter((id) => desiredJsIdSet.has(id));
  const jsDivIdx = findDivergenceIndex(
    activePrevJsIds,
    desiredJs,
    (a, b) => areStringArraysEqual(a.js, b.js),
    prevState.modules,
  );

  const appliedJsById = new Map<string, string[]>();
  for (const item of desiredJs.slice(0, jsDivIdx)) {
    appliedJsById.set(item.id, item.bundle.js);
  }
  for (const item of desiredJs.slice(jsDivIdx)) {
    try {
      await executeJsList(tabId, item.id, item.bundle.js);
      appliedJsById.set(item.id, item.bundle.js);
    } catch (err) {
      console.error(LOG, `${item.meta.name} failed:`, err);
      appliedJsById.set(item.id, []);
    }
  }

  const nextState: AppliedTabState = {
    order: desiredList.map((d) => d.id),
    modules: Object.fromEntries(
      desiredList.map((d) => [
        d.id,
        {
          bundle: {
            ...d.bundle,
            js: appliedJsById.get(d.id) ?? [],
          },
        },
      ]),
    ),
  };
  await saveAppliedTabState(tabId, nextState);
}

async function loadOrderedActiveBundles(): Promise<{
  orderedBottomToTop: ModuleMeta[];
  bundlesById: Map<string, ModuleBundle>;
}> {
  const { saved_modules } = (await chrome.storage.local.get(
    "saved_modules",
  )) as { saved_modules?: ModuleMeta[] };

  const activeTopToBottom = (saved_modules ?? []).filter((m) => m.active);
  const orderedBottomToTop = [...activeTopToBottom].reverse();

  const keys = orderedBottomToTop.map((m) => `bundle_${m.id}`);
  const stored = keys.length > 0 ? await chrome.storage.local.get(keys) : {};

  const bundlesById = new Map<string, ModuleBundle>();
  for (const meta of orderedBottomToTop) {
    const bundle = stored[`bundle_${meta.id}`] as ModuleBundle | undefined;
    if (!bundle) {
      console.warn(
        LOG,
        meta.name,
        "bundle not found, please reactivate the module.",
      );
      continue;
    }
    bundlesById.set(meta.id, bundle);
  }

  return { orderedBottomToTop, bundlesById };
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;

  const hasRelevantChange = Object.keys(changes).some(
    (key) => key === "saved_modules" || key.startsWith("bundle_"),
  );
  if (!hasRelevantChange) return;

  const { orderedBottomToTop, bundlesById } = await loadOrderedActiveBundles();
  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url || !isInjectableUrl(tab.url)) continue;
    const tabId = tab.id;
    const tabUrl = tab.url;

    try {
      await withTabLock(tabId, () =>
        reconcileTab(tabId, tabUrl, orderedBottomToTop, bundlesById),
      );
    } catch (err) {
      console.error(LOG, `Failed to reconcile tab ${tabId}:`, err);
    }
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
