/**
 * Numbers mathematical environments in document order and resolves cross-references (issue #373).
 *
 * - Theorem, Lemma, Proposition, Corollary, Definition, Example and Remark share one counter
 *   (Theorem 1, Lemma 2, Definition 3, ...), as in most mathematics texts.
 * - Algorithm and Figure each have their own counter.
 * - An element with an `id` can be referenced with `<Ref to="id" />`, which renders as a link such
 *   as "Theorem 2". An unknown id fails the build.
 *
 * The number is passed to the component as a `number` prop; an explicit `number` is kept.
 */
const SHARED = new Set(['Theorem', 'Lemma', 'Proposition', 'Corollary', 'Definition', 'Example', 'Remark']);
const OWN = new Set(['Algorithm', 'Figure']);
const LABELS = {
  Theorem: 'Theorem',
  Lemma: 'Lemma',
  Proposition: 'Proposition',
  Corollary: 'Corollary',
  Definition: 'Definition',
  Example: 'Example',
  Remark: 'Remark',
  Algorithm: 'Algorithm',
  Figure: 'Figure',
};

/** @param {any} node @param {string} name */
function attr(node, name) {
  const a = node.attributes?.find((x) => x.type === 'mdxJsxAttribute' && x.name === name);
  return a && typeof a.value === 'string' ? a.value : undefined;
}

/** @param {any} node @param {string} name @param {string} value */
function setAttr(node, name, value) {
  node.attributes ??= [];
  const existing = node.attributes.find((x) => x.type === 'mdxJsxAttribute' && x.name === name);
  if (existing) existing.value = value;
  else node.attributes.push({ type: 'mdxJsxAttribute', name, value });
}

/** @param {any} node @param {(n: any) => void} fn */
function walk(node, fn) {
  fn(node);
  if (Array.isArray(node.children)) for (const child of node.children) walk(child, fn);
}

export default function remarkTheorems() {
  /** @param {any} tree @param {any} file */
  return (tree, file) => {
    const counters = { shared: 0, Algorithm: 0, Figure: 0 };
    /** @type {Map<string, string>} */
    const labels = new Map();
    walk(tree, (node) => {
      if (node.type !== 'mdxJsxFlowElement' && node.type !== 'mdxJsxTextElement') return;
      const name = node.name;
      if (!SHARED.has(name) && !OWN.has(name)) return;
      let number = attr(node, 'number');
      if (!number) {
        const key = SHARED.has(name) ? 'shared' : name;
        counters[key] += 1;
        number = String(counters[key]);
        setAttr(node, 'number', number);
      }
      const id = attr(node, 'id');
      if (id) labels.set(id, `${LABELS[name]} ${number}`);
    });
    walk(tree, (node) => {
      if ((node.type !== 'mdxJsxFlowElement' && node.type !== 'mdxJsxTextElement') || node.name !== 'Ref') return;
      const to = attr(node, 'to');
      if (!to || !labels.has(to)) {
        file.fail(`<Ref to="${to ?? ''}"> does not match the id of a numbered environment on this page`, node);
      }
      if (!attr(node, 'label')) setAttr(node, 'label', /** @type {string} */ (labels.get(/** @type {string} */ (to))));
    });
  };
}
