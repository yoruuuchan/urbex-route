import { useCallback, useEffect, useState } from 'react';

const AVATAR_KEY = 'urbex-user-avatar-v1';
const PINNED_KEY = 'urbex-pinned-places-v1';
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

export function loadPinnedPlaceIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

export function togglePinnedPlaceId(placeId: string): { ids: string[]; pinned: boolean } {
  const current = loadPinnedPlaceIds();
  const exists = current.includes(placeId);
  const next = exists
    ? current.filter((id) => id !== placeId)
    : [placeId, ...current].slice(0, 12);
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  emitChange();
  return { ids: next, pinned: !exists };
}

export function useUserProfile() {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() => loadCustomAvatar());
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedPlaceIds());

  useEffect(() => {
    const sync = () => {
      setAvatarUrl(loadCustomAvatar());
      setPinnedIds(loadPinnedPlaceIds());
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

  return { avatarUrl, pinnedIds, uploadAvatar, resetAvatar, togglePin };
}
