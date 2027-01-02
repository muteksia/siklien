import type ModuleBundle from "./module_bundle";
import type ModuleMeta from "./module_meta";
import type { LanguagePreference } from "./i18n";

export const STORAGE_KEYS = {
  LANGUAGE_PREFERENCE: "languagePreference",
  DEVELOPER_MODE: "developer_mode",
  HOT_SWAP_MODULE_IDS: "hot_swap_module_ids",
  HOT_SWAP_ACTIVE_MODULE_IDS: "hot_swap_active_module_ids",
  SAVED_MODULES: "saved_modules",
  bundle: (id: string) => `bundle_${id}`,
  appliedTab: (tabId: number) => `applied_tab_${tabId}`,
} as const;

export async function getLanguagePreference(): Promise<LanguagePreference> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LANGUAGE_PREFERENCE);
  const value = result[STORAGE_KEYS.LANGUAGE_PREFERENCE];
  return value === "en" || value === "id" || value === "browser"
    ? value
    : "browser";
}

export async function setLanguagePreference(
  preference: LanguagePreference,
): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.LANGUAGE_PREFERENCE]: preference,
  });
}

export async function getDeveloperMode(): Promise<boolean> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.DEVELOPER_MODE);
  return result[STORAGE_KEYS.DEVELOPER_MODE] === true;
}

export async function setDeveloperMode(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.DEVELOPER_MODE]: enabled });
}

export async function getHotSwapModuleIds(): Promise<string[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.HOT_SWAP_MODULE_IDS);
  const ids = result[STORAGE_KEYS.HOT_SWAP_MODULE_IDS];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

export async function setHotSwapModuleIds(ids: string[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.HOT_SWAP_MODULE_IDS]: ids });
}

export async function getHotSwapActiveModuleIds(): Promise<string[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.HOT_SWAP_ACTIVE_MODULE_IDS);
  const ids = result[STORAGE_KEYS.HOT_SWAP_ACTIVE_MODULE_IDS];
  return Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === "string")
    : [];
}

export async function setHotSwapActiveModuleIds(ids: string[]): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.HOT_SWAP_ACTIVE_MODULE_IDS]: ids,
  });
}

export async function getSavedModules(): Promise<ModuleMeta[]> {
  const result = (await chrome.storage.local.get(
    STORAGE_KEYS.SAVED_MODULES,
  )) as { saved_modules?: ModuleMeta[] };
  return Array.isArray(result.saved_modules) ? result.saved_modules : [];
}

export async function setSavedModules(modules: ModuleMeta[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.SAVED_MODULES]: modules });
}

export async function getBundle(id: string): Promise<ModuleBundle | undefined> {
  const key = STORAGE_KEYS.bundle(id);
  const result = await chrome.storage.local.get(key);
  return result[key] as ModuleBundle | undefined;
}

export async function getBundles(
  ids: string[],
): Promise<Map<string, ModuleBundle>> {
  const bundles = new Map<string, ModuleBundle>();
  if (ids.length === 0) return bundles;

  const keys = ids.map((id) => STORAGE_KEYS.bundle(id));
  const result = await chrome.storage.local.get(keys);

  for (const id of ids) {
    const bundle = result[STORAGE_KEYS.bundle(id)] as ModuleBundle | undefined;
    if (bundle) {
      bundles.set(id, bundle);
    }
  }

  return bundles;
}

export async function setBundle(id: string, bundle: ModuleBundle): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.bundle(id)]: bundle });
}

export async function removeBundle(id: string): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.bundle(id));
}

/**
 * Persists updated module metadata and bundle in one atomic write so storage
 * listeners never observe an active module without its bundle.
 */
export async function activateModuleBundle(
  modules: ModuleMeta[],
  id: string,
  bundle: ModuleBundle,
): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.SAVED_MODULES]: modules,
    [STORAGE_KEYS.bundle(id)]: bundle,
  });
}
