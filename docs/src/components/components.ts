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

// General content components (also reachable through the legacy '@astrojs/starlight/components' alias).
export { default as Aside } from './compat/Aside.astro';
export { default as Badge } from './compat/Badge.astro';
export { default as Steps } from './compat/Steps.astro';
export { default as Tabs } from './compat/Tabs.astro';
export { default as TabItem } from './compat/TabItem.astro';
export { default as LinkCard } from './compat/LinkCard.astro';
export { default as LinkButton } from './compat/LinkButton.astro';
export { default as FileTree } from './compat/FileTree.astro';
export { default as Code } from './compat/Code.astro';

// Academic components (see the "Writing pages" guide).
export * from './academic/index';
