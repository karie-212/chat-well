import { useSyncExternalStore } from "react";

const STORAGE_KEY = "chatwell:drafts";
const listeners = new Set<() => void>();

let cachedMap: Record<string, string> | null = null;
let cachedDraftIds: ReadonlySet<string> = new Set();

function loadMap(): Record<string, string> {
  if (cachedMap !== null) return cachedMap;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        cachedMap = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "string" && v.trim().length > 0) {
            cachedMap[k] = v;
          }
        }
        rebuildSnapshot();
        return cachedMap;
      }
    }
  } catch {
    // ignore storage errors
  }
  cachedMap = {};
  rebuildSnapshot();
  return cachedMap;
}

function rebuildSnapshot() {
  cachedDraftIds = new Set(
    Object.entries(cachedMap ?? {})
      .filter(([, value]) => value.trim().length > 0)
      .map(([key]) => key),
  );
}

function persistAndNotify() {
  rebuildSnapshot();
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedMap ?? {}));
  } catch {
    // ignore quota errors
  }
  for (const listener of listeners) {
    listener();
  }
}

export function getChannelDraft(channelId: string): string {
  return loadMap()[channelId] ?? "";
}

export function saveChannelDraft(channelId: string, text: string): void {
  const map = loadMap();
  const prev = map[channelId] ?? "";
  if (text.trim().length === 0) {
    if (!(channelId in map)) return;
    delete map[channelId];
    persistAndNotify();
    return;
  }
  if (prev === text) return;
  map[channelId] = text;
  persistAndNotify();
}

export function clearChannelDraft(channelId: string): void {
  const map = loadMap();
  if (!(channelId in map)) return;
  delete map[channelId];
  persistAndNotify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDraftChannelIds(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => {
      loadMap();
      return cachedDraftIds;
    },
    () => cachedDraftIds,
  );
}
