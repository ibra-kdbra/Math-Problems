/** Layout of an expression tree for drawing: leaves in a row, every inner node centred over its children. */
import type { Node } from './expr';
import { numberText } from './printer';

export interface TreeItem {
  index: number;
  node: Node;
  label: string;
  kind: 'number' | 'constant' | 'variable' | 'operator' | 'function';
  /** Position in layout units (x in leaf slots, y in levels). */
  x: number;
  y: number;
  parent: number;
  children: number[];
  /** Order of creation, used to stagger the build-up animation. */
  order: number;
}

export interface TreeLayout {
  items: TreeItem[];
  slots: number;
  levels: number;
  /** True when the tree was cut because it has more than `max` nodes. */
  truncated: boolean;
}

export function labelOf(node: Node): { label: string; kind: TreeItem['kind'] } {
  switch (node.kind) {
    case 'number': {
      const n = node.num!;
      return { label: n.exact && n.den !== 1n ? `${n.num}/${n.den}` : numberText(n).replace(/^\((.*)\)$/, '$1'), kind: 'number' };
    }
    case 'constant': return { label: node.constant === 'pi' ? 'π' : 'e', kind: 'constant' };
    case 'variable': return { label: node.name, kind: 'variable' };
    case 'negate': return { label: 'neg', kind: 'operator' };
    case 'add': return { label: '+', kind: 'operator' };
    case 'subtract': return { label: '−', kind: 'operator' };
    case 'multiply': return { label: '×', kind: 'operator' };
    case 'divide': return { label: '÷', kind: 'operator' };
    case 'power': return { label: '^', kind: 'operator' };
    case 'function': return { label: node.fn!, kind: 'function' };
  }
}

export function layoutTree(root: Node, max = 120): TreeLayout {
  const items: TreeItem[] = [];
  let slot = 0;
  let levels = 1;
  let truncated = false;

  const visit = (node: Node, depth: number, parent: number): number => {
    const index = items.length;
    const { label, kind } = labelOf(node);
    const item: TreeItem = { index, node, label, kind, x: 0, y: depth, parent, children: [], order: index };
    items.push(item);
    levels = Math.max(levels, depth + 1);
    const kids = [node.left, node.right].filter((k): k is Node => k !== null);
    if (kids.length === 0) {
      item.x = slot++;
      return index;
    }
    for (const kid of kids) {
      if (items.length >= max) {
        truncated = true;
        break;
      }
      item.children.push(visit(kid, depth + 1, index));
    }
    if (item.children.length === 0) {
      item.x = slot++;
    } else {
      item.x = item.children.reduce((sum, c) => sum + items[c]!.x, 0) / item.children.length;
      // a unary node sits directly above its only child
    }
    return index;
  };
  visit(root, 0, -1);
  return { items, slots: Math.max(1, slot), levels, truncated };
}
