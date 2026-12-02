/**
 * Site navigation, derived from data rather than hand-written (issues #318 and #372):
 * a "Guides" group for pages that document no project, then one group per mathematical domain
 * (in the order of knowledge/concepts.yaml) listing the pages of the projects in that domain.
 * The same order drives the previous/next links.
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import { t } from '../i18n/ui';
import { getKnowledge } from './knowledge';
import { docUrl } from './urls';

export interface NavLink {
  label: string;
  href: string;
  /** Docs entry id, when the link is a docs page. */
  id?: string;
  /** Extra hint shown in the sidebar (e.g. a status badge). */
  badge?: string;
}

export interface NavGroup {
  key: string;
  label: string;
  /** Overview page of the group (domain pages). */
  href?: string;
  /** 1-based categorical colour slot for domain groups. */
  hue?: number;
  links: NavLink[];
}

export interface Navigation {
  groups: NavGroup[];
  /** Docs pages in reading order, for previous/next links. */
  sequence: NavLink[];
}

const GUIDE_ORDER = [
  'getting-started/introduction',
  'getting-started/quickstart',
  'journey-intro',
  'getting-started/writing-pages',
];

let cache: Promise<Navigation> | undefined;

export function getNavigation(): Promise<Navigation> {
  cache ??= build();
  return cache;
}

function label(entry: CollectionEntry<'docs'>): string {
  return entry.data.navLabel ?? entry.data.title;
}

function byOrderThenLabel(a: CollectionEntry<'docs'>, b: CollectionEntry<'docs'>): number {
  const oa = a.data.order ?? Number.POSITIVE_INFINITY;
  const ob = b.data.order ?? Number.POSITIVE_INFINITY;
  if (oa !== ob) return oa - ob;
  return label(a).localeCompare(label(b));
}

async function build(): Promise<Navigation> {
  const [entries, k] = await Promise.all([getCollection('docs', (e) => !e.data.draft), getKnowledge()]);
  const pages = entries.filter((e) => e.id !== 'index');

  const guides = pages
    .filter((e) => !k.projectByDoc.has(e.id) && (GUIDE_ORDER.includes(e.id) || e.id.startsWith('getting-started/')))
    .sort((a, b) => {
      const ia = GUIDE_ORDER.indexOf(a.id);
      const ib = GUIDE_ORDER.indexOf(b.id);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return byOrderThenLabel(a, b);
    });

  const groups: NavGroup[] = [
    {
      key: 'guides',
      label: t('nav.guides'),
      links: guides.map((e) => ({ label: label(e), href: docUrl(e.id), id: e.id })),
    },
  ];

  for (const domain of k.domains) {
    const domainPages = pages
      .filter((e) => k.projectByDoc.get(e.id)?.domain === domain.id)
      .sort(byOrderThenLabel);
    if (!domainPages.length) continue;
    groups.push({
      key: domain.id,
      label: domain.name,
      href: domain.url,
      hue: domain.hue,
      links: domainPages.map((e) => ({
        label: label(e),
        href: docUrl(e.id),
        id: e.id,
        badge: k.projectByDoc.get(e.id)?.status === 'broken' ? t('project.status.broken') : undefined,
      })),
    });
  }

  // Pages that are neither guides nor attached to a project still get a home.
  const placed = new Set(groups.flatMap((g) => g.links.map((l) => l.id)));
  const others = pages.filter((e) => !placed.has(e.id)).sort(byOrderThenLabel);
  if (others.length) {
    groups.push({
      key: 'more',
      label: t('nav.explore'),
      links: others.map((e) => ({ label: label(e), href: docUrl(e.id), id: e.id })),
    });
  }

  return { groups, sequence: groups.flatMap((g) => g.links) };
}
