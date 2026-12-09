import { useCallback, useEffect, useState } from 'react';

const AVATAR_KEY = 'urbex-user-avatar-v1';
const PINNED_KEY = 'urbex-pinned-places-v1';
const SAVED_ORDER_KEY = 'urbex-saved-places-order-v1';
const PROFILE_EVENT = 'urbex-user-profile-changed';

function emitChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROFILE_EVENT));
  }
}

export function loadCustomAvatar(): string | null {
  try {
    const raw = localStorage.getItem(AVATAR_KEY);
    return raw && raw.startsWith('data:image/') ? raw : null;
  } catch {
    return null;
  }
}

export async function saveCustomAvatarFromFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取所选头像图片'));
      el.src = objectUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持裁剪头像');

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const crop = Math.min(srcW, srcH);
    const sx = (srcW - crop) / 2;
    const sy = (srcH - crop) / 2;
    ctx.drawImage(img, sx, sy, crop, crop, 0, 0, size, size);

    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    }
    localStorage.setItem(AVATAR_KEY, dataUrl);
    emitChange();
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function clearCustomAvatar(): void {
  try {
    localStorage.removeItem(AVATAR_KEY);
  } catch {
    // ignore
  }
  emitChange();
}

function loadStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
    return result;
  } catch {
    return [];
  }
}

function saveStringArray(key: string, ids: string[]): string[] {
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const id of ids) {
    if (typeof id === 'string' && !seen.has(id)) {
      seen.add(id);
      deduped.push(id);
    }
  }
  try {
    localStorage.setItem(key, JSON.stringify(deduped));
  } catch {
    // ignore storage quota failure
  }
  emitChange();
  return deduped;
}

export function loadPinnedPlaceIds(): string[] {
  return loadStringArray(PINNED_KEY);
}

export function savePinnedPlaceIds(ids: string[]): string[] {
  return saveStringArray(PINNED_KEY, ids);
}

export function togglePinnedPlaceId(placeId: string): { ids: string[]; pinned: boolean } {
  const current = loadPinnedPlaceIds();
  const exists = current.includes(placeId);
  const next = exists
    ? current.filter((id) => id !== placeId)
    : [placeId, ...current];
  return { ids: savePinnedPlaceIds(next), pinned: !exists };
}

export function addPinnedPlaceIds(placeIds: string[]): { ids: string[]; added: number } {
  const current = loadPinnedPlaceIds();
  if (placeIds.length === 0) return { ids: current, added: 0 };
  const existing = new Set(current);
  const toAdd: string[] = [];
  for (const id of placeIds) {
    if (!existing.has(id)) {
      existing.add(id);
      toAdd.push(id);
    }
  }
  if (toAdd.length === 0) return { ids: current, added: 0 };
  return { ids: savePinnedPlaceIds([...toAdd, ...current]), added: toAdd.length };
}

export function removePinnedPlaceIds(placeIds: string[]): string[] {
  if (placeIds.length === 0) return loadPinnedPlaceIds();
  const removeSet = new Set(placeIds);
  const next = loadPinnedPlaceIds().filter((id) => !removeSet.has(id));
  return savePinnedPlaceIds(next);
}

export function loadSavedPlaceOrder(): string[] {
  return loadStringArray(SAVED_ORDER_KEY);
}

export function saveSavedPlaceOrder(ids: string[]): string[] {
  return saveStringArray(SAVED_ORDER_KEY, ids);
}

export function useUserProfile() {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() => loadCustomAvatar());
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedPlaceIds());
  const [savedOrderIds, setSavedOrderIds] = useState<string[]>(() => loadSavedPlaceOrder());

  useEffect(() => {
    const sync = () => {
      setAvatarUrl(loadCustomAvatar());
      setPinnedIds(loadPinnedPlaceIds());
      setSavedOrderIds(loadSavedPlaceOrder());
    };
    window.addEventListener(PROFILE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(PROFILE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const uploadAvatar = useCallback(async (file: File) => {
    const next = await saveCustomAvatarFromFile(file);
    setAvatarUrl(next);
    return next;
  }, []);

  const resetAvatar = useCallback(() => {
    clearCustomAvatar();
    setAvatarUrl(null);
  }, []);

  const togglePin = useCallback((placeId: string) => {
    const result = togglePinnedPlaceId(placeId);
    setPinnedIds(result.ids);
    return result.pinned;
  }, []);

  const setPinnedOrder = useCallback((ids: string[]) => {
    const saved = savePinnedPlaceIds(ids);
    setPinnedIds(saved);
    return saved;
  }, []);

  const addPinnedMany = useCallback((ids: string[]) => {
    const result = addPinnedPlaceIds(ids);
    setPinnedIds(result.ids);
    return result.added;
  }, []);

  const removePinnedMany = useCallback((ids: string[]) => {
    const saved = removePinnedPlaceIds(ids);
    setPinnedIds(saved);
    return saved;
  }, []);

  const setSavedOrder = useCallback((ids: string[]) => {
    const saved = saveSavedPlaceOrder(ids);
    setSavedOrderIds(saved);
    return saved;
  }, []);

  return {
    avatarUrl,
    pinnedIds,
    savedOrderIds,
    uploadAvatar,
    resetAvatar,
    togglePin,
    setPinnedOrder,
    addPinnedMany,
    removePinnedMany,
    setSavedOrder,
  };
}
