/**
 * Wraps Mermaid diagrams (inline SVG produced at build time by rehype-mermaid) in a frame that the
 * design tokens theme in both colour schemes (see .diagram rules in src/styles/diagrams.css).
 * Authors give each diagram a text alternative with Mermaid's `accTitle:` / `accDescr:` lines; a
 * diagram without one gets a generic label so it is never anonymous to assistive technology.
 */

/** @param {any} node @param {(n: any, i: number, parent: any) => void} fn */
function visit(node, fn) {
  if (!Array.isArray(node.children)) return;
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    fn(child, i, node);
    visit(child, fn);
  }
}

export function rehypeDiagrams() {
  /** @param {any} tree */
  return (tree) => {
    visit(tree, (node, index, parent) => {
      if (node.type !== 'element' || node.tagName !== 'svg') return;
      const id = String(node.properties?.id ?? '');
      if (!id.startsWith('mermaid-')) return;
      if (parent?.properties?.className?.includes?.('diagram')) return;
      const hasTitle = node.children?.some((c) => c.type === 'element' && c.tagName === 'title');
      node.properties.role = 'img';
      if (!hasTitle && !node.properties.ariaLabel && !node.properties.ariaLabelledBy) node.properties.ariaLabel = 'Diagram';
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['diagram'] },
        children: [node],
      };
    });
  };
}

/** Fallback when no browser is available: keep the diagram's source in a labelled code block. */
export function rehypeMermaidSource() {
  /** @param {any} tree */
  return (tree) => {
    visit(tree, (node, index, parent) => {
      if (node.type !== 'element' || node.tagName !== 'pre') return;
      const code = node.children?.[0];
      const classes = code?.properties?.className ?? [];
      if (!code || code.tagName !== 'code' || !classes.includes('language-mermaid')) return;
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['diagram', 'diagram--source'] },
        children: [{ type: 'element', tagName: 'pre', properties: { tabIndex: 0 }, children: [code] }],
      };
    });
  };
}
