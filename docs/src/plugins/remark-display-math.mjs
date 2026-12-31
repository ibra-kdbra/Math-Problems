/**
 * A formula in `$$ ... $$` that has a paragraph for itself is a display formula, on one line as well as on three.
 * remark-math reads the one-line form as part of a sentence: small, not centred, and too wide for a phone when it is
 * long, because only display formulas scroll.
 */

/** @param {any} node @param {(paragraph: any) => void} fn */
function eachParagraph(node, fn) {
  if (node.type === 'paragraph') fn(node);
  else for (const child of node.children ?? []) eachParagraph(child, fn);
}

export default function remarkDisplayMath() {
  /** @param {any} tree @param {any} file */
  return (tree, file) => {
    const source = String(file);
    eachParagraph(tree, (paragraph) => {
      const [formula, ...rest] = paragraph.children.filter((/** @type {any} */ n) => n.type !== 'text' || n.value.trim() !== '');
      const start = formula?.position?.start.offset;
      if (rest.length > 0 || formula?.type !== 'inlineMath' || start === undefined || !source.startsWith('$$', start)) return;
      formula.data = { ...formula.data, hProperties: { className: ['language-math', 'math-display'] } };
    });
  };
}
