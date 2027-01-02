import {
  getAppliedTabState,
  saveAppliedTabState,
  type AppliedTabState,
} from "../lib/applied_store";
import type ModuleBundle from "../lib/module_bundle";
import type ModuleMeta from "../lib/module_meta";
import {
  areBundlesEqual,
  areStringArraysEqual,
} from "../lib/module_utils";
import type { ModuleFile } from "../lib/module_bundle";
import { getBundles, getSavedModules } from "../lib/storage";
import { matchesUrl } from "../lib/url_matcher";
import { getMatchedFrameAssets } from "./iframe_matcher";
import {
  applyHtmlList,
  executeJsList,
  insertCssList,
  removeCssList,
  removeHtmlBlocks,
  teardownJsModules,
} from "./injectors";

const LOG = "[SiKlien]";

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
  const getMatchedPaths = (bundle: ModuleBundle): string[] => {
    const paths: string[] = [];
    const seen = new Set<string>();
    for (const rule of bundle.rules) {
      if (!matchesUrl(tabUrl, rule.url)) continue;
      for (const path of rule.inject) {
        if (!seen.has(path)) {
          seen.add(path);
          paths.push(path);
        }
      }
    }
    return paths;
  };

  const getMatchedFiles = (bundle: ModuleBundle): ModuleFile[] => {
    const byPath = new Map(bundle.files.map((file) => [file.path, file]));
    return getMatchedPaths(bundle)
      .map((path) => byPath.get(path))
      .filter((file): file is ModuleFile => file !== undefined);
  };

  const getContents = (
    item: { bundle: ModuleBundle },
    extension: "css" | "html" | "js",
  ) => getMatchedFiles(item.bundle)
    .filter((file) => file.path.toLowerCase().endsWith(`.${extension}`))
    .map((file) => file.content);

  const desiredList: Array<{
    id: string;
    meta: ModuleMeta;
    bundle: ModuleBundle;
  }> = [];
  for (const meta of orderedBottomToTop) {
    const bundle = bundlesById.get(meta.id);
    if (!bundle) continue;
    const hasMatchedRootAsset = getMatchedPaths(bundle).length > 0;
    const hasMatchedIframeRule = bundle.rules.some((rule) =>
      matchesUrl(tabUrl, rule.url) &&
      (rule.iframe?.length ?? 0) > 0,
    );
    if (hasMatchedRootAsset || hasMatchedIframeRule) {
      desiredList.push({ id: meta.id, meta, bundle });
    }
  }

  const desiredById = new Map(desiredList.map((d) => [d.id, d]));
  const prevState = await getAppliedTabState(tabId);

  // CSS layer
  const prevCssIds = prevState.order.filter((id) => {
    const bundle = prevState.modules[id]?.bundle;
    if (!bundle) return false;
    return getMatchedPaths(bundle).length > 0 &&
      hasNonEmptyCss(getContents({ bundle }, "css"));
  });
  const desiredCssIds = desiredList
    .filter((d) => hasNonEmptyCss(getContents(d, "css")))
    .map((d) => d.id);
  const cssPlan = planLayerUpdate(prevCssIds, desiredCssIds, (id) => {
    const prevBundle = prevState.modules[id]?.bundle;
    if (!prevBundle) return false;
    return areStringArraysEqual(
      getContents({ bundle: prevBundle }, "css"),
      getContents(desiredById.get(id)!, "css"),
    );
  });

  for (const id of [...cssPlan.toRemove, ...cssPlan.toClearBeforeApply]) {
    const bundle = prevState.modules[id]?.bundle;
    if (bundle) {
      await removeCssList(tabId, getContents({ bundle }, "css"));
    }
  }
  for (const id of cssPlan.toApply) {
    await insertCssList(tabId, getContents(desiredById.get(id)!, "css"));
  }

  // Iframe CSS layer
  const getIframeCssByFrame = async (
    bundle: ModuleBundle,
  ): Promise<Map<number, string[]>> => {
    const byPath = new Map(bundle.files.map((file) => [file.path, file]));
    const matchedFrames = await getMatchedFrameAssets(tabId, tabUrl, bundle.rules);
    const byFrame = new Map<number, string[]>();
    for (const matched of matchedFrames) {
      const cssList = matched.paths
        .map((path) => byPath.get(path)?.content)
        .filter((content): content is string =>
          content !== undefined && content.trim().length > 0,
        );
      if (cssList.length > 0) byFrame.set(matched.frameId, cssList);
    }
    return byFrame;
  };

  for (const id of [...prevState.order]) {
    const prevBundle = prevState.modules[id]?.bundle;
    if (!prevBundle) continue;
    const prevFrameCss = await getIframeCssByFrame(prevBundle);
    for (const [frameId, cssList] of prevFrameCss) {
      await removeCssList(tabId, cssList, [frameId]);
    }
  }

  for (const id of desiredList.map((item) => item.id)) {
    const bundle = desiredById.get(id)?.bundle;
    if (!bundle) continue;
    const desiredFrameCss = await getIframeCssByFrame(bundle);
    for (const [frameId, cssList] of desiredFrameCss) {
      await insertCssList(tabId, cssList, [frameId]);
    }
  }

  const getIframeAssetsByFrame = async (
    bundle: ModuleBundle,
    extension: "html" | "js",
  ): Promise<Map<number, string[]>> => {
    const byPath = new Map(bundle.files.map((file) => [file.path, file]));
    const matchedFrames = await getMatchedFrameAssets(tabId, tabUrl, bundle.rules);
    const byFrame = new Map<number, string[]>();
    for (const matched of matchedFrames) {
      const assets = matched.paths
        .map((path) => byPath.get(path))
        .filter((file): file is ModuleFile =>
          file !== undefined && file.path.toLowerCase().endsWith(`.${extension}`),
        )
        .map((file) => file.content);
      if (assets.length > 0) byFrame.set(matched.frameId, assets);
    }
    return byFrame;
  };

  for (const id of [...prevState.order]) {
    const prevBundle = prevState.modules[id]?.bundle;
    if (!prevBundle) continue;

    const prevFrameHtml = await getIframeAssetsByFrame(prevBundle, "html");
    for (const [frameId] of prevFrameHtml) {
      await removeHtmlBlocks(tabId, [id], [frameId]);
    }

    const prevFrameJs = await getIframeAssetsByFrame(prevBundle, "js");
    for (const [frameId] of prevFrameJs) {
      await teardownJsModules(tabId, [id], [frameId]);
    }
  }

  for (const id of desiredList.map((item) => item.id)) {
    const item = desiredById.get(id);
    if (!item) continue;

    const desiredFrameHtml = await getIframeAssetsByFrame(item.bundle, "html");
    for (const [frameId, htmlList] of desiredFrameHtml) {
      await applyHtmlList(tabId, id, htmlList, [frameId]);
    }

    const desiredFrameJs = await getIframeAssetsByFrame(item.bundle, "js");
    for (const [frameId, jsList] of desiredFrameJs) {
      await executeJsList(tabId, id, jsList, item.bundle.files, [frameId]);
    }
  }

  // HTML layer
  const prevHtmlIds = prevState.order.filter((id) => {
    const bundle = prevState.modules[id]?.bundle;
    if (!bundle) return false;
    return getMatchedPaths(bundle).length > 0 &&
      getContents({ bundle }, "html").length > 0;
  });
  const desiredHtmlIds = desiredList
    .filter((d) => getContents(d, "html").length > 0)
    .map((d) => d.id);
  const htmlPlan = planLayerUpdate(prevHtmlIds, desiredHtmlIds, (id) => {
    const prevBundle = prevState.modules[id]?.bundle;
    if (!prevBundle) return false;
    return areStringArraysEqual(
      getContents({ bundle: prevBundle }, "html"),
      getContents(desiredById.get(id)!, "html"),
    );
  });

  await removeHtmlBlocks(tabId, [
    ...htmlPlan.toRemove,
    ...htmlPlan.toClearBeforeApply,
  ]);
  for (const id of htmlPlan.toApply) {
    await applyHtmlList(tabId, id, getContents(desiredById.get(id)!, "html"));
  }

  // JS layer
  const prevJsIds = prevState.order.filter((id) => {
    const bundle = prevState.modules[id]?.bundle;
    if (!bundle) return false;
    return getMatchedPaths(bundle).length > 0 &&
      getContents({ bundle }, "js").length > 0;
  });
  const desiredJsIds = desiredList
    .filter((d) => getContents(d, "js").length > 0)
    .map((d) => d.id);
  const jsPlan = planLayerUpdate(prevJsIds, desiredJsIds, (id) => {
    const prevBundle = prevState.modules[id]?.bundle;
    if (!prevBundle) return false;
    return areBundlesEqual(prevBundle, desiredById.get(id)!.bundle);
  });

  await teardownJsModules(tabId, jsPlan.toRemove);

  const toApplyJsSet = new Set(jsPlan.toApply);
  for (const id of desiredJsIds) {
    const item = desiredById.get(id)!;
    if (!toApplyJsSet.has(id)) continue;
    try {
      await executeJsList(
        tabId,
        id,
        getContents(item, "js"),
        item.bundle.files,
      );
    } catch (err) {
      console.error(LOG, `${item.meta.name} failed:`, err);
    }
  }

  const nextState: AppliedTabState = {
    order: desiredList.map((d) => d.id),
    modules: Object.fromEntries(
      desiredList.map((d) => [
        d.id,
        { bundle: d.bundle },
      ]),
    ),
  };
  await saveAppliedTabState(tabId, nextState);
}
