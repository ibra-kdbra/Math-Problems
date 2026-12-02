# Math-Problems documentation site

The site at <https://docs-math.vercel.app>, built with [Astro](https://astro.build) and the site's
own components. Pages, navigation, project facts, concept pages and the knowledge graph are generated
from the repository's data: the `project.yaml` manifests and `knowledge/concepts.yaml`.

## Requirements

- Node.js 22.23.4 or newer (see `.nvmrc` and `engines` in `package.json`).
- Chromium for Playwright, used at build time to render Mermaid diagrams and by the browser tests.
  On a fresh machine or in CI: `npx playwright install --with-deps chromium`.

## Commands

Run from `docs/`:

| Command | What it does |
| --- | --- |
| `npm ci` | Install the exact dependency versions from `package-lock.json`. |
| `npm run dev` | Development server on <http://localhost:4321>. |
| `npm run build` | `astro check` (types, 0 errors required), `astro build` into `dist/`, then the Pagefind search index. |
| `npm run preview` | Serve `dist/` locally. |
| `npm run test:e2e` | Playwright tests against `dist/` (build first): every page returns 200 with one H1, no console errors, no overflow at 375px and no serious axe violations in both themes; graph, search, navigation and SEO checks. |

Environment variables: `MERMAID_STRICT=1` makes the build fail when Playwright's Chromium is missing
(otherwise Mermaid diagrams fall back to their source with a warning; CI should set it);
`MERMAID_CHROMIUM_PATH` and `PW_CHROMIUM_PATH` point the build and the tests at a specific Chromium;
`BASE_URL` runs the tests against an already running server.

Search only works on a built site (`npm run build && npm run preview`), because the index is
generated after the Astro build.

## Where things live

```
docs/
  astro.config.mjs        Markdown pipeline (remark-math, KaTeX, Mermaid, code blocks), sitemap,
                          redirects
  src/content.config.ts   Content collections: docs pages, project manifests, domains, concepts
  src/content/docs/       Pages; a file's path is its URL (math-chaos/lorenz-attractor.mdx ->
                          /math-chaos/lorenz-attractor/)
  src/lib/knowledge.ts    Joins pages, manifests and concepts; builds the graph (fails on bad refs)
  src/lib/nav.ts          Sidebar groups (Guides + one per domain) and previous/next order
  src/layouts/            BaseLayout (head, SEO, theme) and DocsLayout (header, sidebar, TOC, footer)
  src/components/         Page components (components.ts), academic/ (Theorem, Proof, Algorithm,
                          Figure, Callout...), chart/, graph/, project/, shell/, content/ (Aside, Steps,
                          Tabs, Badge, LinkCard, FileTree, Code)
  src/pages/              Routes: [...slug] (docs pages), concepts/, domains/, graph, graph.json,
                          og/ (Open Graph images), 404
  src/styles/tokens.css   Design tokens (colour, type, spacing, radius, shadow, motion; light and dark)
  src/i18n/ui.ts          Interface strings
  src/assets/imgs/        Screenshots used by <Album> and <Figure>, optimised at build time
  public/imgs/            Files served as is (videos converted from GIFs, posters)
  tests/                  Playwright tests
```

## Writing content

See the "Writing pages" guide on the site (`src/content/docs/getting-started/writing-pages.mdx`):
front matter, linking a page to its project manifest, mathematics with `$...$` and macros,
theorem-like environments, algorithms, figures, Mermaid diagrams and charts.

A project page is attached to its project by the manifest's `docs` field
(`docs: math-chaos/lorenz-attractor`). Its sidebar group, facts panel, build commands, concepts and
graph neighbourhood all come from the manifest, so change the manifest rather than the page.

## Deployment

The site is static: deploy the contents of `dist/` after `npm run build`. Vercel uses
`npm run build` with output directory `dist`; set the Node.js version to 22.x.
