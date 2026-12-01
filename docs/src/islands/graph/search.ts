import type { GraphNodeData } from './types';

/** Lower case without accents. */
export const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) if (ch === needle[i] && ++i === needle.length) return true;
  return needle.length === 0;
}

export interface SearchHit {
  node: GraphNodeData;
  score: number;
}

/**
 * Ranks nodes for a query: every word of the query must match the node (its name first, then its summary
 * and domain). Prefix matches of the name rank first, then word starts, substrings and, for longer words,
 * letters in order ("lrnz" finds Lorenz). Ties go to the better connected node.
 */
export function searchNodes(nodes: GraphNodeData[], query: string, domainName: (id: string) => string, limit = 8): SearchHit[] {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const hits: SearchHit[] = [];
  for (const node of nodes) {
    const label = fold(node.label);
    const words = label.split(/[^a-z0-9]+/).filter(Boolean);
    const extra = `${fold(node.summary)} ${fold(domainName(node.domain))} ${node.languages.map(fold).join(' ')}`;
    let score = 0;
    let ok = true;
    for (const token of tokens) {
      if (label.startsWith(token)) score += 100;
      else if (words.some((w) => w.startsWith(token))) score += 70;
      else if (label.includes(token)) score += 45;
      else if (extra.includes(token)) score += 12;
      else if (token.length >= 3 && isSubsequence(token, label)) score += 18;
      else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (label === tokens.join(' ')) score += 80;
    score += node.type === 'domain' ? 6 : node.type === 'project' ? 4 : 0;
    score += Math.log2(1 + node.degree);
    hits.push({ node, score });
  }
  hits.sort((a, b) => b.score - a.score || a.node.label.localeCompare(b.node.label));
  return hits.slice(0, limit);
}
