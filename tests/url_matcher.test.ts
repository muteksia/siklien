import { describe, expect, it } from "bun:test";
import {
  compileRegexes,
  isInjectableUrl,
  matchesUrl,
} from "../src/lib/url_matcher";

describe("isInjectableUrl", () => {
  it("allows http, https, and file URLs", () => {
    expect(isInjectableUrl("https://www.google.com/search?q=test")).toBe(true);
    expect(isInjectableUrl("http://localhost:3000/")).toBe(true);
    expect(isInjectableUrl("file:///C:/index.html")).toBe(true);
  });

  it("rejects browser internal, extension, and Chrome Web Store URLs", () => {
    expect(isInjectableUrl("chrome://extensions")).toBe(false);
    expect(isInjectableUrl("chrome-extension://abcdef/options.html")).toBe(false);
    expect(isInjectableUrl("about:blank")).toBe(false);
    expect(isInjectableUrl("https://chromewebstore.google.com/")).toBe(false);
    expect(isInjectableUrl("https://chrome.google.com/webstore/detail/x")).toBe(false);
    expect(isInjectableUrl("not-a-url")).toBe(false);
  });
});

describe("compileRegexes & matchesUrl", () => {
  it("skips invalid regex patterns without throwing", () => {
    const compiled = compileRegexes(["[invalid", "^https://example\\.com"]);
    expect(compiled).toHaveLength(1);
    expect(matchesUrl("https://example.com/page", ["[invalid", "^https://example\\.com"])).toBe(true);
  });
});
