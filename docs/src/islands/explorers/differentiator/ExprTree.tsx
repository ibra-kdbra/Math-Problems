import { useMemo } from 'react';
import type { Node } from './expr';
import { toText } from './printer';
import { layoutTree } from './tree';
import styles from './differentiator.module.css';

const DX = 44;
const DY = 52;
const PAD = 26;

/**
 * The expression tree as an SVG, built up level by level (the animation is switched off for visitors
 * who prefer reduced motion). Nodes equal to `highlight`, and everything below them, are emphasised.
 */
export function ExprTree({ root, highlight, caption }: { root: Node; highlight: Node | null; caption: string }) {
  const layout = useMemo(() => layoutTree(root), [root]);
  const width = Math.max(1, layout.slots - 1) * DX + PAD * 2;
  const height = (layout.levels - 1) * DY + PAD * 2;
  const offset = ((Math.max(1, layout.slots - 1) - (layout.slots - 1)) * DX) / 2;
  const px = (x: number) => PAD + offset + x * DX;
  const py = (y: number) => PAD + y * DY;

  const inside = useMemo(() => {
    const flags = new Array<boolean>(layout.items.length).fill(false);
    if (!highlight) return flags;
    const mark = (i: number) => {
      flags[i] = true;
      for (const c of layout.items[i]!.children) mark(c);
    };
    layout.items.forEach((item) => {
      if (item.node === highlight) mark(item.index);
    });
    return flags;
  }, [layout, highlight]);

  const text = useMemo(() => toText(root), [root]);
  return (
    <div className={styles.treeScroll} data-testid="expression-tree">
      <svg
        key={root.id}
        className={styles.tree}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${caption}: expression tree of ${text.length > 120 ? `${text.slice(0, 120)}…` : text}, ${layout.items.length} nodes`}
        data-dimmed={highlight ? '' : undefined}
      >
        <g className={styles.edges}>
          {layout.items.map((item) =>
            item.parent < 0 ? null : (
              <line
                key={item.index}
                x1={px(layout.items[item.parent]!.x)}
                y1={py(layout.items[item.parent]!.y)}
                x2={px(item.x)}
                y2={py(item.y)}
                className={styles.edge}
                data-on={inside[item.index] || undefined}
                style={{ animationDelay: `${item.y * 110 + item.index * 8}ms` }}
              />
            ),
          )}
        </g>
        <g>
          {layout.items.map((item) => {
            const w = Math.max(26, item.label.length * 7.2 + 14);
            return (
              <g
                key={item.index}
                className={styles.treeNode}
                data-kind={item.kind}
                data-on={inside[item.index] || undefined}
                transform={`translate(${px(item.x)} ${py(item.y)})`}
                style={{ animationDelay: `${item.y * 110 + item.index * 8}ms` }}
              >
                <rect x={-w / 2} y={-12} width={w} height={24} rx={item.kind === 'operator' ? 12 : 6} />
                <text textAnchor="middle" dominantBaseline="central" y={0.5}>
                  {item.label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      {layout.truncated && <p className={styles.note}>The tree is cut after {layout.items.length} nodes.</p>}
    </div>
  );
}
