/**
 * The knowledge model: domains, concepts and projects joined together, plus the graph exported as
 * /graph.json. It is the same model that `scripts/validate_manifests.py --graph` writes (node ids
 * `domain:*`, `concept:*`, `project:*`; edge types uses / related / in-domain / broader), computed
 * from the same YAML files, with page URLs added for the site.
 *
 * Any dangling reference fails the build.
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import { conceptUrl, docUrl, domainUrl } from './urls';

export type NodeType = 'domain' | 'concept' | 'project';
export type EdgeType = 'uses' | 'related' | 'in-domain' | 'broader';

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  url: string;
  domain?: string;
  summary?: string;
  path?: string;
  languages?: string[];
  status?: 'working' | 'broken';
  docs?: string | null;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: EdgeType;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface Domain {
  id: string;
  name: string;
  order: number;
  /** 1-based slot in the categorical palette (see --domain-N in tokens.css). */
  hue: number;
  url: string;
  projects: Project[];
  concepts: Concept[];
}

export interface Concept {
  id: string;
  name: string;
  domain: string;
  summary: string;
  broader?: string;
  narrower: string[];
  usedBy: string[];
  url: string;
}

export type Manifest = CollectionEntry<'projects'>['data'];

export interface Project extends Manifest {
  /** URL of the project's docs page, or null when it has none. */
  url: string | null;
}

export interface Knowledge {
  domains: Domain[];
  concepts: Concept[];
  projects: Project[];
  domainById: Map<string, Domain>;
  conceptById: Map<string, Concept>;
  projectById: Map<string, Project>;
  /** Project documented by a docs entry id such as `math-chaos/lorenz-attractor`. */
  projectByDoc: Map<string, Project>;
  graph: Graph;
  /** Undirected adjacency over graph node ids. */
  neighbours: Map<string, Set<string>>;
  languages: string[];
}

let cache: Promise<Knowledge> | undefined;

export function getKnowledge(): Promise<Knowledge> {
  cache ??= build();
  return cache;
}

/** Compare manifest paths part by part, like Python's sorted(Path) in validate_manifests.py. */
function comparePaths(a: string, b: string): number {
  const pa = a.split('/');
  const pb = b.split('/');
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    if (pa[i] !== pb[i]) return pa[i]! < pb[i]! ? -1 : 1;
  }
  return pa.length - pb.length;
}

