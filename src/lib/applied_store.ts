import type ModuleBundle from "./module_bundle";

export interface AppliedModuleRecord {
  bundle: ModuleBundle;
}

export type AppliedTabMap = Record<string, AppliedModuleRecord>;

const key = (tabId: number) => `applied_tab_${tabId}`;

export async function getAppliedTabState(
  tabId: number,
): Promise<AppliedTabMap> {
  const result = await chrome.storage.session.get(key(tabId));
  return (result[key(tabId)] as AppliedTabMap | undefined) ?? {};
}

export async function setAppliedModuleState(
  tabId: number,
  moduleId: string,
  record: AppliedModuleRecord,
): Promise<void> {
  const current = await getAppliedTabState(tabId);
  current[moduleId] = record;
  await chrome.storage.session.set({ [key(tabId)]: current });
}

export async function removeAppliedModuleState(
  tabId: number,
  moduleId: string,
): Promise<void> {
  const current = await getAppliedTabState(tabId);
  if (!(moduleId in current)) return;
  delete current[moduleId];
  if (Object.keys(current).length === 0) {
    await chrome.storage.session.remove(key(tabId));
  } else {
    await chrome.storage.session.set({ [key(tabId)]: current });
  }
}

export async function clearAppliedTabState(tabId: number): Promise<void> {
  await chrome.storage.session.remove(key(tabId));
}
