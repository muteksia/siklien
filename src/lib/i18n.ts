export type LanguagePreference = "browser" | "en" | "id";
export type ResolvedLanguage = "en" | "id";

export interface ResolvedLocale {
  language: ResolvedLanguage;
  fallbackToEnglish: boolean;
}

const translations = {
  en: {
    browserLanguage: "Browser language",
    english: "English",
    indonesian: "Bahasa Indonesia",
    language: "Language",
    languageFallback: "Your browser language is not available. English is being used, while Browser language remains selected.",
    options: "Options",
    general: "General",
    developer: "Developer",
    optionsSections: "Options sections",
    appearance: "Appearance",
    appearanceDescription: "Choose a theme or follow your operating system.",
    theme: "Theme",
    system: "System",
    light: "Light",
    dark: "Dark",
    developerMode: "Developer Mode",
    developerModeDescription: "Enable Hot Swap and page snapshots.",
    on: "On",
    off: "Off",
    about: "About",
    aboutDescription: "Manage local client-side modules from the SiKlien popup.",
    version: "Version",
    organization: "Organization",
    source: "Source",
    githubRepo: "Github repo",
    reportBug: "Report a bug",
    openIssue: "Open an issue",
    developerTools: "Developer tools",
    developerToolsDescription: "Tools for developing local client-side modules.",
    changeShortcut: "Change shortcut",
    shortcut: "Shortcut",
    notSet: "Not set",
    captureSnapshot: "Capture snapshot as MHTML",
    hotSwap: "Hot Swap",
    hotSwapDescription: "Apply changes from a module folder without reloading the page.",
    where: "Where",
    whereDescription: "Open the SiKlien popup. Hot Swap appears beside each active module.",
    howToUse: "How to use",
    howToUseDescription: "Enable Developer Mode, activate the module, then select its Hot Swap icon. The popup footer shows how many modules are watching.",
    rules: "Rules",
    rulesDescription: "Inactive modules cannot be watched. Folder read permission is required, and only a running watcher is counted as active.",
    runtime: "Runtime",
    runtimeDescription: "Hot Swap runs in the background without an extra tab. It stops when Developer Mode or module watching is turned off.",
    addModule: "Add module",
    searchModules: "Search modules",
    searchModulesPlaceholder: "Search modules...",
    noModulesYet: "No modules yet",
    addModuleFolderHint: "Click + to add a module folder",
    noModulesFound: "No modules found",
    moduleCount: "{count} modules",
    activeCount: "{count} active",
    watchingCount: "{count} watching",
    aboutCredits: "About and credits",
    browserUnsupported: "This browser does not support module selection.",
    failedOpenFolder: "Failed to open module folder.",
    duplicateModule: "This module is already in the list.",
    accessDenied: "Access permission to the module is denied.",
    failedLoadFiles: "Failed to load module files.",
    hotSwapPermission: "Read permission is required to enable Hot Swap for this module.",
    reorderModule: "Reorder {name}, use arrow keys to move",
    reorderTitle: "Drag to reorder; use arrow keys to move",
    activateModule: "Activate {name}",
    deactivateModule: "Deactivate {name}",
    changingHotSwap: "Changing Hot Swap for {name}",
    disableHotSwap: "Disable Hot Swap for {name}",
    enableHotSwap: "Enable Hot Swap for {name}",
    disableHotSwapTitle: "Disable Hot Swap",
    enableHotSwapTitle: "Enable Hot Swap",
    removeModule: "Remove {name}",
  },
  id: {
    browserLanguage: "Bahasa browser",
    english: "Bahasa Inggris",
    indonesian: "Bahasa Indonesia",
    language: "Bahasa",
    languageFallback: "Bahasa browser Anda belum tersedia. Bahasa Inggris sedang digunakan, sementara Bahasa browser tetap dipilih.",
    options: "Opsi",
    general: "Umum",
    developer: "Pengembang",
    optionsSections: "Bagian opsi",
    appearance: "Tampilan",
    appearanceDescription: "Pilih tema atau ikuti sistem operasi Anda.",
    theme: "Tema",
    system: "Sistem",
    light: "Terang",
    dark: "Gelap",
    developerMode: "Mode Pengembang",
    developerModeDescription: "Aktifkan Hot Swap dan tangkapan halaman.",
    on: "Aktif",
    off: "Nonaktif",
    about: "Tentang",
    aboutDescription: "Kelola modul klien lokal dari popup SiKlien.",
    version: "Versi",
    organization: "Organisasi",
    source: "Sumber",
    githubRepo: "Repositori Github",
    reportBug: "Laporkan bug",
    openIssue: "Buka laporan",
    developerTools: "Alat pengembang",
    developerToolsDescription: "Alat untuk mengembangkan modul klien lokal.",
    changeShortcut: "Ubah pintasan",
    shortcut: "Pintasan",
    notSet: "Belum diatur",
    captureSnapshot: "Tangkap halaman sebagai MHTML",
    hotSwap: "Hot Swap",
    hotSwapDescription: "Terapkan perubahan dari folder modul tanpa memuat ulang halaman.",
    where: "Lokasi",
    whereDescription: "Buka popup SiKlien. Hot Swap muncul di samping setiap modul aktif.",
    howToUse: "Cara pakai",
    howToUseDescription: "Aktifkan Mode Pengembang, aktifkan modul, lalu pilih ikon Hot Swap. Bagian bawah popup menunjukkan jumlah modul yang dipantau.",
    rules: "Aturan",
    rulesDescription: "Modul nonaktif tidak dapat dipantau. Izin membaca folder diperlukan, dan hanya pemantau yang aktif yang dihitung.",
    runtime: "Runtime",
    runtimeDescription: "Hot Swap berjalan di latar belakang tanpa tab tambahan. Pemantauan berhenti saat Mode Pengembang atau pemantauan modul dimatikan.",
    addModule: "Tambah modul",
    searchModules: "Cari modul",
    searchModulesPlaceholder: "Cari modul...",
    noModulesYet: "Belum ada modul",
    addModuleFolderHint: "Klik + untuk menambah folder modul",
    noModulesFound: "Modul tidak ditemukan",
    moduleCount: "{count} modul",
    activeCount: "{count} aktif",
    watchingCount: "{count} memantau",
    aboutCredits: "Tentang dan kredit",
    browserUnsupported: "Browser ini tidak mendukung pemilihan modul.",
    failedOpenFolder: "Gagal membuka folder modul.",
    duplicateModule: "Modul ini sudah ada dalam daftar.",
    accessDenied: "Izin akses ke modul ditolak.",
    failedLoadFiles: "Gagal memuat file modul.",
    hotSwapPermission: "Izin membaca diperlukan untuk mengaktifkan Hot Swap pada modul ini.",
    reorderModule: "Atur urutan {name}, gunakan tombol panah untuk memindahkan",
    reorderTitle: "Seret untuk mengatur urutan; gunakan tombol panah untuk memindahkan",
    activateModule: "Aktifkan {name}",
    deactivateModule: "Nonaktifkan {name}",
    changingHotSwap: "Mengubah Hot Swap untuk {name}",
    disableHotSwap: "Nonaktifkan Hot Swap untuk {name}",
    enableHotSwap: "Aktifkan Hot Swap untuk {name}",
    disableHotSwapTitle: "Nonaktifkan Hot Swap",
    enableHotSwapTitle: "Aktifkan Hot Swap",
    removeModule: "Hapus {name}",
  },
} as const;

export type TranslationKey = keyof typeof translations.en;

export function normalizeLocale(locale: string | undefined): string {
  return (locale ?? "").trim().toLowerCase().split("-")[0];
}

export function resolveLocale(
  preference: LanguagePreference,
  browserLocale: string | undefined,
): ResolvedLocale {
  if (preference === "en") return { language: "en", fallbackToEnglish: false };
  if (preference === "id") return { language: "id", fallbackToEnglish: false };

  const primary = normalizeLocale(browserLocale);
  if (primary === "id") return { language: "id", fallbackToEnglish: false };
  if (primary === "en") return { language: "en", fallbackToEnglish: false };
  return { language: "en", fallbackToEnglish: true };
}

export function getBrowserLocale(): string {
  if (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage) {
    return chrome.i18n.getUILanguage();
  }
  return typeof navigator !== "undefined" ? navigator.language : "en";
}

export function translate(
  language: ResolvedLanguage,
  key: TranslationKey,
  values?: Record<string, string | number>,
): string {
  const languageText = (translations[language] as Partial<Record<TranslationKey, string>>)[key];
  const englishText = translations.en[key];
  let text = languageText ?? englishText ?? key;
  for (const [name, value] of Object.entries(values ?? {})) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}
