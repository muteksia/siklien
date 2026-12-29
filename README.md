# SiKlien

> This project is still under development.

A Chrome Manifest V3 extension for running local **Client-Side Modules** (CSS, HTML, and JavaScript) on matching web pages, featuring seamless no-reload **Hot Swap** dev tools and top-wins module priority ordering.

## Architecture

- **`src/popup/` (`PopUp.svelte`, `ModuleRow.svelte`)**: Manages local module folders, activation toggles, search filtering, and drag-and-drop priority ordering (`0` = highest priority).
- **`src/options/` (`Options.svelte`)**: Hosts the **Hot Swap** dev tools UI and per-module File System Access permissions.
- **`src/background/` (`injectors.ts`, `reconcile.ts`) & `src/background.ts`**: Service worker that reconciles active modules from bottom to top without reloading tabs.
- **`src/lib/`**: Shared storage helpers (`storage.ts`, `applied_store.ts`, `handle_store.ts`), manifest/bundle utilities (`module_utils.ts`), URL matching (`url_matcher.ts`), and the Hot Swap file poller (`hot_swap.ts`).

## Module Format (`manifest.json`)

Place a `manifest.json` file at the root of your client-side module folder:

```json
{
  "format_version": 0,
  "name": "Example Module",
  "url": "^https://example\\.com/.*$",
  "css": "styles/main.css",
  "html": "overlay.html",
  "js": "main.js"
}
```

- `url`, `css`, `html`, and `js` accept either a single string or an array of strings.
- JavaScript modules run in Chrome's `USER_SCRIPT` world inside an async IIFE with `onCleanup(fn)` and `signal` (`AbortSignal`) available in scope for clean teardown when deactivated or hot-swapped.

## Development & Build

```bash
bun install
bun run check   # Typecheck Svelte + TypeScript
bun run test    # Run unit tests
bun run build   # Build extension to dist/
```

To test in Chrome, open `chrome://extensions`, enable **Developer mode** (and **Allow User Scripts** on the extension details page for JS modules), then click **Load unpacked** and select `dist/`.
