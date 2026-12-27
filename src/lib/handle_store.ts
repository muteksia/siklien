const DB_NAME = "folder_handles";
const STORE = "handles";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveHandle(id: string, handle: FileSystemHandle) {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getHandle(
  id: string,
): Promise<FileSystemHandle | undefined> {
  const db = await openDB();
  const handle = await new Promise<FileSystemHandle | undefined>(
    (resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    },
  );
  db.close();
  return handle;
}

export async function deleteHandle(id: string) {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function queryReadPermission(
  handle: FileSystemHandle,
): Promise<PermissionState> {
  return handle.queryPermission({ mode: "read" });
}

export async function requestReadPermission(
  handle: FileSystemHandle,
): Promise<boolean> {
  const opts = { mode: "read" as const };
  try {
    if ((await handle.queryPermission(opts)) === "granted") {
      return true;
    }
    return (await handle.requestPermission(opts)) === "granted";
  } catch {
    // requestPermission throws SecurityError if transient user activation expired.
    return false;
  }
}

export async function getHandleWithReadPermission(
  id: string,
): Promise<FileSystemDirectoryHandle | null> {
  const handle = await getHandle(id);
  if (!handle) return null;

  const granted = await requestReadPermission(handle);
  return granted ? (handle as FileSystemDirectoryHandle) : null;
}
