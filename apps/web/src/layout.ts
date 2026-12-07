import { useEffect, useState } from 'react';

/**
 * Responsive layout breakpoints (design 2026-12-08, X-style collapsing nav).
 * Anchored on device logical (CSS) widths:
 *  - MIN_WIDTH 402  = iPhone 6.3" logical width — the site never compresses
 *    below this; narrower viewports scroll the whole page instead.
 *  - BP_TABLET 744  = iPad mini portrait logical width — the tier trigger.
 *  - BP_EXPAND 1200 = desktop tier where the sider shows icon + label.
 *
 * Tiers: 'phone' (402–743, bottom tab bar, no sider),
 *        'rail'  (744–1199, 76px icon rail),
 *        'full'  (≥1200, 232px expanded sider).
 */
export const MIN_WIDTH = 402;
export const BP_TABLET = 744;
export const BP_EXPAND = 1200;

export type LayoutTier = 'phone' | 'rail' | 'full';

export function tierForWidth(width: number): LayoutTier {
  if (width >= BP_EXPAND) return 'full';
  if (width >= BP_TABLET) return 'rail';
  return 'phone';
}

export function useViewportTier(): LayoutTier {
  const [tier, setTier] = useState<LayoutTier>(() =>
    typeof window === 'undefined' ? 'full' : tierForWidth(window.innerWidth),
  );
  useEffect(() => {
    const queries = [
      window.matchMedia(`(min-width: ${BP_EXPAND}px)`),
      window.matchMedia(`(min-width: ${BP_TABLET}px)`),
    ];
    const update = () => setTier(tierForWidth(window.innerWidth));
    update();
    queries.forEach((q) => q.addEventListener('change', update));
    return () => queries.forEach((q) => q.removeEventListener('change', update));
  }, []);
  return tier;
}
