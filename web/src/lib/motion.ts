import { quintOut } from "svelte/easing";

/**
 * Exit for rows and list entries: fades and slides out while its height closes, so the rows below move up smoothly.
 * Height is animated on purpose, a removed row has no transform equivalent. 160ms, strong ease-out (like --ease-out).
 * Reduced motion keeps only the fade. Use with `|local` so a whole view being swapped does not play it per row.
 */
export function collapse(node: HTMLElement, { duration = 160 }: { duration?: number } = {}) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const s = getComputedStyle(node);
  const px = (v: string) => parseFloat(v) || 0;
  const h = px(s.height), pt = px(s.paddingTop), pb = px(s.paddingBottom), bb = px(s.borderBottomWidth);
  return {
    duration: reduce ? 100 : duration,
    easing: quintOut,
    css: (t: number) => reduce ? `opacity:${t}` :
      `overflow:hidden;opacity:${t};transform:translateX(${(1 - t) * -8}px);height:${t * h}px;padding-top:${t * pt}px;padding-bottom:${t * pb}px;border-bottom-width:${t * bb}px`,
  };
}

/**
 * Exit that mirrors the enter (spatial consistency): fades and settles back along the way it came in.
 * Dialogs scale back to .97 around their centre, toasts drop 8px. 140ms, ease-out. Reduced motion: fade only.
 */
export function exit(node: HTMLElement, { y = 0, scale = 1, duration = 140 }: { y?: number; scale?: number; duration?: number } = {}) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    duration: reduce ? 100 : duration,
    easing: quintOut,
    css: (t: number) => reduce ? `opacity:${t}` : `opacity:${t};transform:translateY(${(1 - t) * y}px) scale(${scale + (1 - scale) * t})`,
  };
}

/**
 * An icon that appears or goes away: fades with a little scale instead of jumping in (pairs with `|local`).
 * 160ms in, ease-out. Reduced motion: fade only.
 */
export function pop(_node: HTMLElement, { duration = 160 }: { duration?: number } = {}) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    duration: reduce ? 100 : duration,
    easing: quintOut,
    css: (t: number) => reduce ? `opacity:${t}` : `opacity:${t};transform:scale(${0.6 + 0.4 * t})`,
  };
}
