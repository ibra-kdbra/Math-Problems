/**
 * Markdown strings from content data (a track's intro, a step's challenge) rendered with the site's maths:
 * `$...$` and `$$...$$` through KaTeX with the shared macros. Build time only.
 */
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import { katexOptions } from '../plugins/katex-macros.mjs';

let processor: ReturnType<typeof createMarkdownProcessor> | undefined;

/** HTML for a Markdown string; `inline` drops the paragraph around a single line. */
export async function markdown(text: string, { inline = false } = {}): Promise<string> {
  processor ??= createMarkdownProcessor({
    remarkPlugins: [remarkMath],
    rehypePlugins: [[rehypeKatex, katexOptions]],
    syntaxHighlight: false,
  });
  const { code } = await (await processor).render(text.trim());
  return inline ? code.replace(/^<p>([\s\S]*)<\/p>\s*$/, '$1') : code;
}
