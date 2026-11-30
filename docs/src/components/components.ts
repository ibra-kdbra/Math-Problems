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

// Academic components (see the "Writing pages" guide).
export * from './academic/index';
