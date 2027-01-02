import type ModuleBundle from "./module_bundle";
import type { BundleRule, ModuleFile } from "./module_bundle";
import type ModuleManifest from "./module_manifest";
import type { ModuleIframeRule } from "./module_manifest";

export function toArray(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function isStringOrStringArray(value: unknown): boolean {
  return (
    value === undefined ||
    typeof value === "string" ||
    (Array.isArray(value) && value.every((item) => typeof item === "string"))
  );
}

/**
 * Resolves a relative file path inside a module root directory.
 * Rejects parent-directory traversal ("..") to keep reads scoped to the module folder.
 */
export async function resolveFileHandle(
  dir: FileSystemDirectoryHandle,
  relativePath: string,
): Promise<FileSystemFileHandle> {
  const segments = relativePath
    .trim()
    .split(/[\\/]/)
    .filter((segment) => segment.length > 0 && segment !== ".");

  if (segments.length === 0 || segments.some((segment) => segment === "..")) {
    throw new Error(`Invalid module file path: "${relativePath}"`);
  }

  let current = dir;
  for (let i = 0; i < segments.length - 1; i++) {
    current = await current.getDirectoryHandle(segments[i]);
  }

  return current.getFileHandle(segments[segments.length - 1]);
}

export async function readText(
  dir: FileSystemDirectoryHandle,
  name: string,
): Promise<string> {
  const fileHandle = await resolveFileHandle(dir, name);
  const file = await fileHandle.getFile();
  return file.text();
}

/** Parses and validates `manifest.json` from a module directory. */
export async function readManifest(
  dir: FileSystemDirectoryHandle,
): Promise<ModuleManifest> {
  const raw = JSON.parse(await readText(dir, "manifest.json")) as unknown;
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid manifest.json: expected a JSON object.");
  }

  const manifest = raw as Record<string, unknown>;
  if (manifest.format_version !== 0) {
    throw new Error("Invalid manifest.json: 'format_version' must be 0.");
  }
  if (typeof manifest.name !== "string" || manifest.name.trim().length === 0) {
    throw new Error("Invalid manifest.json: 'name' must be a non-empty string.");
  }
  if (typeof manifest.version !== "string" || manifest.version.trim().length === 0) {
    throw new Error("Invalid manifest.json: 'version' must be a non-empty string.");
  }

  if (!isStringOrStringArray(manifest.files)) {
    throw new Error("Invalid manifest.json: 'files' must be a string or string array.");
  }

  const filePaths = toArray(manifest.files as string | string[] | undefined);
  if (filePaths.length === 0 || filePaths.some((path) => path.trim().length === 0)) {
    throw new Error("Invalid manifest.json: 'files' must contain file paths.");
  }
  if (new Set(filePaths).size !== filePaths.length) {
    throw new Error("Invalid manifest.json: 'files' must not contain duplicates.");
  }

  const rules = Array.isArray(manifest.rules)
    ? manifest.rules
    : manifest.rules
      ? [manifest.rules]
      : [];
  if (rules.length === 0) {
    throw new Error("Invalid manifest.json: 'rules' is required.");
  }

  const fileSet = new Set(filePaths);
  for (const ruleValue of rules) {
    if (!ruleValue || typeof ruleValue !== "object") {
      throw new Error("Invalid manifest.json: each 'rules' item must be an object.");
    }

    const rule = ruleValue as Record<string, unknown>;
    const hasValidUrl =
      (typeof rule.url === "string" && rule.url.trim().length > 0) ||
      (Array.isArray(rule.url) &&
        rule.url.length > 0 &&
        rule.url.every(
          (item) => typeof item === "string" && item.trim().length > 0,
        ));
    if (!hasValidUrl) {
      throw new Error(
        "Invalid manifest.json: rule 'url' must be a non-empty string or string array.",
      );
    }

    if (!isStringOrStringArray(rule.inject)) {
      throw new Error(
        "Invalid manifest.json: rule 'inject' must be a string or string array.",
      );
    }
    const injectedPaths = toArray(rule.inject as string | string[] | undefined);
    if (injectedPaths.some((path) => path.trim().length === 0)) {
      throw new Error("Invalid manifest.json: rule 'inject' must contain file paths.");
    }
    if (injectedPaths.some((path) => !fileSet.has(path))) {
      throw new Error(
        "Invalid manifest.json: rule 'inject' must reference a path from 'files'.",
      );
    }

    if (rule.iframe !== undefined) {
      const iframeRules = Array.isArray(rule.iframe)
        ? rule.iframe
        : [rule.iframe];
      if (iframeRules.length === 0) {
        throw new Error("Invalid manifest.json: rule 'iframe' must contain at least one entry.");
      }
      for (const iframeValue of iframeRules) {
        if (!iframeValue || typeof iframeValue !== "object") {
          throw new Error("Invalid manifest.json: each 'iframe' item must be an object.");
        }
        const iframe = iframeValue as Record<string, unknown>;
        if (!isStringOrStringArray(iframe.url)) {
          throw new Error("Invalid manifest.json: iframe 'url' must be a string or string array.");
        }
        if (!isStringOrStringArray(iframe.selector)) {
          throw new Error("Invalid manifest.json: iframe 'selector' must be a string or string array.");
        }
        const iframeUrls = toArray(iframe.url as string | string[] | undefined);
        const iframeSelectors = toArray(iframe.selector as string | string[] | undefined);
        if (iframeUrls.length === 0 && iframeSelectors.length === 0) {
          throw new Error("Invalid manifest.json: each 'iframe' entry requires 'url' or 'selector'.");
        }
        if (iframeUrls.some((value) => value.trim().length === 0)) {
          throw new Error("Invalid manifest.json: iframe 'url' must contain non-empty patterns.");
        }
        if (iframeSelectors.some((value) => value.trim().length === 0)) {
          throw new Error("Invalid manifest.json: iframe 'selector' must contain non-empty selectors.");
        }
        if (!isStringOrStringArray(iframe.inject)) {
          throw new Error("Invalid manifest.json: iframe 'inject' must be a string or string array.");
        }
        const iframeInjectedPaths = toArray(iframe.inject as string | string[] | undefined);
        if (iframeInjectedPaths.length === 0 || iframeInjectedPaths.some((path) => path.trim().length === 0)) {
          throw new Error("Invalid manifest.json: iframe 'inject' must contain file paths.");
        }
        if (iframeInjectedPaths.some((path) => !fileSet.has(path))) {
          throw new Error("Invalid manifest.json: iframe 'inject' must reference a path from 'files'.");
        }
      }
    }

    if (injectedPaths.length === 0 && rule.iframe === undefined) {
      throw new Error("Invalid manifest.json: rule requires 'inject' or 'iframe'.");
    }
  }

  return manifest as unknown as ModuleManifest;
}

