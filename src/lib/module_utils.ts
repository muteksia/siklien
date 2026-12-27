import type ModuleBundle from "./module_bundle";
import type ModuleManifest from "./module_manifest";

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

  const manifest = raw as Partial<ModuleManifest>;
  if (typeof manifest.name !== "string" || manifest.name.trim().length === 0) {
    throw new Error("Invalid manifest.json: 'name' must be a non-empty string.");
  }

  const hasValidUrl =
    (typeof manifest.url === "string" && manifest.url.trim().length > 0) ||
    (Array.isArray(manifest.url) &&
      manifest.url.length > 0 &&
      manifest.url.every(
        (item) => typeof item === "string" && item.trim().length > 0,
      ));

  if (!hasValidUrl) {
    throw new Error(
      "Invalid manifest.json: 'url' must be a non-empty string or string array.",
    );
  }

  if (
    !isStringOrStringArray(manifest.html) ||
    !isStringOrStringArray(manifest.css) ||
    !isStringOrStringArray(manifest.js)
  ) {
    throw new Error(
      "Invalid manifest.json: 'html', 'css', and 'js' must be a string or string array.",
    );
  }

  return manifest as ModuleManifest;
}

/** Returns a deterministic, deduplicated list of all files referenced by a manifest. */
export function getAssetPaths(manifest: ModuleManifest): string[] {
  return Array.from(
    new Set([
      "manifest.json",
      ...toArray(manifest.html),
      ...toArray(manifest.css),
      ...toArray(manifest.js),
    ]),
  ).sort();
}

/** Builds a bundle using an already-parsed manifest to avoid reading `manifest.json` twice. */
export async function buildBundleFromManifest(
  dir: FileSystemDirectoryHandle,
  manifest: ModuleManifest,
): Promise<ModuleBundle> {
  const readAll = (names: string | string[] | undefined) =>
    Promise.all(toArray(names).map((name) => readText(dir, name)));

  return {
    url: toArray(manifest.url),
    css: await readAll(manifest.css),
    html: await readAll(manifest.html),
    js: await readAll(manifest.js),
  };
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

export function areBundlesEqual(
  a: ModuleBundle | undefined,
  b: ModuleBundle,
): boolean {
  if (!a) return false;
  return (
    areStringArraysEqual(a.url, b.url) &&
    areStringArraysEqual(a.css, b.css) &&
    areStringArraysEqual(a.html, b.html) &&
    areStringArraysEqual(a.js, b.js)
  );
}
