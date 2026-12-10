import { useId, useRef } from 'react';
import { LiquidGlassSwitch, type LiquidGlassSwitchHandle } from '../glass/LiquidGlassSwitch';

interface AirspaceOverlayCheckboxProps {
  enabled: boolean;
  onToggle: () => void;
  size?: 'desktop' | 'mobile';
}

export function AirspaceOverlayCheckbox({
  enabled,
  onToggle,
  size = 'desktop',
}: AirspaceOverlayCheckboxProps) {
  const titleId = useId();
  const descriptionId = `${titleId}-description`;
  const switchRef = useRef<LiquidGlassSwitchHandle | null>(null);

  return (
    <div
      className={`map-airspace-option${enabled ? ' is-enabled' : ''}`}
      onPointerDown={(e) => {
        if (e.button === 0) switchRef.current?.previewPress();
      }}
      onPointerCancel={() => switchRef.current?.previewRelease()}
      onPointerLeave={() => switchRef.current?.previewRelease()}
      onClick={() => switchRef.current?.triggerToggle()}
    >
      <span className="map-airspace-icon-wrap" aria-hidden="true">
        <svg
          className="map-airspace-drone-icon"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 9 6 6M15 9l3-3M9 15l-3 3m9-3 3 3" />
          <circle cx="5" cy="5" r="3" />
          <circle cx="19" cy="5" r="3" />
          <circle cx="5" cy="19" r="3" />
          <circle cx="19" cy="19" r="3" />
          <rect x="9" y="8" width="6" height="8" rx="3" />
        </svg>
      </span>
      <span className="map-airspace-copy">
        <span id={titleId} className="map-airspace-title">
          无人机空域
        </span>
        {enabled && (
          <span id={descriptionId} className="map-airspace-description">
            <span className="map-airspace-legend-item">
              <span className="map-airspace-dot flyable" aria-hidden="true" />
              <span>适飞</span>
            </span>
            <span className="map-airspace-legend-item">
              <span className="map-airspace-dot controlled" aria-hidden="true" />
              <span>管制</span>
            </span>
            <span className="map-airspace-legend-item">
              <span className="map-airspace-dot nofly" aria-hidden="true" />
              <span>禁飞</span>
            </span>
          </span>
        )}
      </span>
      <LiquidGlassSwitch
        ref={switchRef}
        checked={enabled}
        size={size}
        ariaLabelledBy={titleId}
        ariaDescribedBy={enabled ? descriptionId : undefined}
        onChange={(next) => {
          if (next !== enabled) onToggle();
        }}
      />
    </div>
  );
}
