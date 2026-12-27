import type ModuleBundle from "./module_bundle";
import type ModuleManifest from "./module_manifest";

export function toArray(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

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

export async function readManifest(
  dir: FileSystemDirectoryHandle,
): Promise<ModuleManifest> {
  const raw = JSON.parse(await readText(dir, "manifest.json")) as unknown;
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid manifest.json: expected a JSON object.");
  }

  const manifest = raw as Partial<ModuleManifest>;
  const hasValidUrl =
    typeof manifest.url === "string" ||
    (Array.isArray(manifest.url) &&
      manifest.url.every((item) => typeof item === "string"));

  if (typeof manifest.name !== "string" || !hasValidUrl) {
    throw new Error("Invalid manifest.json: missing 'name' or 'url'.");
  }

  return manifest as ModuleManifest;
}

export async function buildBundle(
  dir: FileSystemDirectoryHandle,
): Promise<ModuleBundle> {
  const manifest = await readManifest(dir);
  const readAll = (names: string | string[] | undefined) =>
    Promise.all(toArray(names).map((name) => readText(dir, name)));

  return {
    url: toArray(manifest.url),
    css: await readAll(manifest.css),
    html: await readAll(manifest.html),
    js: await readAll(manifest.js),
  };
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
