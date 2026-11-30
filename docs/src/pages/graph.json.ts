/**
 * /graph.json: the knowledge graph (issue #385). Same model as
 * `python3 scripts/validate_manifests.py --graph FILE` (nodes: domains, concepts, projects; edges:
 * uses, related, in-domain, broader), plus each node's page URL on this site.
 */
import type { APIRoute } from 'astro';
import { getKnowledge } from '../lib/knowledge';

export const GET: APIRoute = async () => {
  const { graph } = await getKnowledge();
  const body = {
    $schema: '/graph.schema.json',
    version: 1,
    nodes: graph.nodes,
    edges: graph.edges,
  };
  return new Response(JSON.stringify(body, null, 1) + '\n', {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
