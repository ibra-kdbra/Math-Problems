/** Plain data handed from the Astro page to the gallery island (everything serialisable). */

export interface CardImage {
  src: string;
  srcset: string;
  width: number;
  height: number;
  alt: string;
}

export interface GalleryProject {
  id: string;
  name: string;
  summary: string;
  domain: string;
  domainName: string;
  /** Short domain name for tight UI (see src/lib/domain-labels.ts). */
  domainLabel: string;
  /** 1-based slot of the domain colour (--domain-N). */
  hue: number;
  languages: string[];
  url: string;
  /** The manifest declares a browser demo that runs on the project's page. */
  demo: boolean;
  /** An interactive explorer exists for the project (src/islands/explorers/<id>). */
  explorer: boolean;
  broken: boolean;
  image: CardImage | null;
  /** A short looping clip played while the card is hovered, focused or (on touch screens) visible. */
  clip: { src: string; type: string } | null;
}

export interface GalleryDomain {
  id: string;
  name: string;
  /** Short name for filter rows, tile labels and chips. */
  label: string;
  /** One line on what the domain covers. */
  blurb: string;
  hue: number;
  url: string;
  projects: number;
  concepts: number;
}
