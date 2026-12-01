import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';

export interface ThemeColor {
  /** CSS colour string, usable as `fillStyle` or in a style attribute. */
  css: string;
  /** sRGB channels, 0-255. */
  r: number;
  g: number;
  b: number;
  /** Alpha, 0-1. */
  a: number;
  /** The colour with another alpha, as `rgb(r g b / alpha)`. */
  alpha: (alpha: number) => string;
  /** Relative luminance, 0 (black) to 1 (white). */
  luminance: number;
}

export interface Theme<K extends string> {
  scheme: 'light' | 'dark';
  colors: Record<K, ThemeColor>;
  /** False until the colours were first read (the first client render). */
  ready: boolean;
}

/** Categorical series colours (the site's domain palette, slots 1-8, colour-vision safe in order). */
export const SERIES = [
  '--domain-1',
  '--domain-2',
  '--domain-3',
  '--domain-5',
  '--domain-7',
  '--domain-4',
  '--domain-9',
  '--domain-8',
] as const;

function subscribeScheme(onChange: () => void): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  media.addEventListener('change', onChange);
  document.addEventListener('themechange', onChange);
  return () => {
    observer.disconnect();
    media.removeEventListener('change', onChange);
    document.removeEventListener('themechange', onChange);
  };
}

function schemeSnapshot(): 'light' | 'dark' {
  const attr = document.documentElement.dataset.theme;
  if (attr === 'light' || attr === 'dark') return attr;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** The site's current colour scheme ('light' or 'dark'); re-renders when the theme is switched. */
export function useColorScheme(): 'light' | 'dark' {
  return useSyncExternalStore(subscribeScheme, schemeSnapshot, () => 'light');
}

let scratch: CanvasRenderingContext2D | null = null;

/** Resolves any CSS colour (including light-dark(), var() and color-mix()) to sRGB channels. */
function parse(computed: string): [number, number, number, number] {
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const ctx = scratch;
  if (!ctx) return [0, 0, 0, 1];
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000';
  ctx.fillStyle = computed;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  // getImageData is premultiplied-free for a single fill; alpha comes back as 0-255.
  return [r!, g!, b!, a! / 255];
}

function resolve(value: string, scope: Element): ThemeColor {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;';
  probe.style.color = value.startsWith('--') ? `var(${value})` : value;
  scope.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const [r, g, b, a] = parse(computed);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return {
    css: a >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${+a.toFixed(3)})`,
    r,
    g,
    b,
    a,
    alpha: (alpha: number) => `rgb(${r} ${g} ${b} / ${alpha})`,
    luminance: 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b),
  };
}

const NONE: ThemeColor = {
  css: 'rgb(0 0 0 / 0)',
  r: 0,
  g: 0,
  b: 0,
  a: 0,
  alpha: () => 'rgb(0 0 0 / 0)',
  luminance: 0,
};

/**
 * Colours for canvas and SVG drawing, read from the site's CSS custom properties and re-read when
 * the theme is switched (header toggle, system setting). `spec` maps a name to a custom property
 * (`'--color-fg'`) or any CSS colour; the object may be created inline, only its content matters.
 * Canvas cannot resolve `light-dark()` or `var()` itself, which is why the values are resolved
 * through the DOM here. Colours are `ready` after the first client render; draw nothing before.
 *
 *   const { colors, scheme } = useThemeColors({ ink: '--stage-ink', accent: '--color-accent' });
 *   ctx.strokeStyle = colors.accent.css;
 */
export function useThemeColors<K extends string>(spec: Record<K, string>, scopeRef?: RefObject<Element | null>): Theme<K> {
  const scheme = useColorScheme();
  const key = JSON.stringify(spec);
  const specRef = useRef(spec);
  specRef.current = spec;
  const [colors, setColors] = useState<Record<K, ThemeColor> | null>(null);

  useLayoutEffect(() => {
    const scope = scopeRef?.current ?? document.documentElement;
    const next = {} as Record<K, ThemeColor>;
    for (const name of Object.keys(specRef.current) as K[]) next[name] = resolve(specRef.current[name], scope);
    setColors(next);
  }, [scheme, key, scopeRef]);

  return useMemo(() => {
    if (colors) return { scheme, colors, ready: true };
    const empty = {} as Record<K, ThemeColor>;
    for (const name of Object.keys(spec) as K[]) empty[name] = NONE;
    return { scheme, colors: empty, ready: false };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors, scheme, key]);
}
