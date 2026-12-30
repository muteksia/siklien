import type ModuleManifest from "./module_manifest";
import type ModuleBundle from "./module_bundle";
import {
  areBundlesEqual,
  buildBundleFromManifest,
  getAssetPaths,
  readManifest,
  resolveFileHandle,
} from "./module_utils";
import { getBundle, getSavedModules, setBundle } from "./storage";

export type HotSwapStatus =
  | "active"
  | "stopped"
  | "needs-permission"
  | "missing-handle"
  | "error";

export interface HotSwapCallbacks {
  onStatus?: (status: HotSwapStatus, message?: string) => void;
  onApplied?: (timestamp: number) => void;
  isModuleActive?: (id: string) => Promise<boolean>;
  getStoredBundle?: (id: string) => Promise<ModuleBundle | undefined>;
  setStoredBundle?: (id: string, bundle: ModuleBundle) => Promise<void>;
}

interface HotSwapEntry {
  stopped: boolean;
  timerId?: number;
  debounceTimerId?: number;
  pendingSignature?: string;
}

const POLL_INTERVAL_MS = 500;
const DEBOUNCE_MS = 200;

export function weakHashText(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
const hotSwaps = new Map<string, HotSwapEntry>();

async function computeSignature(
  dir: FileSystemDirectoryHandle,
): Promise<{ signature: string; manifest: ModuleManifest }> {
  const manifest = await readManifest(dir);
  const names = getAssetPaths(manifest);

  const entries = await Promise.all(
    names.map(async (name) => {
      const handle = await resolveFileHandle(dir, name);
      const file = await handle.getFile();
      const text = await file.text();
      return `${name}:${file.lastModified}:${file.size}:${weakHashText(text)}`;
    }),
  );

  return { signature: entries.join("|"), manifest };
}

async function isSavedModuleActive(id: string): Promise<boolean> {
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
 * Polls an active module directory for file changes using recursive `setTimeout`
 * so slow disk reads never overlap and `stopHotSwap` prevents post-stop writes.
 */
export function startHotSwap(
  id: string,
  dir: FileSystemDirectoryHandle,
  callbacks?: HotSwapCallbacks,
) {
  if (hotSwaps.has(id)) return;

  const entry: HotSwapEntry = { stopped: false };
  hotSwaps.set(id, entry);

  let lastSignature: string | null = null;

  const scheduleNext = () => {
    if (entry.stopped || hotSwaps.get(id) !== entry) return;
    entry.timerId = window.setTimeout(pollOnce, POLL_INTERVAL_MS);
  };

  async function pollOnce() {
    if (entry.stopped || hotSwaps.get(id) !== entry) return;

    try {
      const active = callbacks?.isModuleActive
        ? await callbacks.isModuleActive(id)
        : await isSavedModuleActive(id);
      if (!active) {
        stopHotSwap(id);
        callbacks?.onStatus?.("stopped");
        return;
      }

      const { signature, manifest } = await computeSignature(dir);
      if (entry.stopped || hotSwaps.get(id) !== entry) return;

      if (lastSignature === null) {
        const bundle = await buildBundleFromManifest(dir, manifest);
        if (entry.stopped || hotSwaps.get(id) !== entry) return;

        const stored = callbacks?.getStoredBundle
          ? await callbacks.getStoredBundle(id)
          : await getBundle(id);
        if (entry.stopped || hotSwaps.get(id) !== entry) return;

        if (!areBundlesEqual(stored, bundle)) {
          if (callbacks?.setStoredBundle) {
            await callbacks.setStoredBundle(id, bundle);
          } else {
            await setBundle(id, bundle);
          }
          callbacks?.onApplied?.(Date.now());
        }

        lastSignature = signature;
        callbacks?.onStatus?.("active");
      } else if (signature !== lastSignature) {
        if (entry.pendingSignature === signature) return;

        if (entry.debounceTimerId !== undefined) {
          clearTimeout(entry.debounceTimerId);
        }
        entry.pendingSignature = signature;
        entry.debounceTimerId = window.setTimeout(async () => {
          entry.debounceTimerId = undefined;
          if (entry.stopped || hotSwaps.get(id) !== entry) return;

          try {
            const latest = await computeSignature(dir);
            if (entry.stopped || hotSwaps.get(id) !== entry) return;

            const bundle = await buildBundleFromManifest(dir, latest.manifest);
            if (entry.stopped || hotSwaps.get(id) !== entry) return;

            if (callbacks?.setStoredBundle) {
              await callbacks.setStoredBundle(id, bundle);
            } else {
              await setBundle(id, bundle);
            }
            lastSignature = latest.signature;
            entry.pendingSignature = undefined;
            callbacks?.onStatus?.("active");
            callbacks?.onApplied?.(Date.now());
          } catch (err) {
            entry.pendingSignature = undefined;
            if (isPermissionError(err)) {
              stopHotSwap(id);
              callbacks?.onStatus?.("needs-permission", "Permission denied or revoked.");
              return;
            }
            console.error("[hot-swap]", err);
            callbacks?.onStatus?.("error", getErrorMessage(err));
          }
        }, DEBOUNCE_MS);
      } else if (entry.pendingSignature !== undefined) {
        if (entry.debounceTimerId !== undefined) clearTimeout(entry.debounceTimerId);
        entry.debounceTimerId = undefined;
        entry.pendingSignature = undefined;
      }
    } catch (err) {
      if (isPermissionError(err)) {
        stopHotSwap(id);
        callbacks?.onStatus?.(
          "needs-permission",
          "Permission denied or revoked.",
        );
        return;
      }
      console.error("[hot-swap]", id, err);
      callbacks?.onStatus?.("error", getErrorMessage(err));
    } finally {
      scheduleNext();
    }
  }

  void pollOnce();
}

export function stopHotSwap(id: string) {
  const entry = hotSwaps.get(id);
  if (!entry) return;
  entry.stopped = true;
  if (entry.timerId !== undefined) {
    clearTimeout(entry.timerId);
  }
  if (entry.debounceTimerId !== undefined) {
    clearTimeout(entry.debounceTimerId);
  }
  entry.pendingSignature = undefined;
  hotSwaps.delete(id);
}

export function stopAllHotSwaps() {
  for (const id of Array.from(hotSwaps.keys())) {
    stopHotSwap(id);
  }
}

export function isHotSwapping(id: string): boolean {
  return hotSwaps.has(id);
}
