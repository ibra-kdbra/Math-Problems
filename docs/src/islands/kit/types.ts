import type { ComponentType, ReactNode } from 'react';

/** What every explorer module exports as `meta`. Plain data, readable on the server. */
export interface ExplorerMeta {
  /** Shown as the frame's heading. */
  title: string;
  /** One line under the title (also the static fallback's text and the search snippet). */
  summary: string;
  /** Shape of the stage as `width / height`; the loading placeholder reserves the same space. */
  aspect?: string;
}

export interface ExplorerProps {
  /** Project id the explorer belongs to. */
  id: string;
}

/** The shape of `explorers/<project-id>/index.tsx`. */
export interface ExplorerModule {
  default: ComponentType<ExplorerProps>;
  meta: ExplorerMeta;
  /**
   * Optional server-rendered stand-in shown (and indexed) before the explorer loads, for example an
   * inline SVG picture of the result. Must not touch `window` or `document`.
   */
  Fallback?: ComponentType<Record<string, never>>;
}

export type { ReactNode };
