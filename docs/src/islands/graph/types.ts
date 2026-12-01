/** Data handed from graph.astro (build-time layout) to the graph island. */
export type NodeType = 'project' | 'concept' | 'domain';
export type EdgeType = 'uses' | 'related' | 'in-domain' | 'broader';

export interface GraphNodeData {
  id: string;
  type: NodeType;
  label: string;
  url: string;
  /** Domain id (a domain node carries its own id). */
  domain: string;
  /** 1-based slot of the domain colour (`--domain-N`). */
  hue: number;
  x: number;
  y: number;
  /** Anchor of the domain cluster, used by the live simulation. */
  ax: number;
  ay: number;
  r: number;
  degree: number;
  summary: string;
  languages: string[];
  broken: boolean;
}

export interface GraphEdgeData {
  s: number;
  t: number;
  type: EdgeType;
}

export interface GraphDomain {
  id: string;
  name: string;
  hue: number;
  projects: number;
  concepts: number;
}

export interface GraphData {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  domains: GraphDomain[];
}

/** Page-provided strings (the site's own wording), so that the island reads like the rest of the page. */
export interface GraphLabels {
  title: string;
  description: string;
  stats: string;
  search: string;
  searchPlaceholder: string;
  noMatch: string;
  filters: string;
  types: string;
  domains: string;
  all: string;
  none: string;
  typeProject: string;
  typeConcept: string;
  typeDomain: string;
  typeOneProject: string;
  typeOneConcept: string;
  typeOneDomain: string;
  open: string;
  zoomIn: string;
  zoomOut: string;
  reset: string;
  canvasLabel: string;
  listView: string;
  legend: string;
  edgeUses: string;
  edgeRelated: string;
  edgeBroader: string;
  edgeInDomain: string;
}
