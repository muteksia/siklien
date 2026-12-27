import { describe, expect, it } from "bun:test";
import {
  areBundlesEqual,
  areStringArraysEqual,
  readManifest,
  resolveFileHandle,
  toArray,
} from "../src/lib/module_utils";

function createMockDir(files: Record<string, string>): FileSystemDirectoryHandle {
  return {
    async getDirectoryHandle() {
      throw new Error("Unexpected directory traversal");
    },
    async getFileHandle(name: string) {
      if (!(name in files)) {
        throw new DOMException("Not found", "NotFoundError");
      }
      return {
        async getFile() {
          return { text: async () => files[name] } as File;
        },
      } as FileSystemFileHandle;
    },
  } as unknown as FileSystemDirectoryHandle;
}

describe("module_utils", () => {
  it("normalizes values with toArray", () => {
    expect(toArray(undefined)).toEqual([]);
    expect(toArray("a.css")).toEqual(["a.css"]);
    expect(toArray(["a.css", "b.css"])).toEqual(["a.css", "b.css"]);
  });

  it("compares string arrays and bundles", () => {
    expect(areStringArraysEqual(["a", "b"], ["a", "b"])).toBe(true);
    expect(areStringArraysEqual(["a"], ["a", "b"])).toBe(false);

    const base = { url: ["^https://a\\.com"], css: ["body{}"], html: [], js: [] };
    expect(areBundlesEqual(undefined, base)).toBe(false);
    expect(areBundlesEqual(base, { ...base })).toBe(true);
    expect(areBundlesEqual(base, { ...base, css: ["body{color:red}"] })).toBe(false);
  });

  it("rejects empty or parent-traversal paths in resolveFileHandle", async () => {
    const dir = createMockDir({});
    await expect(resolveFileHandle(dir, "")).rejects.toThrow("Invalid module file path");
    await expect(resolveFileHandle(dir, "../secret.txt")).rejects.toThrow("Invalid module file path");
    await expect(resolveFileHandle(dir, "styles/../../secret.txt")).rejects.toThrow("Invalid module file path");
  });

  it("validates manifest.json fields in readManifest", async () => {
    const valid = createMockDir({
      "manifest.json": JSON.stringify({
        format_version: 0,
        name: "Test",
        url: "^https://example\\.com",
      }),
    });
    expect((await readManifest(valid)).name).toBe("Test");

    const missingUrl = createMockDir({
      "manifest.json": JSON.stringify({ format_version: 0, name: "Test" }),
    });
    await expect(readManifest(missingUrl)).rejects.toThrow("'url'");

    const emptyName = createMockDir({
      "manifest.json": JSON.stringify({ format_version: 0, name: "   ", url: ".*" }),
    });
    await expect(readManifest(emptyName)).rejects.toThrow("'name'");
  });
});
