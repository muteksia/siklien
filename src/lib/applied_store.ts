import type ModuleBundle from "./module_bundle";

export interface AppliedModuleRecord {
  bundle: ModuleBundle;
}

export interface AppliedTabState {
  /** Module IDs in exact applied order (bottom-to-top: last element is highest priority). */
  order: string[];
  modules: Record<string, AppliedModuleRecord>;
}

const key = (tabId: number) => `applied_tab_${tabId}`;

export function emptyAppliedTabState(): AppliedTabState {
  return { order: [], modules: {} };
}

export async function getAppliedTabState(
  tabId: number,
): Promise<AppliedTabState> {
  const result = await chrome.storage.session.get(key(tabId));
  const raw = result[key(tabId)] as Partial<AppliedTabState> | undefined;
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
  if (state.order.length === 0) {
    await chrome.storage.session.remove(key(tabId));
    return;
  }
  await chrome.storage.session.set({ [key(tabId)]: state });
}

export async function clearAppliedTabState(tabId: number): Promise<void> {
  await chrome.storage.session.remove(key(tabId));
}
