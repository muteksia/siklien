import type ModuleBundle from "./module_bundle";
import { STORAGE_KEYS } from "./storage";

export interface AppliedModuleRecord {
  bundle: ModuleBundle;
}

export interface AppliedTabState {
  /** Module IDs in exact applied order (bottom-to-top: last element is highest priority). */
  order: string[];
  modules: Record<string, AppliedModuleRecord>;
}

export function emptyAppliedTabState(): AppliedTabState {
  return { order: [], modules: {} };
}

export async function getAppliedTabState(
  tabId: number,
): Promise<AppliedTabState> {
  const key = STORAGE_KEYS.appliedTab(tabId);
  const result = await chrome.storage.session.get(key);
  const raw = result[key] as Partial<AppliedTabState> | undefined;

  if (
    !raw ||
    !Array.isArray(raw.order) ||
    !raw.modules ||
    typeof raw.modules !== "object"
  ) {
    return emptyAppliedTabState();
  }

  return {
    order: raw.order,
    modules: raw.modules,
  };
}

export async function saveAppliedTabState(
  tabId: number,
  state: AppliedTabState,
): Promise<void> {
  const key = STORAGE_KEYS.appliedTab(tabId);
  if (state.order.length === 0) {
    await chrome.storage.session.remove(key);
    return;
  }
  await chrome.storage.session.set({ [key]: state });
}

export async function clearAppliedTabState(tabId: number): Promise<void> {
  await chrome.storage.session.remove(STORAGE_KEYS.appliedTab(tabId));
}
