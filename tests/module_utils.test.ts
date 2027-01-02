import { describe, expect, it } from "bun:test";
import { weakHashText } from "../src/lib/hot_swap";
import {
  areBundlesEqual,
  buildBundleFromManifest,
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
  it("creates stable weak hashes for file signatures", () => {
    expect(weakHashText("red")).toBe(weakHashText("red"));
    expect(weakHashText("red")).not.toBe(weakHashText("blue"));
  });

  it("normalizes values with toArray", () => {
    expect(toArray(undefined)).toEqual([]);
    expect(toArray("a.css")).toEqual(["a.css"]);
    expect(toArray(["a.css", "b.css"])).toEqual(["a.css", "b.css"]);
  });

  it("compares string arrays and bundles", () => {
    expect(areStringArraysEqual(["a", "b"], ["a", "b"])).toBe(true);
    expect(areStringArraysEqual(["a"], ["a", "b"])).toBe(false);

    const base = {
      version: "0.0.0",
      files: [{ path: "style.css", content: "body{}" }],
      rules: [{ url: ["^https://a\\.com"], inject: ["style.css"] }],
    };
    expect(areBundlesEqual(undefined, base)).toBe(false);
    expect(areBundlesEqual(base, { ...base })).toBe(true);
    expect(areBundlesEqual(base, {
      version: "0.0.0",
      files: [{ path: "style.css", content: "body{color:red}" }],
      rules: [{ url: ["^https://a\\.com"], inject: ["style.css"] }],
    })).toBe(false);

    const jsBase = {
      version: "0.0.0",
      files: [{ path: "script.js", content: "moduleReadFile('style.css')" }, { path: "style.css", content: "red" }],
      rules: [{ url: ["^https://a\\.com"], inject: ["script.js"] }],
    };
    expect(areBundlesEqual(jsBase, {
      version: "0.0.0",
      files: [{ path: "script.js", content: "moduleReadFile('style.css')" }, { path: "style.css", content: "blue" }],
      rules: [{ url: ["^https://a\\.com"], inject: ["script.js"] }],
    })).toBe(false);
  });

  it("builds one file record and preserves rule injection order", async () => {
    const dir = createMockDir({
      "style.css": "body { background: red }",
      "script.js": "const css = moduleReadFile('style.css');",
    });

    const bundle = await buildBundleFromManifest(dir, {
      format_version: 0,
      version: "0.0.0",
      name: "Test",
      files: ["style.css", "script.js"],
      rules: [
        {
          url: "^https://example\\.com/watch$",
          inject: ["script.js", "style.css"],
        },
      ],
    });

    expect(bundle.files).toEqual([
      { path: "style.css", content: "body { background: red }" },
      { path: "script.js", content: "const css = moduleReadFile('style.css');" },
    ]);
    expect(bundle.rules[0].inject).toEqual(["script.js", "style.css"]);
  });

  it("normalizes nested iframe rules and supports iframe-only modules", async () => {
    const dir = createMockDir({
      "manifest.json": JSON.stringify({
        format_version: 0,
        version: "0.0.0",
        name: "Iframe Module",
        files: "style.css",
        rules: {
          url: "^https://example\\.com/watch$",
          iframe: {
            url: ["^https://example\\.com/live_chat", "^https://example\\.com/chat"],
            selector: ["#chatframe", "iframe.chat"],
            inject: "style.css",
          },
        },
      }),
      "style.css": "body { color: red }",
    });

    const manifest = await readManifest(dir);
    expect(manifest.rules).toEqual(expect.objectContaining({
      iframe: expect.any(Object),
    }));

    const bundle = await buildBundleFromManifest(dir, manifest);
    expect(bundle.rules[0].iframe).toEqual([{
      url: ["^https://example\\.com/live_chat", "^https://example\\.com/chat"],
      selector: ["#chatframe", "iframe.chat"],
      inject: ["style.css"],
    }]);
  });

  it("rejects iframe entries without url or selector and missing inject files", async () => {
    const missingTarget = createMockDir({
      "manifest.json": JSON.stringify({
        format_version: 0,
        version: "0.0.0",
        name: "Invalid Iframe",
        files: "style.css",
        rules: {
          url: "^https://example\\.com",
          iframe: { inject: "style.css" },
        },
      }),
      "style.css": "body {}",
    });
    await expect(readManifest(missingTarget)).rejects.toThrow("requires 'url' or 'selector'");

    const missingFile = createMockDir({
      "manifest.json": JSON.stringify({
        format_version: 0,
        version: "0.0.0",
        name: "Invalid Iframe",
        files: "style.css",
        rules: {
          url: "^https://example\\.com",
          iframe: { selector: "#chatframe", inject: "missing.css" },
        },
      }),
      "style.css": "body {}",
    });
    await expect(readManifest(missingFile)).rejects.toThrow("iframe 'inject' must reference");
  });

  it("detects module version changes in bundle equality", () => {
    const base = {
      version: "0.0.0",
      files: [{ path: "style.css", content: "red" }],
      rules: [{ url: ["^https://example\\.com"], inject: ["style.css"] }],
    };
    expect(areBundlesEqual(base, { ...base, version: "0.0.1" })).toBe(false);
  });

  it("detects nested iframe rule changes in bundle equality", () => {
    const base = {
      version: "0.0.0",
      files: [{ path: "style.css", content: "red" }],
      rules: [{
        url: ["^https://example\\.com"],
        inject: [],
        iframe: [{ url: ["^https://example\\.com/chat"], selector: ["#chatframe"], inject: ["style.css"] }],
      }],
    };
    expect(areBundlesEqual(base, base)).toBe(true);
    expect(areBundlesEqual(base, {
      ...base,
      rules: [{
        ...base.rules[0],
        iframe: [{ url: ["^https://example\\.com/other"], selector: ["#chatframe"], inject: ["style.css"] }],
      }],
    })).toBe(false);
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
        version: "0.0.0",
        name: "Test",
        files: "style.css",
        rules: {
          url: "^https://example\\.com",
          inject: "style.css",
        },
      }),
    });
    expect((await readManifest(valid)).name).toBe("Test");

    const missingVersion = createMockDir({
      "manifest.json": JSON.stringify({
        format_version: 0,
        name: "Test",
        files: "style.css",
        rules: { url: ".*", inject: "style.css" },
      }),
    });
    await expect(readManifest(missingVersion)).rejects.toThrow("'version'");

    const emptyVersion = createMockDir({
      "manifest.json": JSON.stringify({
        format_version: 0,
        version: "   ",
        name: "Test",
        files: "style.css",
        rules: { url: ".*", inject: "style.css" },
      }),
    });
    await expect(readManifest(emptyVersion)).rejects.toThrow("'version'");

    const missingUrl = createMockDir({
      "manifest.json": JSON.stringify({ format_version: 0, version: "0.0.0", name: "Test" }),
    });
    await expect(readManifest(missingUrl)).rejects.toThrow("'files'");

    const emptyName = createMockDir({
      "manifest.json": JSON.stringify({
        format_version: 0,
        version: "0.0.0",
        name: "   ",
        files: "style.css",
        rules: { url: ".*", inject: "style.css" },
      }),
    });
    await expect(readManifest(emptyName)).rejects.toThrow("'name'");
  });
});
