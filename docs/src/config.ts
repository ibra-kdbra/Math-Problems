/**
 * Site-wide constants. Every link to the repository is built from these values so that a fork or a
 * rename only needs one change (issue #378).
 */
export const SITE_NAME = 'Math-Problems';
export const SITE_URL = 'https://docs-math.vercel.app';
export const SITE_DESCRIPTION =
  'Programs that implement academic mathematics, from number theory to strange attractors, connected through a knowledge graph of shared concepts.';
export const REPO_SLUG = 'ibra-kdbra/Math-Problems';
export const REPO_URL = `https://github.com/${REPO_SLUG}`;
export const REPO_BRANCH = 'main';
export const ISSUES_URL = `${REPO_URL}/issues`;
export const THIRD_PARTY_URL = `${REPO_URL}/blob/${REPO_BRANCH}/THIRD_PARTY.md`;
export const LICENSE_URL = `${REPO_URL}/blob/${REPO_BRANCH}/LICENSE`;
export const DEFAULT_LOCALE = 'en';

/** Link to a directory of the repository on GitHub. */
export function treeUrl(path: string): string {
  return `${REPO_URL}/tree/${REPO_BRANCH}/${encodePath(path)}`;
}

/** Link to the GitHub editor for a file of the repository. */
export function editUrl(path: string): string {
  return `${REPO_URL}/edit/${REPO_BRANCH}/${encodePath(path)}`;
}

/** Link to a file of the repository on GitHub. */
export function blobUrl(path: string): string {
  return `${REPO_URL}/blob/${REPO_BRANCH}/${encodePath(path)}`;
}

function encodePath(path: string): string {
  return path
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}
