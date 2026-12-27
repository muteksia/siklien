import type ModuleManifest from "./module_manifest";
import {
  areBundlesEqual,
  buildBundleFromManifest,
  getAssetPaths,
  readManifest,
  resolveFileHandle,
} from "./module_utils";
import { getBundle, getSavedModules, setBundle } from "./storage";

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
): Promise<{ signature: string; manifest: ModuleManifest }> {
  const manifest = await readManifest(dir);
  const names = getAssetPaths(manifest);

  const entries = await Promise.all(
    names.map(async (name) => {
      const file = await (await resolveFileHandle(dir, name)).getFile();
      return `${name}:${file.lastModified}:${file.size}`;
    }),
  );

  return { signature: entries.join("|"), manifest };
}

async function isModuleActive(id: string): Promise<boolean> {
  const saved = await getSavedModules();
  return saved.some((module) => module.id === id && module.active);
}

function isPermissionError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "NotAllowedError";
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Watches an active module directory for file changes using recursive `setTimeout`
 * so slow disk reads never overlap and `stopWatch` prevents post-stop writes.
 */
export function startWatch(
  id: string,
  dir: FileSystemDirectoryHandle,
  callbacks?: WatchCallbacks,
) {
  if (watchers.has(id)) return;

  const entry: WatcherEntry = { stopped: false };
  watchers.set(id, entry);

  let lastSignature: string | null = null;

  const scheduleNext = () => {
    if (entry.stopped || watchers.get(id) !== entry) return;
    entry.timerId = window.setTimeout(pollOnce, POLL_INTERVAL_MS);
  };

  async function pollOnce() {
    if (entry.stopped || watchers.get(id) !== entry) return;

    try {
      if (!(await isModuleActive(id))) {
        stopWatch(id);
        callbacks?.onStatus?.("stopped");
        return;
      }

      const { signature, manifest } = await computeSignature(dir);
      if (entry.stopped || watchers.get(id) !== entry) return;

      if (lastSignature === null) {
        const bundle = await buildBundleFromManifest(dir, manifest);
        if (entry.stopped || watchers.get(id) !== entry) return;

        const stored = await getBundle(id);
        if (entry.stopped || watchers.get(id) !== entry) return;

        if (!areBundlesEqual(stored, bundle)) {
          await setBundle(id, bundle);
          callbacks?.onApplied?.(Date.now());
        }

        lastSignature = signature;
        callbacks?.onStatus?.("watching");
      } else if (signature !== lastSignature) {
        const bundle = await buildBundleFromManifest(dir, manifest);
        if (entry.stopped || watchers.get(id) !== entry) return;

        await setBundle(id, bundle);
        lastSignature = signature;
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

  void pollOnce();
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
