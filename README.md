<p align="center">
  <img src="assets/logo.png" width="128" height="128" alt="SiKlien icon">
</p>

<h1 align="center">SiKlien</h1>

<p align="center">
  Run local client-side modules (CSS, HTML, and JavaScript) on matching web pages, with no-reload Hot Swap in Developer Mode.
</p>

> **Status:** Under active development.

## Features

- Inject local CSS, HTML, and JavaScript modules into pages that match URL rules
- Turn modules on or off, and set priority by drag and drop or arrow keys (top = highest priority)
- Search modules by name in the popup
- **Developer Mode:** Hot Swap for live file updates, and MHTML page snapshots with `Alt+S`
- Light, dark, or system theme
- English and Indonesian UI, with browser language selected by default
- Module folders are read through the File System Access API, with per-folder read permission

## Requirements

- A Chromium-based browser with Manifest V3 support, such as Microsoft Edge or Google Chrome
- [Bun](https://bun.sh)

## Getting Started

```bash
bun install
bun run build
```

1. Open the extensions page of your Chromium-based browser (for example, `edge://extensions` in Microsoft Edge).
2. Enable **Developer mode**.
3. On the extension details page, enable **Allow User Scripts**. This is required for JavaScript modules.
4. Click **Load unpacked** and select the `dist/` folder.

To add a module, click **+** in the popup and choose the folder that contains `manifest.json`. Then turn the module on with its checkbox.

## Language

SiKlien supports English and Indonesian. In Options, choose **Browser language**, **English**, or **Bahasa Indonesia**. Browser language is selected by default and follows the browser's UI language when it is English or Indonesian. If that language is not available, SiKlien displays English and shows a notice in Options; the preference remains **Browser language**. The browser language is checked again when the popup or Options page opens, becomes visible, or regains focus. Choosing English or Bahasa Indonesia manually keeps that language regardless of the browser language.

## Contributing Translations

SiKlien locale files are JSON documents in `src/locales/`:

- `src/locales/en.json` is the English template.
- `src/locales/id.json` is the Indonesian translation.
- `src/locales/types.ts` describes every required translation key.

To add or update a language:

1. Copy `src/locales/en.json` to `src/locales/<locale>.json`, for example `src/locales/fr.json`.
2. Keep every key unchanged and translate only each string value.
3. Keep placeholders such as `{count}` and `{name}` unchanged. Their names are used by the application.
4. Do not translate module names, URLs, file paths, or other user-provided values.
5. Register the locale in `src/lib/i18n.ts` and add it to the Options language selector.
6. Run `bun run test`, `bun run check`, and `bun run build`.

The i18n tests verify that locale JSON files contain the same keys and placeholders as English. Empty values are not allowed.

## Developer Mode

Turn on **Developer Mode** in the Options page (General tab). This adds a Developer tab.

- **Hot Swap:** select the Hot Swap icon beside an active module. The watcher checks the module folder every 500 ms and applies changes after a 200 ms debounce, without reloading tabs. It runs in an offscreen document and stops when Developer Mode is turned off, the module is deactivated, or folder read permission is lost.
- **Snapshot:** press `Alt+S` to save the active tab as an `.mhtml` file. Snapshots use the browser debugger API, so close DevTools on that tab first. To change the shortcut, open the shortcuts page of your browser (for example, `edge://extensions/shortcuts` in Microsoft Edge).

## Scripts

| Command | Description |
| --- | --- |
| `bun run dev` | Start the Vite dev server |
| `bun run build` | Build the extension to `dist/` |
| `bun run preview` | Preview the production build |
| `bun run check` | Typecheck Svelte and TypeScript |
| `bun run test` | Run unit tests |

## Project Structure

- `src/popup/`: popup UI for the module list, toggles, search, priority ordering, and Hot Swap controls
- `src/options/`: options page for theme, Developer Mode, and Hot Swap help
- `src/background.ts` and `src/background/`: service worker. `reconcile.ts` plans per-tab updates, and `injectors.ts` applies CSS, HTML, and JavaScript
- `src/offscreen.ts`: offscreen document that runs the Hot Swap watchers
- `src/lib/`: storage, folder handles (IndexedDB), manifest validation, URL matching, Hot Swap poller, MHTML capture, and theme helpers
- `examples/modules/`: sample modules. `ytc-custom-css` and `ytl-video-chat-only` are git submodules, so run `git submodule update --init` to fetch them
- `tests/`: unit tests

## Module Format

Place a `manifest.json` at the root of your module folder:

```json
{
  "format_version": 0,
  "name": "Example Module",
  "version": "1.0.0",
  "files": ["styles/main.css", "chat.css", "overlay.html", "main.js"],
  "rules": {
    "url": "^https://example\\.com/watch\\?.*$",
    "inject": ["styles/main.css", "overlay.html", "main.js"],
    "iframe": [
      {
        "url": "^https://example\\.com/live_chat\\?.*$",
        "selector": ["#chatframe", "iframe.chat-frame"],
        "inject": "chat.css"
      }
    ]
  }
}
```

- `format_version` must be `0`.
- `name` must be a non-empty string.
- `version` must be a non-empty string, for example `1.0.0`.
- `files` lists every file the module uses, once each. Paths cannot contain `..`.
- `rules` accepts one rule or an array of rules.
- `rules.url` is a regular expression, or an array of them, matched against the full page URL.
- `inject` accepts a file path or an array of paths. Every path must also appear in `files`. Array order sets injection order.
- `rules.iframe` accepts one iframe rule or an array of iframe rules. It targets a frame when a parent-page rule matches.
- Iframe rules may use `url`, `selector`, or both. `url` matches the iframe document URL, while `selector` matches the iframe element in the parent document. DOM IDs can use CSS selector form, such as `#chatframe`.
- Arrays and separate iframe entries use OR semantics. `url` and `selector` in the same entry use AND semantics.
- Each iframe entry requires `inject`. It accepts a file path or array of paths, and every path must exist in `files`.
- Iframe injections wait for the frame document to finish loading and are reapplied after iframe navigation or reload. Matched CSS, HTML, or JavaScript is removed when the module or frame match is removed.
- File type is set by extension. `.css` files are inserted as stylesheets, `.html` files are appended to the document body, and `.js` files run as scripts. Top-level rules target the parent page; nested iframe rules target the matched frame.
- Modules run only on `http://`, `https://`, and `file://` pages. Browser internal pages, extension pages, and browser extension stores are never injected.
- JavaScript modules run in the browser's `USER_SCRIPT` world inside an async function. They receive `onCleanup(fn)`, `signal` (`AbortSignal`), and `moduleReadFile(path)`. Use `onCleanup` and `signal` for teardown when a module is deactivated or hot-swapped.
- Modules are applied bottom to top, so the module at the top of the list wins in CSS cascade and DOM order.

## License

Copyright (c) 2026 Tekaja. All Rights Reserved.

No part of this source code or application may be reproduced, distributed, or transmitted in any form without prior written permission from the author. See [LICENSE](LICENSE).
