> This project is still under development.

<p align="center">
  <img src="assets/logo.png" width="128" height="128" alt="Siklien icon">
</p>

<h1 align="center">SiKlien</h1>

<p align="center">
  A Chrome Manifest V3 extension for running local <b>Client-Side Modules</b> (CSS, HTML, and JavaScript) on matching web pages, featuring seamless no-reload <b>Hot Swap</b> dev tools and top-wins module priority ordering.
</p>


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
  "files": ["styles/main.css", "overlay.html", "main.js"],
  "rules": {
    "url": "^https://example\\.com/.*$",
    "inject": ["styles/main.css", "overlay.html", "main.js"]
  }
}
```

- `files` lists every readable file once.
- `rules` optionally accepts one rule or an array of rules.
- `inject` accepts a file path or an array of file paths; array order controls injection order.
- All injected CSS, HTML, and JavaScript files are available to JavaScript through `moduleReadFile(path)`.
- JavaScript modules run in Chrome's `USER_SCRIPT` world inside an async IIFE with `onCleanup(fn)`, `signal` (`AbortSignal`), and `moduleReadFile(path)` available in scope for clean teardown when deactivated or hot-swapped.

## Development & Build

```bash
bun install
bun run check   # Typecheck Svelte + TypeScript
bun run test    # Run unit tests
bun run build   # Build extension to dist/
```

To test in Chrome, open `chrome://extensions`, enable **Developer mode** (and **Allow User Scripts** on the extension details page for JS modules), then click **Load unpacked** and select `dist/`.
