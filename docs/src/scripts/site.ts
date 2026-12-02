/** Site-wide progressive enhancements, bundled once and loaded on every page. */
import { initCopyButtons } from './copy';
import { initDrawer, initSidebarGroups } from './drawer';
import { initLightbox, initVideos } from './media';
import { initSearch } from './search';
import { initTabs } from './tabs';
import { initTheme } from './theme';
import { initToc } from './toc';
import { initScrollables } from './scrollables';

initTheme();
initDrawer();
initSidebarGroups();
initCopyButtons();
initToc();
initSearch();
initLightbox();
initVideos();
initTabs();
initScrollables();
