import katex, { type KatexOptions } from 'katex';
import { useMemo } from 'react';
// The same macros and options as the MDX pages ($...$ and $$...$$), so a formula can be pasted
// between a page and an explorer.
import { katexOptions } from '../../plugins/katex-macros.mjs';

export interface FormulaProps {
  /** TeX source. */
  tex: string;
  /** Display style (centred, larger) instead of inline. */
  display?: boolean;
  className?: string;
  /** Accessible name; defaults to the MathML annotation KaTeX emits. */
  label?: string;
}

/**
 * Renders TeX with KaTeX (the site's macros: \R, \norm, \deriv ...). The output is plain HTML plus
 * MathML, so it works during server rendering and is read by screen readers. KaTeX's stylesheet is
 * already part of the site's global CSS. Re-renders only when `tex` changes.
 */
export function Formula({ tex, display = false, className, label }: FormulaProps) {
  const html = useMemo(
    () => katex.renderToString(tex, { ...katexOptions, displayMode: display, throwOnError: false, output: 'htmlAndMathml' } as KatexOptions),
    [tex, display],
  );
  const Tag = display ? 'div' : 'span';
  return <Tag className={className} aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />;
}