async function build(): Promise<Knowledge> {
  const [domainEntries, conceptEntries, projectEntries, docEntries] = await Promise.all([
    getCollection('domains'),
    getCollection('concepts'),
    getCollection('projects'),
    getCollection('docs'),
  ]);
  const errors: string[] = [];
  const docIds = new Set(docEntries.map((d) => d.id));

  const domains: Domain[] = domainEntries
    .map((e) => e.data)
    .sort((a, b) => a.order - b.order)
    .map((d, i) => ({ id: d.id, name: d.name, order: d.order, hue: i + 1, url: domainUrl(d.id), projects: [], concepts: [] }));
  const domainById = new Map(domains.map((d) => [d.id, d]));

  const concepts: Concept[] = conceptEntries
    .map((e) => e.data)
    .sort((a, b) => a.order - b.order)
    .map((c) => ({
      id: c.id,
      name: c.name,
      domain: c.domain,
      summary: c.summary,
      broader: c.broader,
      narrower: [],
      usedBy: [],
      url: conceptUrl(c.id),
    }));
  const conceptById = new Map(concepts.map((c) => [c.id, c]));
  for (const c of concepts) {
    const domain = domainById.get(c.domain);
    if (!domain) errors.push(`concept '${c.id}' has unknown domain '${c.domain}'`);
    else domain.concepts.push(c);
    if (c.broader) {
      const broader = conceptById.get(c.broader);
      if (!broader) errors.push(`concept '${c.id}' has unknown broader '${c.broader}'`);
      else broader.narrower.push(c.id);
    }
  }

  const projects: Project[] = projectEntries
    .map((e) => e.data)
    .sort((a, b) => comparePaths(a.path, b.path))
    .map((p) => ({ ...p, url: p.docs ? docUrl(p.docs) : null }));
  const projectById = new Map<string, Project>();
  const projectByDoc = new Map<string, Project>();
  for (const p of projects) {
    if (projectById.has(p.id)) errors.push(`${p.path}/project.yaml: duplicate id '${p.id}'`);
    projectById.set(p.id, p);
  }
  for (const p of projects) {
    const where = `${p.path}/project.yaml`;
    const domain = domainById.get(p.domain);
    if (!domain) errors.push(`${where}: unknown domain '${p.domain}'`);
    else domain.projects.push(p);
    for (const c of p.concepts) {
      const concept = conceptById.get(c);
      if (!concept) errors.push(`${where}: unknown concept '${c}' (add it to knowledge/concepts.yaml)`);
      else concept.usedBy.push(p.id);
    }
    for (const r of p.related) {
      if (r === p.id) errors.push(`${where}: lists itself as related`);
      else if (!projectById.has(r)) errors.push(`${where}: related project '${r}' does not exist`);
    }
    if (p.docs) {
      if (!docIds.has(p.docs)) errors.push(`${where}: docs page '${p.docs}' not found under docs/src/content/docs`);
      else if (projectByDoc.has(p.docs)) errors.push(`${where}: docs page '${p.docs}' is also claimed by '${projectByDoc.get(p.docs)!.id}'`);
      else projectByDoc.set(p.docs, p);
    }
  }
  if (errors.length) {
    throw new Error(`Knowledge model has ${errors.length} error(s):\n  ${errors.join('\n  ')}`);
  }

  // Graph, in the same order and shape as scripts/validate_manifests.py --graph.
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  for (const d of domains) nodes.push({ id: `domain:${d.id}`, type: 'domain', label: d.name, url: d.url });
  for (const c of concepts) {
    nodes.push({ id: `concept:${c.id}`, type: 'concept', label: c.name, domain: c.domain, summary: c.summary, url: c.url });
    edges.push({ source: `concept:${c.id}`, target: `domain:${c.domain}`, type: 'in-domain' });
    if (c.broader) edges.push({ source: `concept:${c.id}`, target: `concept:${c.broader}`, type: 'broader' });
  }
  for (const p of projects) {
    nodes.push({
      id: `project:${p.id}`,
      type: 'project',
      label: p.name,
      path: p.path,
      domain: p.domain,
      summary: p.summary,
      languages: p.languages,
      status: p.status,
      docs: p.docs ?? null,
      url: p.url ?? `/graph/#project:${p.id}`,
    });
    for (const c of p.concepts) edges.push({ source: `project:${p.id}`, target: `concept:${c}`, type: 'uses' });
    for (const r of p.related) {
      const other = projectById.get(r);
      if (p.id < r || !other?.related.includes(p.id)) {
        edges.push({ source: `project:${p.id}`, target: `project:${r}`, type: 'related' });
      }
    }
  }
  const neighbours = new Map<string, Set<string>>(nodes.map((n) => [n.id, new Set<string>()]));
  for (const e of edges) {
    neighbours.get(e.source)!.add(e.target);
    neighbours.get(e.target)!.add(e.source);
  }

  const languages = [...new Set(projects.flatMap((p) => p.languages))].sort((a, b) => a.localeCompare(b));

  return {
    domains,
    concepts,
    projects,
    domainById,
    conceptById,
    projectById,
    projectByDoc,
    graph: { nodes, edges },
    neighbours,
    languages,
  };
}

/** Node ids within `depth` links of `start` (including it). */
export function neighbourhood(k: Knowledge, start: string, depth: number): Set<string> {
  const seen = new Set([start]);
  let frontier = [start];
  for (let i = 0; i < depth; i++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const n of k.neighbours.get(id) ?? []) {
        if (!seen.has(n)) {
          seen.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return seen;
}

/** Related projects in both directions (a manifest may list the relation on one side only). */
export function relatedProjects(k: Knowledge, id: string): Project[] {
  const ids = new Set<string>();
  for (const e of k.graph.edges) {
    if (e.type !== 'related') continue;
    if (e.source === `project:${id}`) ids.add(e.target.slice('project:'.length));
    if (e.target === `project:${id}`) ids.add(e.source.slice('project:'.length));
  }
  return [...ids].map((r) => k.projectById.get(r)!).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}
