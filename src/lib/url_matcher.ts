const MAX_REGEX_CACHE_SIZE = 200;
const regexCache = new Map<string, RegExp | null>();

/**
 * Returns true only for web/file URLs where extension injection is permitted.
 * Excludes browser internal pages, extension pages (including `options.html`),
 * and the Chrome Web Store.
 */
export function isInjectableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:" &&
      parsed.protocol !== "file:"
    ) {
      return false;
    }

    if (
      parsed.hostname === "chromewebstore.google.com" ||
      (parsed.hostname === "chrome.google.com" &&
        parsed.pathname.startsWith("/webstore"))
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/** Compiles URL regex patterns with bounded caching, skipping invalid patterns. */
export function compileRegexes(patterns: string[]): RegExp[] {
  const regexes: RegExp[] = [];

  for (const pattern of patterns) {
    if (regexCache.has(pattern)) {
      const cached = regexCache.get(pattern);
      if (cached) regexes.push(cached);
      continue;
    }

    if (regexCache.size >= MAX_REGEX_CACHE_SIZE) {
      regexCache.clear();
    }

    try {
      const compiled = new RegExp(pattern);
      regexCache.set(pattern, compiled);
      regexes.push(compiled);
    } catch (err) {
      regexCache.set(pattern, null);
      console.warn("[Client Side Studio] Invalid URL regex:", pattern, err);
    }
  }

  return regexes;
}

export function matchesUrl(url: string, patterns: string[]): boolean {
  if (!isInjectableUrl(url)) return false;
  return compileRegexes(patterns).some((re) => re.test(url));
}
