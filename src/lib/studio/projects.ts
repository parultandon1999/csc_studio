/**
 * Multi-customer saved project slots stored in IndexedDB (`csc-studio-projects`).
 * Lets CSC operators pause one customer, serve another urgent order, and switch back.
 */

import type { Snapshot } from "./types";

export interface SavedProject {
  id: string;
  name: string;
  updatedAt: number;
  layerCount: number;
  tileCount: number;
  presetId: string;
  snapshot: Snapshot;
}

const DB_NAME = "csc-studio-projects";
const DB_VERSION = 1;
const STORE = "projects";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open projects DB"));
  });
}

export async function listProjects(): Promise<SavedProject[]> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return [];
  try {
    const db = await openDb();
    const rows = await new Promise<SavedProject[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as SavedProject[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveProject(name: string, snapshot: Snapshot, existingId?: string): Promise<SavedProject> {
  const project: SavedProject = {
    id: existingId ?? `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || "Untitled Job",
    updatedAt: Date.now(),
    layerCount: snapshot.layers.length,
    tileCount: snapshot.printTiles.length,
    presetId: snapshot.presetId,
    snapshot,
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return project;
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
