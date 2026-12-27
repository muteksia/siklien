import {
  getAppliedTabState,
  saveAppliedTabState,
  type AppliedTabState,
} from "../lib/applied_store";
import type ModuleBundle from "../lib/module_bundle";
import type ModuleMeta from "../lib/module_meta";
import { areStringArraysEqual } from "../lib/module_utils";
import { getBundles, getSavedModules } from "../lib/storage";
import { matchesUrl } from "../lib/url_matcher";
import {
  applyHtmlList,
  executeJsList,
  insertCssList,
  removeCssList,
  removeHtmlBlocks,
  teardownJsModules,
} from "./injectors";

const LOG = "[Client Side Studio]";

export interface LayerPlan {
  /** Previously applied IDs no longer present in desired items (or whose layer became empty). */
  toRemove: string[];
  /** Previously applied IDs at/after divergence whose old layer must be removed before re-applying. */
  toClearBeforeApply: string[];
  /** Desired IDs from the divergence point onward to apply in bottom-to-top order. */
  toApply: string[];
}

/**
 * Computes a minimal, order-preserving update plan for a single asset layer.
 * Preserves the longest unchanged bottom-to-top prefix to avoid unnecessary flicker.
 */
export function planLayerUpdate(
  prevOrderedIds: string[],
  desiredIds: string[],
  hasSameContent: (id: string) => boolean,
): LayerPlan {
  const desiredSet = new Set(desiredIds);
  const toRemove = prevOrderedIds.filter((id) => !desiredSet.has(id));
  const remainingPrev = prevOrderedIds.filter((id) => desiredSet.has(id));

  let divIdx = 0;
  while (divIdx < desiredIds.length && divIdx < remainingPrev.length) {
    const id = desiredIds[divIdx];
    if (remainingPrev[divIdx] !== id || !hasSameContent(id)) break;
    divIdx++;
  }

  const toApply = desiredIds.slice(divIdx);
  const remainingPrevSet = new Set(remainingPrev);
  const toClearBeforeApply = toApply.filter((id) => remainingPrevSet.has(id));

  return { toRemove, toClearBeforeApply, toApply };
}

function hasNonEmptyCss(cssList: string[]): boolean {
  return cssList.some((c) => c.trim().length > 0);
}

/**
 * Loads active modules in bottom-to-top order so the highest-priority (top)
 * module is applied last and wins in CSS cascade, DOM order, and JS execution.
 */
export async function loadOrderedActiveBundles(): Promise<{
  orderedBottomToTop: ModuleMeta[];
  bundlesById: Map<string, ModuleBundle>;
}> {
  const saved = await getSavedModules();
  const orderedBottomToTop = saved.filter((m) => m.active).reverse();
  const bundlesById = await getBundles(orderedBottomToTop.map((m) => m.id));

  for (const meta of orderedBottomToTop) {
    if (!bundlesById.has(meta.id)) {
      console.warn(
        LOG,
        meta.name,
        "bundle not found, please reactivate the module.",
      );
    }
  }

  return { orderedBottomToTop, bundlesById };
}

export async function reconcileTab(
  tabId: number,
  tabUrl: string,
  orderedBottomToTop: ModuleMeta[],
  bundlesById: Map<string, ModuleBundle>,
) {
  const desiredList: Array<{ id: string; meta: ModuleMeta; bundle: ModuleBundle }> = [];
  for (const meta of orderedBottomToTop) {
    const bundle = bundlesById.get(meta.id);
    if (bundle && matchesUrl(tabUrl, bundle.url)) {
      desiredList.push({ id: meta.id, meta, bundle });
    }
  }

  const desiredById = new Map(desiredList.map((d) => [d.id, d]));
  const prevState = await getAppliedTabState(tabId);

  // CSS layer
  const prevCssIds = prevState.order.filter((id) =>
    hasNonEmptyCss(prevState.modules[id]?.bundle.css ?? []),
  );
  const desiredCssIds = desiredList
    .filter((d) => hasNonEmptyCss(d.bundle.css))
    .map((d) => d.id);
  const cssPlan = planLayerUpdate(prevCssIds, desiredCssIds, (id) =>
    areStringArraysEqual(
      prevState.modules[id]?.bundle.css ?? [],
      desiredById.get(id)!.bundle.css,
    ),
  );

  for (const id of [...cssPlan.toRemove, ...cssPlan.toClearBeforeApply]) {
    const prevCss = prevState.modules[id]?.bundle.css;
    if (prevCss) await removeCssList(tabId, prevCss);
  }
  for (const id of cssPlan.toApply) {
    await insertCssList(tabId, desiredById.get(id)!.bundle.css);
  }

  // HTML layer
  const prevHtmlIds = prevState.order.filter(
    (id) => (prevState.modules[id]?.bundle.html.length ?? 0) > 0,
  );
  const desiredHtmlIds = desiredList
    .filter((d) => d.bundle.html.length > 0)
    .map((d) => d.id);
  const htmlPlan = planLayerUpdate(prevHtmlIds, desiredHtmlIds, (id) =>
    areStringArraysEqual(
      prevState.modules[id]?.bundle.html ?? [],
      desiredById.get(id)!.bundle.html,
    ),
  );

  await removeHtmlBlocks(tabId, [
    ...htmlPlan.toRemove,
    ...htmlPlan.toClearBeforeApply,
  ]);
  for (const id of htmlPlan.toApply) {
    await applyHtmlList(tabId, id, desiredById.get(id)!.bundle.html);
  }

  // JS layer
  const prevJsIds = prevState.order.filter(
    (id) => (prevState.modules[id]?.bundle.js.length ?? 0) > 0,
  );
  const desiredJsIds = desiredList
    .filter((d) => d.bundle.js.length > 0)
    .map((d) => d.id);
  const jsPlan = planLayerUpdate(prevJsIds, desiredJsIds, (id) =>
    areStringArraysEqual(
      prevState.modules[id]?.bundle.js ?? [],
      desiredById.get(id)!.bundle.js,
    ),
  );

  await teardownJsModules(tabId, jsPlan.toRemove);

  const appliedJsById = new Map<string, string[]>();
  const toApplyJsSet = new Set(jsPlan.toApply);
  for (const id of desiredJsIds) {
    const item = desiredById.get(id)!;
    if (!toApplyJsSet.has(id)) {
      appliedJsById.set(id, item.bundle.js);
      continue;
    }
    try {
      await executeJsList(tabId, id, item.bundle.js);
      appliedJsById.set(id, item.bundle.js);
    } catch (err) {
      console.error(LOG, `${item.meta.name} failed:`, err);
      appliedJsById.set(id, []);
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
