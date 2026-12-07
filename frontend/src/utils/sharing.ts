import type { PlaceSummary, RouteDetail, RoutePlan } from '../api/types';
import {
  amapMarkerUrl,
  buildRouteExportData,
  buildRouteExportFileName,
  formatRouteExportText,
  routeExportSourceFromDetail,
} from './routeExport';

export function downloadBlob(blob: Blob, fileName: string): void {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyTextToClipboard(content: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(content);
      return true;
    } catch {
      // Fall through to legacy textarea copy fallback
    }
  }

  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = content;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    textarea.remove();
  }
  return copied;
}

export function canNativeShareText(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export function canNativeShareFiles(mimeType: 'image/png' | 'image/jpeg' = 'image/png'): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function' ||
    typeof File === 'undefined'
  ) {
    return false;
  }
  try {
    const ext = mimeType === 'image/jpeg' ? 'jpg' : 'png';
    const probe = new File([new Uint8Array(1)], `route.${ext}`, { type: mimeType });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function shareTextNative(
  title: string,
  content: string,
  fileName: string,
): Promise<string | null> {
  if (canNativeShareText()) {
    try {
      await navigator.share({ title, text: content });
      return '已打开系统分享';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return null;
    }
  }
  const copied = await copyTextToClipboard(content);
  if (copied) return '已复制到剪贴板';
  downloadBlob(new Blob([content], { type: 'text/plain;charset=utf-8' }), fileName);
  return '已保存为文本文件';
}

export async function shareImageFile(
  blob: Blob,
  fileName: string,
  title: string,
): Promise<string | null> {
  const mimeType = blob.type || (fileName.endsWith('.jpg') ? 'image/jpeg' : 'image/png');
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    const file = new File([blob], fileName, { type: mimeType });
    const canShare =
      typeof navigator.canShare === 'function'
        ? (() => {
            try {
              return navigator.canShare({ files: [file] });
            } catch {
              return false;
            }
          })()
        : false;
    if (canShare) {
      try {
        await navigator.share({ title, files: [file] });
        return '已打开系统分享';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return null;
      }
    }
  }
  downloadBlob(blob, fileName);
  return '图片已保存';
}

export function sharePlace(place: PlaceSummary): Promise<string | null> {
  return shareTextNative(
    place.name,
    [place.name, place.address, amapMarkerUrl(place.name, place.amapCoordinate)]
      .filter(Boolean)
      .join('\n'),
    '地点分享.txt',
  );
}

export function shareTrip(trip: RouteDetail, plan?: RoutePlan | null): Promise<string | null> {
  const data = buildRouteExportData(routeExportSourceFromDetail(trip, plan));
  const content = formatRouteExportText(data);
  return shareTextNative(data.title, content, buildRouteExportFileName(data, 'txt'));
}
