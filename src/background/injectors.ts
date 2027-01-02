import type { ModuleFile } from "../lib/module_bundle";

const LOG = "[SiKlien]";

/**
 * Inserts non-empty stylesheets via `chrome.scripting.insertCSS` so they bypass
 * page Content Security Policy (`style-src`).
 */
export async function insertCssList(tabId: number, cssList: string[], frameIds?: number[]) {
  const validCss = cssList.filter((c) => c.trim().length > 0);
  for (const css of validCss) {
    await chrome.scripting.insertCSS({
      target: frameIds?.length ? { tabId, frameIds } : { tabId },
      css,
    });
  }
}

export async function removeCssList(tabId: number, cssList: string[], frameIds?: number[]) {
  const validCss = cssList.filter((c) => c.trim().length > 0);
  for (const css of validCss) {
    try {
      await chrome.scripting.removeCSS({
        target: frameIds?.length ? { tabId, frameIds } : { tabId },
        css,
      });
    } catch (err) {
      console.warn(LOG, `removeCSS warning on tab ${tabId}:`, err);
    }
  }
}

/**
 * Removes injected HTML blocks for one or more modules in a single IPC call.
 * Uses comment boundary markers (`siklien-start:<id>` / `siklien-end:<id>`)
 * so no wrapper `<div>` is needed and page CSS selectors remain unaffected.
 */
export async function removeHtmlBlocks(tabId: number, moduleIds: string[], frameIds?: number[]) {
  if (moduleIds.length === 0) return;

  await chrome.scripting.executeScript({
    target: frameIds?.length ? { tabId, frameIds } : { tabId },
    func: (ids: string[]) => {
      if (!document.body) return;
      const startTags = new Map(
        ids.map((id) => [`siklien-start:${id}`, `siklien-end:${id}`]),
      );
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_COMMENT,
      );

      const startNodes: Array<{ node: Comment; endTag: string }> = [];
      let current: Node | null;
      while ((current = walker.nextNode())) {
        const value = current.nodeValue ?? "";
        const endTag = startTags.get(value);
        if (endTag) {
          startNodes.push({ node: current as Comment, endTag });
        }
      }

      for (const { node: startNode, endTag } of startNodes) {
        let cursor: Node | null = startNode.nextSibling;
        while (
          cursor &&
          !(
            cursor.nodeType === Node.COMMENT_NODE &&
            cursor.nodeValue === endTag
          )
        ) {
          const next = cursor.nextSibling;
          cursor.parentNode?.removeChild(cursor);
          cursor = next;
        }
        cursor?.parentNode?.removeChild(cursor);
        startNode.parentNode?.removeChild(startNode);
      }
    },
    args: [moduleIds],
  });
}

/**
 * Atomically replaces any existing HTML block for `moduleId` and inserts the
 * new HTML items in a single `executeScript` call.
 */
export async function applyHtmlList(
  tabId: number,
  moduleId: string,
  htmlList: string[],
  frameIds?: number[],
) {
  if (htmlList.length === 0) return;

  await chrome.scripting.executeScript({
    target: frameIds?.length ? { tabId, frameIds } : { tabId },
    func: (id: string, items: string[]) => {
      if (!document.body) return;

      const startTag = `siklien-start:${id}`;
      const endTag = `siklien-end:${id}`;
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
      if (startNode) {
        let curr: Node | null = startNode.nextSibling;
        while (
          curr &&
          !(curr.nodeType === Node.COMMENT_NODE && curr.nodeValue === endTag)
        ) {
          const next = curr.nextSibling;
          curr.parentNode?.removeChild(curr);
          curr = next;
        }
        curr?.parentNode?.removeChild(curr);
        startNode.parentNode?.removeChild(startNode);
      }

      const start = document.createComment(startTag);
      const end = document.createComment(endTag);
      document.body.appendChild(start);
      for (const html of items) {
        document.body.insertAdjacentHTML("beforeend", html);
      }
      document.body.appendChild(end);
    },
    args: [moduleId, htmlList],
  });
}

function buildTeardownScript(moduleIds: string[]): string {
  const idsLiteral = JSON.stringify(moduleIds);
  return `(function () {
    const root = globalThis.__siklien;
    if (!root) return;
    for (const id of ${idsLiteral}) {
      const controller = root.controllers?.get(id);
      if (controller) {
        try { controller.abort(); } catch (err) { console.error(err); }
        root.controllers.delete(id);
      }
      const list = root.cleanups?.get(id);
      if (list) {
        for (const fn of list) {
          try { fn(); } catch (err) { console.error(err); }
        }
        list.clear();
      }
    }
  })();`;
}

function buildWrappedJs(
  moduleId: string,
  code: string,
  files: ModuleFile[],
): string {
  const idLiteral = JSON.stringify(moduleId);
  const filesLiteral = JSON.stringify(files);
  return `(async function () {
    const root = (globalThis.__siklien ??= {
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
    const moduleFiles = ${filesLiteral};
    const moduleReadFile = (path) => {
      if (typeof path !== "string") {
        throw new TypeError("moduleReadFile() expects a file path string.");
      }
      const file = moduleFiles.find((item) => item.path === path);
      if (!file) throw new Error("Module file not found: " + path);
      return file.content;
    };
    ${code}
  })();`;
}

export async function teardownJsModules(tabId: number, moduleIds: string[], frameIds?: number[]) {
  if (moduleIds.length === 0 || !chrome.userScripts?.execute) return;
  try {
    await chrome.userScripts.execute({
      target: frameIds?.length ? { tabId, frameIds } : { tabId },
      js: [{ code: buildTeardownScript(moduleIds) }],
    });
  } catch (err) {
    console.warn(LOG, `teardownJs warning on tab ${tabId}:`, err);
  }
}

export async function executeJsList(
  tabId: number,
  moduleId: string,
  jsList: string[],
  files: ModuleFile[],
  frameIds?: number[],
) {
  if (jsList.length === 0) return;
  if (!chrome.userScripts?.execute) {
    throw new Error(
      "chrome.userScripts is unavailable. Enable Developer Mode or 'Allow User Scripts' in chrome://extensions.",
    );
  }

  await teardownJsModules(tabId, [moduleId], frameIds);

  for (const code of jsList) {
    await chrome.userScripts.execute({
      target: frameIds?.length ? { tabId, frameIds } : { tabId },
      js: [{ code: buildWrappedJs(moduleId, code, files) }],
    });
  }
}
