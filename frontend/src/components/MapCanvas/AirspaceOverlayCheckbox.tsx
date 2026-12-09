import { useId } from 'react';
import { Check } from 'lucide-react';

interface AirspaceOverlayCheckboxProps {
  enabled: boolean;
  onToggle: () => void;
}

export function AirspaceOverlayCheckbox({ enabled, onToggle }: AirspaceOverlayCheckboxProps) {
  const titleId = useId();
  const descriptionId = `${titleId}-description`;

  return (
    <label className="map-airspace-option">
      <svg
        className="map-airspace-drone-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m8 8 2 2m4 0 2-2M8 16l2-2m4 0 2 2" />
        <rect x="9.5" y="9" width="5" height="6" rx="1.4" />
        <circle cx="6" cy="6" r="2.75" />
        <circle cx="18" cy="6" r="2.75" />
        <circle cx="6" cy="18" r="2.75" />
        <circle cx="18" cy="18" r="2.75" />
      </svg>
      <span id={titleId}>叠加展示无人机适飞空域</span>
      <span className="map-airspace-checkbox">
        <input
          type="checkbox"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          checked={enabled}
          onChange={onToggle}
        />
        <span className="map-airspace-box" aria-hidden="true">
          {enabled && <Check size={14} strokeWidth={2.6} />}
        </span>
      </span>
      <span id={descriptionId} className="map-airspace-description">
        <span>蓝色区域为 120m 以下适飞空域，</span>
        <wbr />
        <span>白色区域为管制空域（飞行需申报）。</span>
      </span>
    </label>
  );
}
