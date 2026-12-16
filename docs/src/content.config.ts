/**
 * Content collections (issue #363).
 *
 * - `docs`: the MDX pages under src/content/docs (one route each, same URL as the file path).
 * - `projects`: every `project.yaml` manifest in the repository, validated against the same rules as
 *   schemas/project.schema.json. A page is joined to its project through the manifest's `docs` field.
 * - `domains` and `concepts`: the vocabulary in knowledge/concepts.yaml.
 * - `tracks` and `trackSteps`: guided tracks under src/content/tracks/<track>/: `track.yaml` and one
 *   `NN-<slug>.mdx` per step, in reading order (see src/lib/tracks.ts).
 *
 * The build fails if a manifest or the vocabulary is malformed; dangling references (unknown concept,
 * domain, related project or docs page) are reported by `src/lib/knowledge.ts`.
 */
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { readManifests, readVocabulary } from './lib/repo-data';

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use a lowercase slug such as lorenz-attractor');

const docs = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/docs' }),
  schema: z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    /** Shorter label for the sidebar and pager; defaults to the title. */
    navLabel: z.string().optional(),
    /** Sort key inside a sidebar group (lower first); defaults to the title. */
    order: z.number().optional(),
    /** Draft pages are built but not listed in navigation, search or the sitemap. */
    draft: z.boolean().default(false),
    /** Hide the "On this page" table of contents. */
    toc: z.boolean().default(true),
    /** Legacy Starlight landing-page fields, accepted so older pages still validate. */
    template: z.enum(['doc', 'splash']).optional(),
    hero: z.unknown().optional(),
  }),
});

const projects = defineCollection({
  loader: async () =>
    readManifests().map(({ path, data }) => ({ ...data, id: String(data.id), path })),
  schema: z.object({
    schema: z.literal(1),
    id: slug,
    path: z.string(),
    name: z.string().min(1),
    summary: z.string().min(20).max(400),
    domain: z.string(),
    languages: z.array(z.string()).min(1),
    build: z.object({
      system: z.enum(['cmake', 'make', 'qmake', 'msbuild', 'gradle', 'go', 'python', 'static', 'manual']),
      commands: z.array(z.string()).optional(),
      requires: z
        .object({
          apt: z.array(z.string()).optional(),
          pip: z.array(z.string()).optional(),
          other: z.array(z.string()).optional(),
        })
        .optional(),
    }),
    run: z.object({ command: z.string(), gui: z.boolean(), headless: z.string().nullable().optional() }),
    test: z.object({ command: z.string() }).nullable().optional(),
    license: z.string(),
    upstream: z
      .object({ url: z.url(), author: z.string(), ref: z.string().optional() })
      .nullable()
      .optional(),
    vendored: z
      .array(z.object({ path: z.string(), name: z.string(), license: z.string(), url: z.string().optional() }))
      .optional(),
    concepts: z.array(z.string()).min(1),
    related: z.array(z.string()).default([]),
    docs: z.string().optional(),
    /** A browser demo the docs embed on the page (copied to /demos/<id>/ by scripts/prepare-demos.mjs). */
    demo: z
      .object({
        root: z.string().default('.'),
        entry: z.string(),
        include: z.array(z.string()).optional(),
        exclude: z.array(z.string()).optional(),
        poster: z.string().optional(),
        aspect: z.string().regex(/^[0-9]+(\.[0-9]+)? ?\/ ?[0-9]+(\.[0-9]+)?$/).default('16 / 10'),
      })
      .optional(),
    ci: z.record(z.string(), z.unknown()).optional(),
    status: z.enum(['working', 'broken']),
  }),
});

const domains = defineCollection({
  loader: async () => readVocabulary().domains.map((d, index) => ({ ...d, order: index })),
  schema: z.object({ id: slug, name: z.string().min(1), order: z.number() }),
});

const concepts = defineCollection({
  loader: async () => readVocabulary().concepts.map((c, index) => ({ ...c, order: index })),
  schema: z.object({
    id: slug,
    name: z.string().min(1),
    domain: z.string(),
    summary: z.string().min(1),
    broader: z.string().optional(),
    order: z.number(),
  }),
});

const tracks = defineCollection({
  loader: glob({ pattern: '*/track.yaml', base: './src/content/tracks', generateId: ({ entry }) => entry.split('/')[0]! }),
  schema: z.object({
    title: z.string().min(1),
    /** One sentence: what the reader will understand at the end. */
    summary: z.string().min(1).max(240),
    order: z.number(),
    /** A few sentences (Markdown) for the track's overview page. */
    intro: z.string().optional(),
  }),
});

const trackSteps = defineCollection({
  loader: glob({ pattern: '*/[0-9][0-9]-*.mdx', base: './src/content/tracks' }),
  schema: z.object({
    title: z.string().min(1),
    summary: z.string().min(1).max(240),
    /** The explorer the step opens: a folder in src/islands/explorers/. */
    explorer: slug,
    /** The explorer's settings for the step, in share-link form ("presets=periodic&rayleigh-number=100.5"). */
    state: z.string().optional(),
    minutes: z.number().int().min(1).max(30),
    /** The challenge (inline Markdown and math), then an optional hint and answer. */
    try: z.string().min(1),
    hint: z.string().optional(),
    answer: z.string().optional(),
  }),
});

export const collections = { docs, projects, domains, concepts, tracks, trackSteps };
