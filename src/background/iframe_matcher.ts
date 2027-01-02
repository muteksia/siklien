import type { BundleRule } from "../lib/module_bundle";
import { matchesUrl } from "../lib/url_matcher";

export interface MatchedFrameAssets {
  frameId: number;
  paths: string[];
}

export async function getMatchedFrameAssets(
  tabId: number,
  tabUrl: string,
  rules: BundleRule[],
): Promise<MatchedFrameAssets[]> {
  if (!chrome.webNavigation?.getAllFrames) return [];

  const frames = await chrome.webNavigation.getAllFrames({ tabId });
  if (!frames) return [];

  const candidates = frames.filter((frame) =>
    frame.frameId !== 0 &&
    frame.url !== undefined &&
    frame.errorOccurred !== true,
  );
  if (candidates.length === 0) return [];

  const activeEntries: Array<{
    frame: { frameId: number; url?: string };
    selectors: string[];
    inject: string[];
  }> = [];
  const selectorSet = new Set<string>();

  for (const rule of rules) {
    if (!matchesUrl(tabUrl, rule.url)) continue;

    for (const iframeRule of rule.iframe ?? []) {
      for (const frame of candidates) {
        if (
          iframeRule.url.length > 0 &&
          frame.url !== undefined &&
          !matchesUrl(frame.url, iframeRule.url)
        ) {
          continue;
        }

        if (iframeRule.selector.length === 0) {
          activeEntries.push({ frame, selectors: [], inject: iframeRule.inject });
          continue;
        }

        activeEntries.push({
          frame,
          selectors: iframeRule.selector,
          inject: iframeRule.inject,
        });
        for (const selector of iframeRule.selector) selectorSet.add(selector);
      }
    }
  }

  if (activeEntries.length === 0) return [];

  const matchedFrameSelectors = new Map<number, string[]>();
  const selectorList = [...selectorSet];

  if (selectorList.length > 0) {
    const frameIds = [
      ...new Set(
        activeEntries
          .filter((entry) => entry.selectors.length > 0)
          .map((entry) => entry.frame.frameId),
      ),
    ];

    if (frameIds.length > 0) {
      const results = await chrome.scripting.executeScript({
        target: { tabId, frameIds },
        func: (selectors: string[]) => {
          const frameElement = window.frameElement;
          if (!frameElement) return [];
          return selectors.filter((selector) => {
            try {
              return frameElement.matches(selector);
            } catch (_) {
              return false;
            }
          });
        },
        args: [selectorList],
      });

      for (const result of results) {
        if (result.frameId !== undefined && Array.isArray(result.result)) {
          matchedFrameSelectors.set(result.frameId, result.result as string[]);
        }
      }
    }
  }

  const pathsByFrameId = new Map<number, string[]>();
  for (const entry of activeEntries) {
    if (entry.selectors.length > 0) {
      const matchedSelectors = matchedFrameSelectors.get(entry.frame.frameId) ?? [];
      if (!entry.selectors.some((selector) => matchedSelectors.includes(selector))) {
        continue;
      }
    }

    const paths = pathsByFrameId.get(entry.frame.frameId) ?? [];
    for (const path of entry.inject) {
      if (!paths.includes(path)) paths.push(path);
    }
    pathsByFrameId.set(entry.frame.frameId, paths);
  }

  return [...pathsByFrameId].map(([frameId, paths]) => ({ frameId, paths }));
}
