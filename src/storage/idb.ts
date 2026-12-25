import type { Entry, Settings } from "../domain/types";

export const DB_NAME = "english-diary-coach";
export const DB_VERSION = 1;
export const ENTRIES_STORE = "entries";
export const SETTINGS_STORE = "settings";
export const SETTINGS_KEY = "app";

let dbPromise: Promise<IDBDatabase> | null = null;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB 요청에 실패했어요."));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB 저장에 실패했어요."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB 저장이 취소됐어요."));
  });
}

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      dbPromise = null;
      reject(new Error("이 브라우저에서는 저장소(IndexedDB)를 쓸 수 없어요."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ENTRIES_STORE)) {
        const store = db.createObjectStore(ENTRIES_STORE, { keyPath: "id" });
        store.createIndex("date", "date", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      } else {
        const store = request.transaction?.objectStore(ENTRIES_STORE);
        if (store && !store.indexNames.contains("date")) {
          store.createIndex("date", "date", { unique: false });
        }
        if (store && !store.indexNames.contains("updatedAt")) {
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
      }
      if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
        db.createObjectStore(SETTINGS_STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("IndexedDB를 열지 못했어요."));
    };
    request.onblocked = () => {
      // 다른 탭이 새 버전을 막고 있는 경우
    };
  });
  return dbPromise;
}

function sortEntries(entries: Entry[]): Entry[] {
  return entries.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.updatedAt - a.updatedAt ||
      b.createdAt - a.createdAt,
  );
}

export async function getAllEntries(): Promise<Entry[]> {
  const db = await openDB();
  const tx = db.transaction(ENTRIES_STORE, "readonly");
  const all = await requestToPromise(tx.objectStore(ENTRIES_STORE).getAll() as IDBRequest<Entry[]>);
  return sortEntries(all);
}

export async function getEntry(id: string): Promise<Entry | undefined> {
  const db = await openDB();
  const tx = db.transaction(ENTRIES_STORE, "readonly");
  return requestToPromise(tx.objectStore(ENTRIES_STORE).get(id) as IDBRequest<Entry | undefined>);
}

export async function countEntries(): Promise<number> {
  const db = await openDB();
  const tx = db.transaction(ENTRIES_STORE, "readonly");
  return requestToPromise(tx.objectStore(ENTRIES_STORE).count());
}

export async function putEntry(entry: Entry): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(ENTRIES_STORE, "readwrite");
  tx.objectStore(ENTRIES_STORE).put(entry);
  await transactionDone(tx);
}

export async function putEntries(entries: readonly Entry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await openDB();
  const tx = db.transaction(ENTRIES_STORE, "readwrite");
  const store = tx.objectStore(ENTRIES_STORE);
  for (const entry of entries) store.put(entry);
  await transactionDone(tx);
}

export async function deleteEntry(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(ENTRIES_STORE, "readwrite");
  tx.objectStore(ENTRIES_STORE).delete(id);
  await transactionDone(tx);
}

export async function deleteEntries(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDB();
  const tx = db.transaction(ENTRIES_STORE, "readwrite");
  const store = tx.objectStore(ENTRIES_STORE);
  for (const id of ids) store.delete(id);
  await transactionDone(tx);
}

export async function getSettings(): Promise<Settings | null> {
  const db = await openDB();
  const tx = db.transaction(SETTINGS_STORE, "readonly");
  const value = await requestToPromise(
    tx.objectStore(SETTINGS_STORE).get(SETTINGS_KEY) as IDBRequest<Settings | undefined>,
  );
  return value ?? null;
}

export async function saveSettings(settings: Settings): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(SETTINGS_STORE, "readwrite");
  tx.objectStore(SETTINGS_STORE).put(settings, SETTINGS_KEY);
  await transactionDone(tx);
}

/** 일기·설정 모두 삭제 (IndexedDB만; API 키·초안 등은 호출부에서 처리) */
export async function clearIndexedDbData(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([ENTRIES_STORE, SETTINGS_STORE], "readwrite");
  tx.objectStore(ENTRIES_STORE).clear();
  tx.objectStore(SETTINGS_STORE).clear();
  await transactionDone(tx);
}

/** 테스트에서 연결을 초기화할 때 사용 */
export function closeDB(): void {
  if (dbPromise) {
    dbPromise.then((db) => db.close()).catch(() => undefined);
    dbPromise = null;
  }
}
