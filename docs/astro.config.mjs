// @ts-check
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';
import { defineConfig } from 'astro/config';
import rehypeKatex from 'rehype-katex';
import rehypeMermaid from 'rehype-mermaid';
import remarkMath from 'remark-math';
import { chromium } from 'playwright';
import remarkDisplayMath from './src/plugins/remark-display-math.mjs';
import { katexOptions } from './src/plugins/katex-macros.mjs';
import remarkPageMeta from './src/plugins/remark-page-meta.mjs';
import remarkTheorems from './src/plugins/remark-theorems.mjs';
import { rehypeDiagrams, rehypeMermaidSource } from './src/plugins/rehype-diagrams.mjs';
import {
  rehypeCanonicalLinks,
  rehypeCodeBlocks,
  rehypeHeadingAnchors,
  rehypeMathGuard,
  rehypeTables,
} from './src/plugins/rehype-site.mjs';

const SITE = 'https://docs-math.vercel.app';

// Mermaid diagrams are rendered to inline SVG at build time in a headless Chromium (Playwright).
// The site's UI font is embedded in the renderer so that label sizes match what readers see.
const interLatin = readFileSync(
  fileURLToPath(
    new URL('./node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', import.meta.url),
  ),
).toString('base64');
const mermaidFontCss = `data:text/css;base64,${Buffer.from(
  `@font-face{font-family:'Inter Variable';font-weight:100 900;src:url(data:font/woff2;base64,${interLatin}) format('woff2');}`,
).toString('base64')}`;

/** @type {import('rehype-mermaid').RehypeMermaidOptions} */
const mermaidOptions = {
  strategy: 'inline-svg',
  css: mermaidFontCss,
  launchOptions: process.env.MERMAID_CHROMIUM_PATH ? { executablePath: process.env.MERMAID_CHROMIUM_PATH } : undefined,
  mermaidConfig: {
    theme: 'base',
    fontFamily: "'Inter Variable', Inter, system-ui, sans-serif",
    themeVariables: {
      fontFamily: "'Inter Variable', Inter, system-ui, sans-serif",
      fontSize: '14px',
      primaryColor: '#eef1fc',
      primaryBorderColor: '#2c4bb0',
      primaryTextColor: '#1d1c1a',
      lineColor: '#6b675e',
      secondaryColor: '#ecf6f3',
      tertiaryColor: '#fbf5ea',
    },
    flowchart: { htmlLabels: false, curve: 'basis', padding: 12, nodeSpacing: 36, rankSpacing: 44 },
    sequence: { useMaxWidth: true },
  },
};

// Mermaid needs a Chromium that Playwright can launch (`npx playwright install chromium`). Where none
// is installed, diagrams fall back to their source in a code block and the build warns; set
// MERMAID_STRICT=1 (as CI does) to make a missing browser an error instead.
const chromiumPath = process.env.MERMAID_CHROMIUM_PATH || (() => {
  try {
    return chromium.executablePath();
  } catch {
    return '';
  }
})();
const canRenderMermaid = Boolean(chromiumPath) && existsSync(chromiumPath);
if (!canRenderMermaid) {
  const message = `Chromium for Playwright not found (${chromiumPath || 'no path'}): Mermaid diagrams will show their source.`;
  if (process.env.MERMAID_STRICT === '1') throw new Error(message);
  console.warn(`[docs] ${message} Run \`npx playwright install chromium\` to render them.`);
}

export default defineConfig({
  site: SITE,
  trailingSlash: 'ignore',
  // The Mandelbrot section was published under a misspelt slug; keep the old URLs working.
  redirects: {
    '/mandlebrot/coloring': '/mandelbrot/coloring/',
    '/mandlebrot/fractal-gh': '/mandelbrot/fractal-gh/',
    '/mandlebrot/mandelbrot-explorer': '/mandelbrot/mandelbrot-explorer/',
  },
  build: { format: 'directory' },
  i18n: { defaultLocale: 'en', locales: ['en'], routing: { prefixDefaultLocale: false } },
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath, remarkDisplayMath, remarkTheorems, remarkPageMeta],
      rehypePlugins: [
        [rehypeKatex, katexOptions],
        rehypeMathGuard,
        canRenderMermaid ? [rehypeMermaid, mermaidOptions] : rehypeMermaidSource,
        rehypeDiagrams,
        rehypeHeadingAnchors,
        rehypeCodeBlocks,
        rehypeTables,
        rehypeCanonicalLinks,
      ],
    }),
    syntaxHighlight: { type: 'shiki', excludeLangs: ['math', 'mermaid'] },
    shikiConfig: {
      themes: { light: 'github-light-high-contrast', dark: 'github-dark-default' },
      defaultColor: false,
      wrap: false,
      transformers: [
        {
          // ```lang title="file.ext"``` shows the file name in the code block's frame.
          name: 'code-title',
          pre(node) {
            const raw = this.options.meta?.__raw ?? '';
            const title = raw.match(/title=(?:"([^"]+)"|'([^']+)')/);
            if (title) node.properties['data-title'] = title[1] ?? title[2];
          },
        },
      ],
    },
  },
  integrations: [
    mdx(),
    // Interactive explorers and live demos are React islands (src/islands, see its README).
    react(),
    sitemap({
      // The kit gallery is a developer page and embed pages are for iframes: reachable by URL, not listed.
      filter: (page) => !/\/(404|kit-gallery)\/?$/.test(page) && !/\/embed\//.test(page),
    }),
  ],
  image: {
    responsiveStyles: false,
  },
});
