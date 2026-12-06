import { openDB, type IDBPDatabase } from "idb";
import type { AppSettings, AttemptRecord } from "../types";

const DB_NAME = "toefl-pwa-db";
const DB_VERSION = 1;
const SETTINGS_KEY = "toefl_pwa_settings_v1";

interface ToeflDb {
  attempts: {
    key: string;
    value: AttemptRecord;
    indexes: { "by-date": string };
  };
  recordings: {
    key: string;
    value: { id: string; blob: Blob; createdAt: string };
  };
}

let dbPromise: Promise<IDBPDatabase<ToeflDb>> | null = null;

function getDb(): Promise<IDBPDatabase<ToeflDb>> {
  if (!dbPromise) {
    dbPromise = openDB<ToeflDb>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("attempts")) {
          const store = db.createObjectStore("attempts", { keyPath: "id" });
          store.createIndex("by-date", "createdAt");
        }
        if (!db.objectStoreNames.contains("recordings")) {
          db.createObjectStore("recordings", { keyPath: "id" });
        }
      },
    });
  }
  return dbPromise;
}

export function loadSettings(): AppSettings {
  const defaults: AppSettings = {
    workerUrl: "",
    accessPin: "",
    targetBand: 5.0,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function saveAttempt(attempt: AttemptRecord): Promise<void> {
  const db = await getDb();
  await db.put("attempts", attempt);
}

export async function listAttempts(): Promise<AttemptRecord[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("attempts", "by-date");
  return all.reverse();
}

export async function clearAttempts(): Promise<void> {
  const db = await getDb();
  await db.clear("attempts");
  await db.clear("recordings");
}

export async function saveRecording(id: string, blob: Blob): Promise<void> {
  const db = await getDb();
  await db.put("recordings", { id, blob, createdAt: new Date().toISOString() });
}
