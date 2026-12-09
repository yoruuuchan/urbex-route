import { useEffect, useMemo, useState } from 'react';
import { GlassLayer } from '../liquid-glass/glass-layer';
import { getBilalOptics, mapAppThemeToGlass, type GlassTier } from '../../utils/glassOptics';

function readAppTheme(): 'akari' | 'yoru' {
  if (typeof document === 'undefined') return 'akari';
  return document.documentElement.getAttribute('data-theme') === 'yoru' ? 'yoru' : 'akari';
}

interface LiquidGlassLayerProps {
  tier?: GlassTier;
  live?: boolean;
  swell?: boolean;
  pull?: boolean;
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
}: LiquidGlassLayerProps) {
  const [theme, setTheme] = useState<'akari' | 'yoru'>(readAppTheme);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(readAppTheme());
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  const preset = useMemo(
    () => getBilalOptics(tier, mapAppThemeToGlass(theme)),
    [tier, theme],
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
