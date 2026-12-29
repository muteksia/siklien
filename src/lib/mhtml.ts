const CDP_VERSION = "1.3";

function attach(tabId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, CDP_VERSION, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve();
      }
    });
  });
}

function detach(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    chrome.debugger.detach({ tabId }, () => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
}

function send<T>(tabId: number, method: string, params?: object): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, method, params, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(result as T);
      }
    });
  });
}

export async function captureMhtml(tabId: number): Promise<string> {
  try {
    await attach(tabId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Another debugger")) {
      throw new Error(
        "DevTools sedang terbuka di tab ini. Tutup DevTools lalu coba lagi.",
      );
    }
    throw new Error(`Tab ini tidak bisa diakses (${msg}).`);
  }

  try {
    const { data } = await send<{ data: string }>(
      tabId,
      "Page.captureSnapshot",
      {
        format: "mhtml",
      },
    );
    return data;
  } finally {
    await detach(tabId);
  }
}

export function downloadMhtml(data: string, filename: string): void {
  const url = URL.createObjectURL(
    new Blob([data], { type: "multipart/related" }),
  );

  chrome.downloads.download({ url, filename, saveAs: false });

  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
