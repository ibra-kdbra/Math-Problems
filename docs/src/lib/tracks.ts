/**
 * Guided tracks: short courses through the projects. A track is a folder in src/content/tracks/ with a
 * `track.yaml` and one `NN-<slug>.mdx` per step; a step opens one explorer already set up (`state`, in
 * share-link form) and ends with a challenge. Build time only.
 *
 *   /tracks/                       every track
 *   /tracks/<track>/               the track's overview and its steps
 *   /tracks/<track>/<step-slug>/   one step
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import { hasExplorer } from '../islands/registry';
import { getKnowledge } from './knowledge';

export interface TrackStep {
  /** Collection id, e.g. iteration-to-chaos/01-logistic-map. */
  id: string;
  track: string;
  slug: string;
  /** 1-based position in the track. */
  n: number;
  url: string;
  entry: CollectionEntry<'trackSteps'>;
  data: CollectionEntry<'trackSteps'>['data'];
  /** The project the explorer belongs to: its name, page and domain colour. */
  project: { name: string; url: string | null; hue?: number };
}

export interface Track {
  id: string;
  title: string;
  summary: string;
  intro?: string;
  order: number;
  url: string;
  steps: TrackStep[];
  minutes: number;
}

let cache: Promise<Track[]> | undefined;

/** Every track, in order, with its steps in reading order. Fails the build on a broken reference. */
export function getTracks(): Promise<Track[]> {
  cache ??= load();
  return cache;
}

async function load(): Promise<Track[]> {
  const [tracks, steps, k] = await Promise.all([getCollection('tracks'), getCollection('trackSteps'), getKnowledge()]);
  const errors: string[] = [];
  const out = tracks.map((t): Track => {
    const own = steps
      .filter((s) => s.id.split('/')[0] === t.id)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((s, i): TrackStep => {
        const file = s.id.split('/')[1]!;
        const slug = file.replace(/^\d+-/, '');
        if (!hasExplorer(s.data.explorer)) errors.push(`tracks/${s.id}: no explorer '${s.data.explorer}'`);
        const project = k.projectById.get(s.data.explorer);
        const domain = project ? k.domainById.get(project.domain) : undefined;
        return {
          id: s.id,
          track: t.id,
          slug,
          n: i + 1,
          url: `/tracks/${t.id}/${slug}/`,
          entry: s,
          data: s.data,
          project: { name: project?.name ?? s.data.explorer, url: project?.url ?? null, hue: domain?.hue },
        };
      });
    if (!own.length) errors.push(`tracks/${t.id}: no steps (add NN-<slug>.mdx files)`);
    return {
      id: t.id,
      title: t.data.title,
      summary: t.data.summary,
      intro: t.data.intro,
      order: t.data.order,
      url: `/tracks/${t.id}/`,
      steps: own,
      minutes: own.reduce((sum, s) => sum + s.data.minutes, 0),
    };
  });
  if (errors.length) throw new Error(`Guided tracks:\n  ${errors.join('\n  ')}`);
  return out.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}
