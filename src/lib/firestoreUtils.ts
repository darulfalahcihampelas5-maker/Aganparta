import { auth } from './firebase';
import { setFirebaseQuotaExhausted } from './supabaseSync';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
    },
    operationType,
    path
  }
  
  const errLower = errInfo.error ? errInfo.error.toLowerCase() : "";
  if (errLower.includes("quota") || errLower.includes("resource-exhausted") || errLower.includes("unavailable") || errLower.includes("exceeded")) {
    setFirebaseQuotaExhausted(true);
    console.warn("Firestore Quota Exceeded:", errInfo.path);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', {
        detail: { message: "Kuota server harian (Firebase) telah habis. Mengalihkan ke mode offline & Supabase." }
      }));
    }
    return;
  }
  console.warn('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Smart TTL Caching Utility (Memory + localStorage + IndexedDB)
 * Eliminates repeated 4MB+ Supabase full-table pulls caused by localStorage's 450KB cap.
 */
interface CacheEntry<T> {
  timestamp: number;
  data: T;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const MAX_LOCAL_CACHE_CHARS = 450_000; // ~900 KB UTF-16 max per localStorage entry
const IDB_DB_NAME = "sipinter_cache_db";
const IDB_STORE_NAME = "kv_cache";

let idbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
            db.createObjectStore(IDB_STORE_NAME);
          }
        } catch {
          // ignore
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function readIdbEntry<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    const db = await openCacheDb();
    if (!db) return null;
    return await new Promise<CacheEntry<T> | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, "readonly");
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => {
          const val = req.result;
          if (val && typeof val === "object" && "timestamp" in val && "data" in val) {
            resolve(val as CacheEntry<T>);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

async function writeIdbEntry<T>(key: string, entry: CacheEntry<T>): Promise<void> {
  try {
    const db = await openCacheDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, "readwrite");
        const store = tx.objectStore(IDB_STORE_NAME);
        store.put(entry, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // ignore IndexedDB write errors
  }
}

async function deleteIdbMatching(predicate: (key: string) => boolean): Promise<void> {
  try {
    const db = await openCacheDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, "readwrite");
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.getAllKeys();
        req.onsuccess = () => {
          const keys = Array.isArray(req.result) ? req.result : [];
          keys.forEach((k) => {
            if (typeof k === "string" && predicate(k)) {
              try {
                store.delete(k);
              } catch {
                // ignore
              }
            }
          });
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // ignore
  }
}

function isEntryValid<T>(entry: CacheEntry<T> | null | undefined, maxAgeMs: number): entry is CacheEntry<T> {
  if (!entry || typeof entry !== "object") return false;
  if (Date.now() - Number(entry.timestamp || 0) >= maxAgeMs) return false;
  if (Array.isArray(entry.data) && entry.data.length === 0) return false;
  return entry.data !== undefined && entry.data !== null;
}

export function getLocalCache<T>(key: string, maxAgeMs: number = 30 * 60 * 1000): T | null {
  try {
    // 1. Check in-memory cache first (handles large collections >450KB instantly)
    const mem = memoryCache.get(key);
    if (isEntryValid<T>(mem, maxAgeMs)) {
      return mem.data;
    }

    // 2. Fallback to localStorage for smaller items
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'timestamp' in parsed && 'data' in parsed) {
      if (Date.now() - parsed.timestamp < maxAgeMs) {
        if (Array.isArray(parsed.data) && parsed.data.length === 0) {
          return null; // Empty array in cache is invalid / stale
        }
        memoryCache.set(key, { timestamp: parsed.timestamp, data: parsed.data });
        return parsed.data as T;
      }
      return null; // expired
    }
    if (Array.isArray(parsed) && parsed.length === 0) {
      return null;
    }
    return parsed as T; // legacy un-timestamped cache
  } catch (e) {
    return null;
  }
}

export async function getPersistentCacheEntry<T>(
  key: string,
  maxAgeMs: number = 30 * 60 * 1000
): Promise<CacheEntry<T> | null> {
  try {
    const mem = memoryCache.get(key);
    if (isEntryValid<T>(mem, maxAgeMs)) {
      return mem;
    }

    if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object" && "timestamp" in parsed && "data" in parsed) {
            const entry: CacheEntry<T> = { timestamp: Number(parsed.timestamp) || 0, data: parsed.data };
            if (isEntryValid(entry, maxAgeMs)) {
              memoryCache.set(key, entry);
              return entry;
            }
          }
        }
      } catch {
        // ignore localStorage parse error
      }
    }

    const idbEntry = await readIdbEntry<T>(key);
    if (isEntryValid<T>(idbEntry, maxAgeMs)) {
      memoryCache.set(key, idbEntry);
      return idbEntry;
    }
    return null;
  } catch {
    return null;
  }
}

