/**
 * Inserts a `<PageMeta />` element into every MDX page, right after the page's own title block
 * (a leading `# Title`, possibly wrapped in a `<div>` with a `<GroupName>` eyebrow) or at the top of
 * the body when the page has no H1. The docs route maps `PageMeta` to the project metadata panel, so
 * project pages get their manifest facts directly under the title without being edited.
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
    if (!path.endsWith('.mdx')) return;
    const children = tree.children;
    const first = children.findIndex((n) => n.type !== 'mdxjsEsm' && n.type !== 'yaml' && n.type !== 'toml');
    if (first === -1) return;
    const node = children[first];
    const titleBlock = isH1(node) || (node.type === 'mdxJsxFlowElement' && containsH1(node));
    const meta = { type: 'mdxJsxFlowElement', name: 'PageMeta', attributes: [], children: [] };
    children.splice(titleBlock ? first + 1 : first, 0, meta);
  };
}
