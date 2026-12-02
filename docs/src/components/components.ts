// Components available to MDX pages. Props are stable: existing pages import from this file.
export { default as Album } from './Album.astro';
export { default as Card } from './Card.astro';
export { default as CardGrid } from './CardGrid.astro';
export { default as CommandChecklist } from './CommandChecklist.astro';
export { default as ControlsTable } from './ControlsTable.astro';
export { default as GroupName } from './GroupName.astro';
export { default as NumberWrapper } from './NumberWrapper.astro';
export { default as TextBlock } from './TextBlock.astro';
export { default as TextNumber } from './TextNumber.astro';
export { default as Math } from './Math.astro';
export { default as JourneyRoadmap } from './JourneyRoadmap.astro';
export { default as Icon } from './Icon.astro';

// General content components: asides, steps, badges, tabs, link cards, file trees, code.
export { default as Aside } from './content/Aside.astro';
export { default as Badge } from './content/Badge.astro';
export { default as Steps } from './content/Steps.astro';
export { default as Tabs } from './content/Tabs.astro';
export { default as TabItem } from './content/TabItem.astro';
export { default as LinkCard } from './content/LinkCard.astro';
export { default as LinkButton } from './content/LinkButton.astro';
export { default as FileTree } from './content/FileTree.astro';
export { default as Code } from './content/Code.astro';

// Academic components (see the "Writing pages" guide).
export * from './academic/index';
