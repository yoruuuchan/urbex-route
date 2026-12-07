import type { PlaceStatus } from '../../api/types';

export type MarkerIconKey =
  | 'factory'
  | 'building'
  | 'trees'
  | 'mountain'
  | 'camera'
  | 'landmark'
  | 'frame'
  | 'store'
  | 'map-pin';

export interface MarkerVisual {
  iconKey: MarkerIconKey;
  color: string;
  softBg: string;
  svgPath: string;
}

const SVG_PATHS: Record<MarkerIconKey, string> = {
  factory:
    '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M17 18h1"/><path d="M12 18h1"/><path d="M7 18h1"/>',
  building:
    '<rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>',
  trees:
    '<path d="m10 10-3 5h6l-3-5Z"/><path d="m10 15-4 5h8l-4-5Z"/><path d="M10 20v2"/><path d="m17 12-2.5 4h5L17 12Z"/><path d="M17 16v6"/>',
  mountain: '<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
  camera:
    '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  landmark:
    '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>',
  frame:
    '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  store:
    '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/>',
  'map-pin':
    '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
};

export function getMarkerIconKey(category: string | null | undefined): MarkerIconKey {
  if (!category) return 'map-pin';
  if (category.includes('废墟') || category.includes('工业') || category.includes('厂')) {
    return 'factory';
  }
  if (category.includes('建筑') || category.includes('城市')) return 'building';
  if (category.includes('公园')) return 'trees';
  if (category.includes('自然') || category.includes('山') || category.includes('海')) {
    return 'mountain';
  }
  if (category.includes('摄影') || category.includes('拍')) return 'camera';
  if (category.includes('博物')) return 'landmark';
  if (category.includes('展')) return 'frame';
  if (category.includes('店') || category.includes('咖啡')) return 'store';
  return 'map-pin';
}

export function getMarkerVisual(
  category: string | null | undefined,
  status: PlaceStatus,
): MarkerVisual {
  const iconKey = getMarkerIconKey(category);

  // Calm color vocabulary derived from yoru-and-akari Console tokens
  if (status === 'on_hold') {
    return {
      iconKey,
      color: '#6B7793',
      softBg: 'rgba(107, 119, 147, 0.16)',
      svgPath: SVG_PATHS[iconKey],
    };
  }

  if (iconKey === 'factory') {
    return {
      iconKey,
      color: '#E06824',
      softBg: 'rgba(224, 104, 36, 0.18)',
      svgPath: SVG_PATHS[iconKey],
    };
  }
  if (iconKey === 'trees' || iconKey === 'mountain') {
    return {
      iconKey,
      color: '#2B9365',
      softBg: 'rgba(43, 147, 101, 0.18)',
      svgPath: SVG_PATHS[iconKey],
    };
  }
  if (iconKey === 'camera') {
    return {
      iconKey,
      color: '#1EA8A0',
      softBg: 'rgba(30, 168, 160, 0.18)',
      svgPath: SVG_PATHS[iconKey],
    };
  }
  if (status === 'visited') {
    return {
      iconKey,
      color: '#3D58D4',
      softBg: 'rgba(61, 88, 212, 0.18)',
      svgPath: SVG_PATHS[iconKey],
    };
  }

  return {
    iconKey,
    color: '#4F6CE8',
    softBg: 'rgba(79, 108, 232, 0.18)',
    svgPath: SVG_PATHS[iconKey],
  };
}

export function buildMarkerSvgHtml(iconKey: MarkerIconKey, size = 15): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SVG_PATHS[iconKey]}</svg>`;
}
