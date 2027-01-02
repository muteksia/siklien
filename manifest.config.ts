import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  icons: {
    16: "icons/icon16.png",
    32: "icons/icon32.png",
    48: "icons/icon48.png",
    128: "icons/icon128.png",
  },
  name: "SiKlien",
  version: "0.0.0",
  description:
    "Client-side module manager with seamless Hot Swap for local CSS, HTML, and JavaScript modules.",
  background: {
    service_worker: "src/background.ts",
    type: "module",
  },
  action: {
    default_popup: "popup.html",
    default_title: "SiKlien",
  },
  options_page: "options.html",
  commands: {
    capture_snapshot: {
      suggested_key: {
        default: "Alt+S",
        mac: "Alt+S",
      },
      description: "Capture snapshot as MHTML",
    },
  },
  permissions: [
    "storage",
    "scripting",
    "tabs",
    "webNavigation",
    "userScripts",
    "downloads",
    "debugger",
    "offscreen",
  ],
  host_permissions: ["<all_urls>"],
});
