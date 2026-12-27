const DB_NAME = "folder_handles";
const STORE = "handles";

let dbPromise: Promise<IDBDatabase> | null = null;

/** Returns a cached IndexedDB connection, resetting on close or version change. */
function getDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

export async function saveHandle(id: string, handle: FileSystemHandle) {
  const db = await getDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getHandle(
  id: string,
): Promise<FileSystemHandle | undefined> {
  const db = await getDB();
  return new Promise<FileSystemHandle | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Fetches multiple directory handles in a single readonly IndexedDB transaction. */
export async function getHandles(
  ids: string[],
): Promise<Map<string, FileSystemDirectoryHandle>> {
  const handles = new Map<string, FileSystemDirectoryHandle>();
  if (ids.length === 0) return handles;

  const db = await getDB();
  const tx = db.transaction(STORE, "readonly");
  const store = tx.objectStore(STORE);

  const entries = await Promise.all(
    ids.map(
      (id) =>
        new Promise<[string, FileSystemDirectoryHandle | undefined]>(
          (resolve, reject) => {
            const req = store.get(id);
            req.onsuccess = () =>
              resolve([id, req.result as FileSystemDirectoryHandle | undefined]);
            req.onerror = () => reject(req.error);
          },
        ),
    ),
  );

  for (const [id, handle] of entries) {
    if (handle) handles.set(id, handle);
  }

  return handles;
}

export async function deleteHandle(id: string) {
  const db = await getDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
