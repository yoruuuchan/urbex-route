import {
  BrickWall,
  Building2,
  Camera,
  Factory,
  Frame,
  Landmark,
  MapPin,
  Mountain,
  Store,
  Trees,
} from 'lucide-react';
import type { PlaceStatus } from '../api/types';

export interface CategoryBadgeStyle {
  color: string;
  softBg: string;
  kind:
    | 'ruin'
    | 'factory'
    | 'building'
    | 'trees'
    | 'mountain'
    | 'camera'
    | 'landmark'
    | 'frame'
    | 'store'
    | 'pin';
}

export function resolveCategoryBadgeStyle(
  category: string | null | undefined,
  status?: PlaceStatus,
): CategoryBadgeStyle {
  const cat = category || '';
  if (cat.includes('废墟')) {
    return { kind: 'ruin', color: '#D9536F', softBg: 'rgba(217, 83, 111, 0.14)' };
  }
  if (cat.includes('工业') || cat.includes('厂')) {
    return { kind: 'factory', color: '#E07A38', softBg: 'rgba(224, 122, 56, 0.14)' };
  }
  if (cat.includes('公园')) {
    return { kind: 'trees', color: '#34A85A', softBg: 'rgba(52, 168, 90, 0.14)' };
  }
  if (cat.includes('自然') || cat.includes('山') || cat.includes('海')) {
    return { kind: 'mountain', color: '#1FA39B', softBg: 'rgba(31, 163, 155, 0.14)' };
  }
  if (cat.includes('博物')) {
    return { kind: 'landmark', color: '#8F6A52', softBg: 'rgba(143, 106, 82, 0.15)' };
  }
  if (cat.includes('展')) {
    return { kind: 'frame', color: '#7C62E6', softBg: 'rgba(124, 98, 230, 0.14)' };
  }
  if (cat.includes('摄影') || cat.includes('拍')) {
    return { kind: 'camera', color: '#2B90D9', softBg: 'rgba(43, 144, 217, 0.14)' };
  }
  if (cat.includes('店') || cat.includes('咖啡')) {
    return { kind: 'store', color: '#E58A2E', softBg: 'rgba(229, 138, 46, 0.14)' };
  }
  if (cat.includes('建筑') || cat.includes('城市')) {
    return { kind: 'building', color: '#4A72E8', softBg: 'rgba(74, 114, 232, 0.14)' };
  }
  if (status === 'on_hold') {
    return { kind: 'pin', color: '#7D879C', softBg: 'rgba(125, 135, 156, 0.16)' };
  }
  return { kind: 'pin', color: '#D9536F', softBg: 'rgba(217, 83, 111, 0.14)' };
}

interface CategoryBadgeProps {
  category: string | null | undefined;
  status?: PlaceStatus;
  size?: number;
  className?: string;
}

/**
 * Apple Maps-inspired colored circular open-source SVG badge for place categories.
 */
export function CategoryBadge({
  category,
  status,
  size = 38,
  className = '',
}: CategoryBadgeProps) {
  const style = resolveCategoryBadgeStyle(category, status);
  const iconSize = Math.round(size * 0.48);

  const renderIcon = () => {
    switch (style.kind) {
      case 'ruin':
        return <BrickWall size={iconSize} strokeWidth={2} />;
      case 'factory':
        return <Factory size={iconSize} strokeWidth={2} />;
      case 'building':
        return <Building2 size={iconSize} strokeWidth={2} />;
      case 'trees':
        return <Trees size={iconSize} strokeWidth={2} />;
      case 'mountain':
        return <Mountain size={iconSize} strokeWidth={2} />;
      case 'camera':
        return <Camera size={iconSize} strokeWidth={2} />;
      case 'landmark':
        return <Landmark size={iconSize} strokeWidth={2} />;
      case 'frame':
        return <Frame size={iconSize} strokeWidth={2} />;
      case 'store':
        return <Store size={iconSize} strokeWidth={2} />;
      default:
        return <MapPin size={iconSize} strokeWidth={2} />;
    }
  };

  return (
    <span
      className={`cat-circle-badge ${className}`.trim()}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        background: style.color,
      }}
      aria-hidden="true"
    >
      {renderIcon()}
    </span>
  );
}