export async function getPersistentCache<T>(
  key: string,
  maxAgeMs: number = 30 * 60 * 1000
): Promise<T | null> {
  const entry = await getPersistentCacheEntry<T>(key, maxAgeMs);
  return entry ? entry.data : null;
}

export function pruneStorageForQuota(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith("firestore_") ||
        key.startsWith("firas_cache_") ||
        key.startsWith("firas_student_")
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
  } catch (e) {
    console.warn("Error pruning localStorage:", e);
  }
}

export function setLocalCache<T>(key: string, data: T): void {
  try {
    // Safety guard: Never cache an empty array
    if (Array.isArray(data) && data.length === 0) {
      return;
    }
    const entry: CacheEntry<T> = {
      timestamp: Date.now(),
      data,
    };

    // Always store in memory AND IndexedDB (no 450KB limit, survives reloads!)
    memoryCache.set(key, entry);
    void writeIdbEntry(key, entry);

    if (typeof localStorage === "undefined") return;
    const serialized = JSON.stringify(entry);
    // Keep localStorage lean by storing entries >450KB solely in memory + IndexedDB
    if (serialized.length > MAX_LOCAL_CACHE_CHARS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
      return;
    }
    try {
      localStorage.setItem(key, serialized);
    } catch {
      // Evict stale localStorage keys and retry once (IndexedDB copy remains intact)
      pruneStorageForQuota();
      try {
        localStorage.setItem(key, serialized);
      } catch {
        // Silently skip if localStorage remains tight; IndexedDB holds the cache
      }
    }
  } catch (e) {
    console.warn("Could not save to cache:", e);
  }
}

export async function setPersistentCache<T>(key: string, data: T): Promise<void> {
  if (Array.isArray(data) && data.length === 0) return;
  const entry: CacheEntry<T> = {
    timestamp: Date.now(),
    data,
  };
  memoryCache.set(key, entry);
  await writeIdbEntry(key, entry);
  setLocalCache(key, data);
}

export async function removePersistentCache(key: string): Promise<void> {
  memoryCache.delete(key);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  await deleteIdbMatching((k) => k === key);
}

export function clearStudentCaches(nisn?: string, kelas?: string): void {
  try {
    const matchKey = (key: string) => {
      if (!(key.startsWith("firestore_") || key.startsWith("firas_cache_") || key.startsWith("firas_student_"))) {
        return false;
      }
      if (!nisn && !kelas) return true;
      if (
        key === "firas_cache_motivational_quote" ||
        key === "firas_cache_teacher_profile_settings" ||
        key === "firas_cache_submission_deadline" ||
        key === "firas_cache_kktp" ||
        key === "firas_cache_rubric" ||
        key === "firas_cache_deleted_columns" ||
        key.startsWith("firas_cache_announcements")
      ) {
        return true;
      }
      return key.startsWith("firestore_") || Boolean(nisn && key.includes(nisn)) || Boolean(kelas && key.includes(kelas));
    };

    for (const k of Array.from(memoryCache.keys())) {
      if (matchKey(k)) memoryCache.delete(k);
    }
    void deleteIdbMatching(matchKey);

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && matchKey(key)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (e) {
    console.warn("Error clearing student caches:", e);
  }
}

export function clearTeacherCaches(): void {
  try {
    const matchKey = (key: string) =>
      key.startsWith("firestore_") || key.startsWith("firas_cache_");

    for (const k of Array.from(memoryCache.keys())) {
      if (matchKey(k)) memoryCache.delete(k);
    }
    void deleteIdbMatching(matchKey);

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && matchKey(key)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (e) {
    console.warn("Error clearing teacher caches:", e);
  }
}
