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
    return { kind: 'ruin', color: '#E14B6A', softBg: 'rgba(225, 75, 106, 0.14)' };
  }
  if (cat.includes('工业') || cat.includes('厂')) {
    return { kind: 'factory', color: '#E87A24', softBg: 'rgba(232, 122, 36, 0.14)' };
  }
  if (cat.includes('公园')) {
    return { kind: 'trees', color: '#34B357', softBg: 'rgba(52, 179, 87, 0.14)' };
  }
  if (cat.includes('自然') || cat.includes('山') || cat.includes('海')) {
    return { kind: 'mountain', color: '#1EA8A0', softBg: 'rgba(30, 168, 160, 0.14)' };
  }
  if (cat.includes('博物')) {
    return { kind: 'landmark', color: '#9A6B4C', softBg: 'rgba(154, 107, 76, 0.15)' };
  }
  if (cat.includes('展')) {
    return { kind: 'frame', color: '#8B5CF6', softBg: 'rgba(139, 92, 246, 0.14)' };
  }
  if (cat.includes('摄影') || cat.includes('拍')) {
    return { kind: 'camera', color: '#0EA5E9', softBg: 'rgba(14, 165, 233, 0.14)' };
  }
  if (cat.includes('店') || cat.includes('咖啡')) {
    return { kind: 'store', color: '#F06A20', softBg: 'rgba(240, 106, 32, 0.14)' };
  }
  if (cat.includes('建筑') || cat.includes('城市')) {
    return { kind: 'building', color: '#4F6CE8', softBg: 'rgba(79, 108, 232, 0.14)' };
  }
  if (status === 'on_hold') {
    return { kind: 'pin', color: '#7D879C', softBg: 'rgba(125, 135, 156, 0.16)' };
  }
  return { kind: 'pin', color: '#E04F6D', softBg: 'rgba(224, 79, 109, 0.14)' };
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
