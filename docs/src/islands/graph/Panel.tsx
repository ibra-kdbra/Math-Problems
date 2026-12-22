import { useEffect, useMemo, useState } from 'react';
import { DOUBLE_CLICK_MS } from './engine';
import { GraphIcon } from './icons';
import styles from './graph.module.css';
import type { GraphData, GraphLabels, GraphNodeData } from './types';

export interface Relation {
  type: 'uses' | 'related' | 'in-domain' | 'broader';
  /** `out`: the edge starts at this node; `in`: it ends here. */
  dir: 'out' | 'in';
  node: GraphNodeData;
}

interface PanelProps {
  node: GraphNodeData;
  data: GraphData;
  relations: Relation[];
  labels: GraphLabels;
  onSelect: (id: string) => void;
  onClose: () => void;
}

interface Group {
  key: string;
  title: string;
  items: GraphNodeData[];
}

const LIMIT = 10;

function groupRelations(node: GraphNodeData, relations: Relation[], all: GraphNodeData[], labels: GraphLabels): Group[] {
  const pick = (type: Relation['type'], dir: Relation['dir']) => relations.filter((r) => r.type === type && r.dir === dir).map((r) => r.node);
  const sort = (items: GraphNodeData[]) => [...items].sort((a, b) => b.degree - a.degree || a.label.localeCompare(b.label));
  const groups: Group[] = [];
  const add = (key: string, title: string, items: GraphNodeData[]) => {
    if (items.length) groups.push({ key, title, items: sort(items) });
  };
  if (node.type === 'project') {
    add('uses', 'Mathematical concepts', pick('uses', 'out'));
    add('related', 'Related projects', pick('related', 'out').concat(pick('related', 'in')));
  } else if (node.type === 'concept') {
    add('usedBy', 'Projects that use it', pick('uses', 'in'));
    add('broader', 'Broader concept', pick('broader', 'out'));
    add('narrower', 'Narrower concepts', pick('broader', 'in'));
  } else {
    add(
      'projects',
      labels.typeProject,
      all.filter((n) => n.type === 'project' && n.domain === node.domain),
    );
    add(
      'concepts',
      labels.typeConcept,
      all.filter((n) => n.type === 'concept' && n.domain === node.domain),
    );
  }
  return groups;
}

/** The side panel for the selected node: what it is, where it lives, and its neighbours (each one focuses that node). */
export function Panel({ node, data, relations, labels, onSelect, onClose }: PanelProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => groupRelations(node, relations, data.nodes, labels), [node, relations, data.nodes, labels]);
  const domain = data.domains.find((d) => d.id === node.domain);
  const typeLabel = node.type === 'project' ? labels.typeOneProject : node.type === 'concept' ? labels.typeOneConcept : labels.typeOneDomain;
  const hasPage = !node.url.startsWith('/graph/');
  const links = relations.length;
  // The panel can open under the pointer: let the second click of a double click through to the graph.
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSolid(true), DOUBLE_CLICK_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <aside className={styles.panel} aria-label={`${node.label}`} data-graph-panel data-node={node.id} style={solid ? undefined : { pointerEvents: 'none' }}>
      <div className={styles.panelHead} style={{ ['--hue' as string]: `var(--domain-${node.hue})` }}>
        <p className={styles.panelType}>
          <span className={styles.dot} aria-hidden="true" />
          {typeLabel}
          {node.type !== 'domain' && domain && (
            <>
              {' · '}
              <button type="button" className={styles.linkButton} onClick={() => onSelect(`domain:${domain.id}`)}>
                {domain.name}
              </button>
            </>
          )}
        </p>
        <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Close panel" data-graph-close>
          <GraphIcon name="close" size={16} />
        </button>
      </div>
      <h2 className={styles.panelTitle} data-panel-title>
        {node.label}
      </h2>
      {node.summary && <p className={styles.panelSummary}>{node.summary}</p>}
      {(node.languages.length > 0 || node.broken || node.type !== 'project') && (
        <p className={styles.panelMeta}>
          {node.languages.map((l) => (
            <span key={l} className={styles.chip}>
              {l}
            </span>
          ))}
          {node.broken && <span className={`${styles.chip} ${styles.chipWarn}`}>Not building</span>}
          <span className={styles.metaText}>
            {links} {links === 1 ? 'link' : 'links'}
          </span>
        </p>
      )}
      {hasPage && (
        <a className={styles.openLink} href={node.url} data-graph-open>
          {labels.open}
          <GraphIcon name="arrow" size={16} />
        </a>
      )}
      <div className={styles.groups}>
        {groups.map((g) => {
          const shown = expanded[g.key] ? g.items : g.items.slice(0, LIMIT);
          return (
            <section key={g.key} className={styles.group}>
              <h3 className={styles.groupTitle}>
                {g.title} <span className={styles.groupCount}>{g.items.length}</span>
              </h3>
              <ul className={styles.neighbours}>
                {shown.map((n) => (
                  <li key={n.id}>
                    <button type="button" className={styles.neighbour} onClick={() => onSelect(n.id)} style={{ ['--hue' as string]: `var(--domain-${n.hue})` }}>
                      <span className={`${styles.nodeKey} ${styles[`key_${n.type}`]}`} aria-hidden="true" />
                      <span>{n.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {g.items.length > LIMIT && (
                <button type="button" className={styles.more} onClick={() => setExpanded((e) => ({ ...e, [g.key]: !e[g.key] }))} aria-expanded={Boolean(expanded[g.key])}>
                  {expanded[g.key] ? 'Show fewer' : `Show all ${g.items.length}`}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
