import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "Client Side Studio",
  version: "0.0.0",
  description: "No description.",
  background: {
    service_worker: "src/background.ts",
    type: "module",
  },
  action: {
    default_popup: "popup.html",
    default_title: "Click to open",
  },
  options_page: "options.html",
  permissions: ["storage", "scripting", "tabs", "userScripts"],
  host_permissions: ["<all_urls>"],
});
