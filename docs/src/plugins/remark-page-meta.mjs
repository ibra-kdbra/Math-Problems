/**
 * Inserts a `<PageMeta />` element into every MDX docs page (src/content/docs), right after the page's own title block
 * (a leading `# Title`, possibly wrapped in a `<div>` with a `<GroupName>` eyebrow) or at the top of
 * the body when the page has no H1. The docs route maps `PageMeta` to the page tools under the title
 * (the narrow-screen table of contents) and wraps the title block in `PageTitleBlock`, which project
 * pages leave out because their hero shows the title; no page needs editing.
 */

/** @param {any} node */
function isH1(node) {
  return node?.type === 'heading' && node.depth === 1;
}

/** @param {any} node */
function containsH1(node) {
  return Array.isArray(node?.children) && node.children.some((child) => isH1(child));
}

export default function remarkPageMeta() {
  /** @param {any} tree @param {any} file */
  return (tree, file) => {
    const path = String(file.path ?? file.history?.[0] ?? '');
    // Docs pages only: other MDX (guided-track steps) has no page tools under a title.
    if (!path.endsWith('.mdx') || !/[\\/]content[\\/]docs[\\/]/.test(path)) return;
    const children = tree.children;
    const first = children.findIndex((n) => n.type !== 'mdxjsEsm' && n.type !== 'yaml' && n.type !== 'toml');
    if (first === -1) return;
    const node = children[first];
    const titleBlock = isH1(node) || (node.type === 'mdxJsxFlowElement' && containsH1(node));
    const meta = { type: 'mdxJsxFlowElement', name: 'PageMeta', attributes: [], children: [] };
    if (titleBlock) {
      // The title block is wrapped so that project pages, whose hero shows the title, can drop it.
      children[first] = { type: 'mdxJsxFlowElement', name: 'PageTitleBlock', attributes: [], children: [node] };
      children.splice(first + 1, 0, meta);
    } else {
      children.splice(first, 0, meta);
    }
  };
}
