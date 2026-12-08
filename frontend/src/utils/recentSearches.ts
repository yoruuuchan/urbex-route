import type { PlaceStatus } from '../api/types';

export interface RecentPlaceEntry {
  id: string;
  placeId: string;
  name: string;
  subtitle: string;
  category: string | null;
  status: PlaceStatus;
  timestamp: number;
}

const STORAGE_KEY = 'urbex-recent-searches-v1';
const MAX_ENTRIES = 30;

export function loadRecentPlaces(): RecentPlaceEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentPlaceEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.placeId === 'string' &&
        typeof item.name === 'string' &&
        typeof item.timestamp === 'number',
    );
  } catch {
    return [];
  }
}

function saveRecentPlaces(list: RecentPlaceEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
  } catch {
    // ignore storage quota failures
  }
}

export function recordRecentPlace(place: {
  id: string;
  name: string;
  category?: string | null;
  status?: PlaceStatus;
  address?: string | null;
  city?: string | null;
  district?: string | null;
}): RecentPlaceEntry[] {
  const existing = loadRecentPlaces();
  const area = [place.city, place.district].filter(Boolean).join(' ');
  const subtitle = place.address || area || place.category || '收藏地点';
  const nextEntry: RecentPlaceEntry = {
    id: `recent-${place.id}`,
    placeId: place.id,
    name: place.name,
    subtitle,
    category: place.category ?? null,
    status: place.status ?? 'want_to_go',
    timestamp: Date.now(),
  };
  const deduped = [nextEntry, ...existing.filter((item) => item.placeId !== place.id)].slice(
    0,
    MAX_ENTRIES,
  );
  saveRecentPlaces(deduped);
  return deduped;
}

export function removeRecentPlace(id: string): RecentPlaceEntry[] {
  const next = loadRecentPlaces().filter((item) => item.id !== id && item.placeId !== id);
  saveRecentPlaces(next);
  return next;
}

export function isTodayTimestamp(timestamp: number): boolean {
  const d = new Date(timestamp);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function clearRecentByScope(scope: 'today' | 'earlier' | 'all'): RecentPlaceEntry[] {
  const existing = loadRecentPlaces();
  const next =
    scope === 'all'
      ? []
      : existing.filter((item) =>
          scope === 'today' ? !isTodayTimestamp(item.timestamp) : isTodayTimestamp(item.timestamp),
        );
  saveRecentPlaces(next);
  return next;
}
