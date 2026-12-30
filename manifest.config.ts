import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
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
    "userScripts",
    "downloads",
    "debugger",
    "offscreen",
  ],
  host_permissions: ["<all_urls>"],
});
