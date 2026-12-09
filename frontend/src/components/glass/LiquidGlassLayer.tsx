import { useEffect, useMemo, useState } from 'react';
import { GlassLayer } from '../liquid-glass/glass-layer';
import { getBilalOptics, mapAppThemeToGlass, type GlassTier } from '../../utils/glassOptics';

function readAppTheme(): 'akari' | 'yoru' {
  if (typeof document === 'undefined') return 'akari';
  return document.documentElement.getAttribute('data-theme') === 'yoru' ? 'yoru' : 'akari';
}

function readSatelliteActive(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('.map-stage[data-map-layer="satellite"]'));
}

interface LiquidGlassLayerProps {
  tier?: GlassTier;
  live?: boolean;
  swell?: boolean;
  pull?: boolean;
  /** Promote clear prism glass to frosted veil over noisy satellite map imagery. Defaults to true for prism. */
  satelliteVeil?: boolean;
}

/**
 * Authoritative GLASS Design System WebGL2 optical layer (`bilalgursen/liquid-glass`).
 * Uses `getBilalOptics` verbatim from `D:\DESIGN\GLASS Design System\web\optics.ts` for
 * real physical bezel refraction, RGB spectral dispersion, and Fresnel specular rims.
 */
export function LiquidGlassLayer({
  tier = 'prism',
  live = true,
  swell = false,
  pull = false,
  satelliteVeil,
}: LiquidGlassLayerProps) {
  const [theme, setTheme] = useState<'akari' | 'yoru'>(readAppTheme);
  const [satelliteActive, setSatelliteActive] = useState<boolean>(readSatelliteActive);
  const guardSatellite = satelliteVeil ?? tier === 'prism';

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      setTheme(readAppTheme());
      if (guardSatellite) {
        setSatelliteActive(readSatelliteActive());
      }
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, {
      attributes: true,
      subtree: guardSatellite,
      attributeFilter: guardSatellite ? ['data-theme', 'data-map-layer'] : ['data-theme'],
    });
    return () => obs.disconnect();
  }, [guardSatellite]);

  const effectiveTier: GlassTier = guardSatellite && satelliteActive ? 'veil' : tier;

  const preset = useMemo(
    () => getBilalOptics(effectiveTier, mapAppThemeToGlass(theme)),
    [effectiveTier, theme],
  );

  return (
    <GlassLayer
      material="clear"
      blur={preset.blur}
      tint={preset.tint}
      optics={preset.optics}
      live={live}
      swell={swell}
      pull={pull}
    />
  );
}
