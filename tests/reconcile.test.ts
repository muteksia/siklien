import { describe, expect, it } from "bun:test";
import { planLayerUpdate } from "../src/background/reconcile";
import { areBundlesEqual } from "../src/lib/module_utils";

describe("planLayerUpdate", () => {
  it("leaves lower-priority modules untouched when a higher-priority module is added", () => {
    const plan = planLayerUpdate(["bottom"], ["bottom", "top"], () => true);
    expect(plan).toEqual({
      toRemove: [],
      toClearBeforeApply: [],
      toApply: ["top"],
    });
  });

  it("re-applies higher-priority modules when a lower-priority module is added or updated", () => {
    const plan = planLayerUpdate(["top"], ["bottom", "top"], () => true);
    expect(plan).toEqual({
      toRemove: [],
      toClearBeforeApply: ["top"],
      toApply: ["bottom", "top"],
    });
  });

  it("re-stacks modules when priority order changes", () => {
    const plan = planLayerUpdate(["a", "b", "c"], ["a", "c", "b"], () => true);
    expect(plan).toEqual({
      toRemove: [],
      toClearBeforeApply: ["c", "b"],
      toApply: ["c", "b"],
    });
  });

  it("re-applies JS when an accessible CSS file changes", () => {
    const prev = {
      version: "0.0.0",
      files: [
        { path: "script.js", content: "moduleReadFile('style.css')" },
        { path: "style.css", content: "red" },
      ],
      rules: [{ url: ["^https://a\\.com"], inject: ["script.js"] }],
    };
    const next = {
      version: "0.0.1",
      files: [
        { path: "script.js", content: "moduleReadFile('style.css')" },
        { path: "style.css", content: "blue" },
      ],
      rules: [{ url: ["^https://a\\.com"], inject: ["script.js"] }],
    };

    const plan = planLayerUpdate(["module"], ["module"], (id) =>
      areBundlesEqual(prev, next),
    );

    expect(plan).toEqual({
      toRemove: [],
      toClearBeforeApply: ["module"],
      toApply: ["module"],
    });
  });

  it("only removes a deactivated middle module without touching others", () => {
    const plan = planLayerUpdate(["bottom", "mid", "top"], ["bottom", "top"], () => true);
    expect(plan).toEqual({
      toRemove: ["mid"],
      toClearBeforeApply: [],
      toApply: [],
    });
  });
});
