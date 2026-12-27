import type ModuleBundle from "./module_bundle";
import type ModuleMeta from "./module_meta";
import {
  areBundlesEqual,
  buildBundle,
  readManifest,
  resolveFileHandle,
  toArray,
} from "./module_utils";

export type WatchStatus =
  | "watching"
  | "stopped"
  | "needs-permission"
  | "missing-handle"
  | "error";

export interface WatchCallbacks {
  onStatus?: (status: WatchStatus, message?: string) => void;
  onApplied?: (timestamp: number) => void;
}

interface WatcherEntry {
  stopped: boolean;
  timerId?: number;
}

const POLL_INTERVAL_MS = 500;
const watchers = new Map<string, WatcherEntry>();

async function computeSignature(
  dir: FileSystemDirectoryHandle,
): Promise<string> {
  const manifest = await readManifest(dir);
  const names = Array.from(
    new Set([
      "manifest.json",
      ...toArray(manifest.html),
      ...toArray(manifest.css),
      ...toArray(manifest.js),
    ]),
  ).sort();

  const entries = await Promise.all(
    names.map(async (name) => {
      const file = await (await resolveFileHandle(dir, name)).getFile();
      return `${name}:${file.lastModified}:${file.size}`;
    }),
  );

  return entries.join("|");
}

async function isStillActive(id: string): Promise<boolean> {
  const { saved_modules } = (await chrome.storage.local.get(
    "saved_modules",
  )) as { saved_modules?: ModuleMeta[] };
  return (saved_modules ?? []).some(
    (module: ModuleMeta) => module.id === id && module.active,
  );
}

function isPermissionError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "NotAllowedError";
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function applyIfDifferentFromStored(
  id: string,
  dir: FileSystemDirectoryHandle,
  entry: WatcherEntry,
  callbacks?: WatchCallbacks,
): Promise<boolean> {
  const bundle = await buildBundle(dir);
  if (entry.stopped || watchers.get(id) !== entry) return false;

  if (!(await isStillActive(id))) {
    stopWatch(id);
    callbacks?.onStatus?.("stopped");
    return false;
  }

  const key = `bundle_${id}`;
  const stored = (await chrome.storage.local.get(key))[key] as
    | ModuleBundle
    | undefined;
  if (entry.stopped || watchers.get(id) !== entry) return false;

  if (!areBundlesEqual(stored, bundle)) {
    await chrome.storage.local.set({ [key]: bundle });
    callbacks?.onApplied?.(Date.now());
  }

  return true;
}

export function startWatch(
  id: string,
  dir: FileSystemDirectoryHandle,
  callbacks?: WatchCallbacks,
) {
  if (watchers.has(id)) return;

  const entry: WatcherEntry = { stopped: false };
  watchers.set(id, entry);

  let last: string | null = null;

  const scheduleNext = () => {
    if (entry.stopped || watchers.get(id) !== entry) return;
    entry.timerId = window.setTimeout(tick, POLL_INTERVAL_MS);
  };

  async function initialize() {
    try {
      if (entry.stopped || watchers.get(id) !== entry) return;

      if (!(await isStillActive(id))) {
        stopWatch(id);
        callbacks?.onStatus?.("stopped");
        return;
      }

      const sig = await computeSignature(dir);
      const ok = await applyIfDifferentFromStored(id, dir, entry, callbacks);
      if (!ok || entry.stopped || watchers.get(id) !== entry) return;

      last = sig;
      callbacks?.onStatus?.("watching");
    } catch (err) {
      if (isPermissionError(err)) {
        stopWatch(id);
        callbacks?.onStatus?.("needs-permission", "Read permission revoked.");
        return;
      }
      console.error("[watch]", id, err);
      callbacks?.onStatus?.("error", getErrorMessage(err));
    }

    scheduleNext();
  }

  async function tick() {
    if (entry.stopped || watchers.get(id) !== entry) return;

    try {
      const sig = await computeSignature(dir);
      if (entry.stopped || watchers.get(id) !== entry) return;

      if (last === null) {
        const ok = await applyIfDifferentFromStored(id, dir, entry, callbacks);
        if (!ok || entry.stopped || watchers.get(id) !== entry) return;
        last = sig;
        callbacks?.onStatus?.("watching");
      } else if (sig !== last) {
        const bundle = await buildBundle(dir);
        if (entry.stopped || watchers.get(id) !== entry) return;

        if (!(await isStillActive(id))) {
          stopWatch(id);
          callbacks?.onStatus?.("stopped");
          return;
        }

        await chrome.storage.local.set({ [`bundle_${id}`]: bundle });
        last = sig;
        callbacks?.onStatus?.("watching");
        callbacks?.onApplied?.(Date.now());
      }
    } catch (err) {
      if (isPermissionError(err)) {
        stopWatch(id);
        callbacks?.onStatus?.(
          "needs-permission",
          "Permission denied or revoked.",
        );
        return;
      }
      console.error("[watch]", id, err);
      callbacks?.onStatus?.("error", getErrorMessage(err));
    } finally {
      scheduleNext();
    }
  }

  void initialize();
}

export function stopWatch(id: string) {
  const entry = watchers.get(id);
  if (!entry) return;
  entry.stopped = true;
  if (entry.timerId !== undefined) {
    clearTimeout(entry.timerId);
  }
  watchers.delete(id);
}

export function stopAllWatches() {
  for (const id of Array.from(watchers.keys())) {
    stopWatch(id);
  }
}

export function isWatching(id: string): boolean {
  return watchers.has(id);
}