/** Returns a deterministic, deduplicated list of all files referenced by a manifest. */
export function getAssetPaths(manifest: ModuleManifest): string[] {
  return Array.from(
    new Set(["manifest.json", ...toArray(manifest.files)]),
  ).sort();
}

/** Builds a bundle using an already-parsed manifest to avoid reading `manifest.json` twice. */
export async function buildBundleFromManifest(
  dir: FileSystemDirectoryHandle,
  manifest: ModuleManifest,
): Promise<ModuleBundle> {
  const files: ModuleFile[] = [];
  for (const path of toArray(manifest.files)) {
    files.push({ path, content: await readText(dir, path) });
  }

  const rules: BundleRule[] = [];
  const ruleList = Array.isArray(manifest.rules)
    ? manifest.rules
    : [manifest.rules];
  for (const rule of ruleList) {
    const iframeValues = rule.iframe === undefined
      ? []
      : Array.isArray(rule.iframe)
        ? rule.iframe
        : [rule.iframe];
    rules.push({
      url: toArray(rule.url),
      inject: toArray(rule.inject),
      iframe: iframeValues.map((iframe: ModuleIframeRule) => ({
        url: toArray(iframe.url),
        selector: toArray(iframe.selector),
        inject: toArray(iframe.inject),
      })),
    });
  }

  return { version: manifest.version, files, rules };
}

export async function buildBundle(
  dir: FileSystemDirectoryHandle,
): Promise<ModuleBundle> {
  const manifest = await readManifest(dir);
  return buildBundleFromManifest(dir, manifest);
}

export function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function areModuleFilesEqual(
  a: ModuleFile[],
  b: ModuleFile[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].path !== b[i].path || a[i].content !== b[i].content) return false;
  }
  return true;
}

export function areBundlesEqual(
  a: ModuleBundle | undefined,
  b: ModuleBundle,
): boolean {
  if (!a) return false;
  if (a.version !== b.version) return false;
  if (!areModuleFilesEqual(a.files, b.files)) return false;
  if (a.rules.length !== b.rules.length) return false;
  for (let i = 0; i < a.rules.length; i++) {
    const aIframeRules = a.rules[i].iframe ?? [];
    const bIframeRules = b.rules[i].iframe ?? [];
    if (
      !areStringArraysEqual(a.rules[i].url, b.rules[i].url) ||
      !areStringArraysEqual(a.rules[i].inject, b.rules[i].inject) ||
      aIframeRules.length !== bIframeRules.length
    ) {
      return false;
    }
    for (let iframeIndex = 0; iframeIndex < aIframeRules.length; iframeIndex++) {
      const aIframe = aIframeRules[iframeIndex];
      const bIframe = bIframeRules[iframeIndex];
      if (
        !areStringArraysEqual(aIframe.url, bIframe.url) ||
        !areStringArraysEqual(aIframe.selector, bIframe.selector) ||
        !areStringArraysEqual(aIframe.inject, bIframe.inject)
      ) {
        return false;
      }
    }
  }
  return true;
}

