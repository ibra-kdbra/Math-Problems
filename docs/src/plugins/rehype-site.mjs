/**
 * Rehype plugins for page content:
 *
 * - rehypeHeadingAnchors: stable ids and a "#" self-link on h2-h4 (ids are kept by Astro's own
 *   heading collector, so the table of contents uses the same ids).
 * - rehypeCodeBlocks: wraps highlighted code in a frame with the language and a copy button.
 * - rehypeCanonicalLinks: internal links get the canonical trailing slash (issue #383), so
 *   `/math-chaos/leaphi` becomes `/math-chaos/leaphi/` without editing pages.
 * - rehypeTables: wraps tables in a scroll container so they never widen the page.
 * - rehypeMathGuard: fails the build when KaTeX could not parse a formula (issue #374).
 */

/** @param {any} node @returns {string} */
function textOf(node) {
  if (!node) return '';
  if (node.type === 'text') return node.value;
  if (node.type === 'element' && node.properties?.className?.includes?.('katex-mathml')) return '';
  if (Array.isArray(node.children)) return node.children.map(textOf).join('');
  return '';
}

/** @param {any} node @param {(n: any, i: number, parent: any) => void} fn */
function visit(node, fn) {
  if (Array.isArray(node.children)) {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      fn(child, i, node);
      visit(child, fn);
    }
  }
}

function slugger() {
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @param {string} text */
  return (text) => {
    let base = text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s+/g, '-');
    if (!base) base = 'section';
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count ? `${base}-${count}` : base;
  };
}

export function rehypeHeadingAnchors() {
  /** @param {any} tree */
  return (tree) => {
    const slug = slugger();
    visit(tree, (node) => {
      if (node.type !== 'element' || !/^h[1-6]$/.test(node.tagName)) return;
      const text = textOf(node).trim();
      node.properties ??= {};
      if (!node.properties.id) node.properties.id = slug(text);
      else slug(String(node.properties.id));
      if (!['h2', 'h3', 'h4'].includes(node.tagName)) return;
      node.children.push({
        type: 'element',
        tagName: 'a',
        properties: { className: ['heading-anchor'], href: `#${node.properties.id}`, ariaLabel: `Link to “${text}”` },
        children: [],
      });
    });
  };
}

const LANG_NAMES = {
  bash: 'Bash',
  sh: 'Shell',
  shell: 'Shell',
  zsh: 'Shell',
  console: 'Console',
  cpp: 'C++',
  'c++': 'C++',
  c: 'C',
  cs: 'C#',
  python: 'Python',
  py: 'Python',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  java: 'Java',
  go: 'Go',
  glsl: 'GLSL',
  json: 'JSON',
  yaml: 'YAML',
  html: 'HTML',
  css: 'CSS',
  matlab: 'MATLAB',
  qml: 'QML',
  cmake: 'CMake',
  makefile: 'Makefile',
  text: 'Text',
  plaintext: 'Text',
  txt: 'Text',
  mdx: 'MDX',
  md: 'Markdown',
};

const COPY_ICON = {
  type: 'element',
  tagName: 'svg',
  properties: { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: '2', ariaHidden: 'true' },
  children: [
    { type: 'element', tagName: 'rect', properties: { x: '9', y: '9', width: '12', height: '12', rx: '2' }, children: [] },
    { type: 'element', tagName: 'path', properties: { d: 'M5 15V5a2 2 0 0 1 2-2h10' }, children: [] },
  ],
};

export function rehypeCodeBlocks() {
  /** @param {any} tree */
  return (tree) => {
    visit(tree, (node, index, parent) => {
      if (node.type !== 'element' || node.tagName !== 'pre') return;
      if (parent?.properties?.className?.includes?.('code-block')) return;
      const props = node.properties ?? {};
      const classes = [...(Array.isArray(props.className) ? props.className : []), ...String(props.class ?? '').split(/\s+/)];
      if (!classes.includes('astro-code')) return;
      const lang = String(props.dataLanguage ?? props['data-language'] ?? 'text').toLowerCase();
      const title = props.dataTitle ?? props['data-title'];
      const label = title ? String(title) : (LANG_NAMES[lang] ?? lang.toUpperCase());
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['code-block'], dataLang: lang },
        children: [
          {
            type: 'element',
            tagName: 'div',
            properties: { className: ['code-block__bar'], dataPagefindIgnore: '' },
            children: [
              { type: 'element', tagName: 'span', properties: { className: title ? ['code-block__lang', 'code-block__lang--file'] : ['code-block__lang'] }, children: [{ type: 'text', value: label }] },
              {
                type: 'element',
                tagName: 'button',
                properties: { type: 'button', className: ['code-copy'], ariaLabel: 'Copy code to clipboard', dataCopiedLabel: 'Copied' },
                children: [structuredClone(COPY_ICON), { type: 'element', tagName: 'span', properties: { className: ['code-copy__text'] }, children: [{ type: 'text', value: 'Copy' }] }],
              },
            ],
          },
          node,
        ],
      };
    });
  };
}

/** @param {string} href */
export function canonicalHref(href) {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const match = href.match(/^([^?#]*)(.*)$/);
  const path = match?.[1] ?? href;
  const rest = match?.[2] ?? '';
  if (path === '/' || path.endsWith('/') || /\.[a-z0-9]+$/i.test(path)) return href;
  return `${path}/${rest}`;
}

export function rehypeCanonicalLinks() {
  /** @param {any} tree */
  return (tree) => {
    visit(tree, (node) => {
      if (node.type === 'element' && node.tagName === 'a' && typeof node.properties?.href === 'string') {
        node.properties.href = canonicalHref(node.properties.href);
      }
      if ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && node.name === 'a') {
        for (const a of node.attributes ?? []) {
          if (a.type === 'mdxJsxAttribute' && a.name === 'href' && typeof a.value === 'string') a.value = canonicalHref(a.value);
        }
      }
    });
  };
}

export function rehypeTables() {
  /** @param {any} tree */
  return (tree) => {
    visit(tree, (node, index, parent) => {
      if (node.type !== 'element' || node.tagName !== 'table') return;
      if (parent?.properties?.className?.includes?.('table-scroll')) return;
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['table-scroll'], tabIndex: 0, role: 'region', ariaLabel: 'Table' },
        children: [node],
      };
    });
  };
}

export function rehypeMathGuard() {
  /** @param {any} _tree @param {any} file */
  return (_tree, file) => {
    const errors = (file.messages ?? []).filter((m) => m.source === 'rehype-katex' && m.ruleId !== 'unknownCommand-warn');
    if (errors.length && process.env.MATH_ERRORS !== 'warn') {
      const first = errors[0];
      throw new Error(`KaTeX could not render a formula in ${file.path}: ${first.reason}`);
    }
  };
}
