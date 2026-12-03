/**
 * Renders a short string that may contain `$...$` TeX (component props such as a theorem's name or
 * an algorithm's input) to HTML: text is escaped, math is rendered with KaTeX and the shared macros.
 */
import katex, { type KatexOptions } from 'katex';
import { katexOptions } from '../plugins/katex-macros.mjs';

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function inlineMath(text: string | undefined): string {
  if (!text) return '';
  return text
    .split(/(\$[^$]+\$)/g)
    .map((part) =>
      /^\$[^$]+\$$/.test(part)
        ? katex.renderToString(part.slice(1, -1), {
            ...(katexOptions as KatexOptions),
            macros: { ...katexOptions.macros },
            throwOnError: false,
          })
        : escape(part)
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text: string, href: string) => `<a href="${href}">${text}</a>`),
    )
    .join('');
}
