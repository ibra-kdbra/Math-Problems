/**
 * The programs of the latest GitHub release, for the download buttons of the project pages.
 *
 * `src/data/release.json` lists the files that release holds (`python3 scripts/release.py published` writes it),
 * so a project or platform that has never been published gets no button. The links go through
 * `releases/latest`, which always leads to the newest release: file names carry no version.
 */
import { REPO_URL } from '../config';
import release from '../data/release.json' with { type: 'json' };

export const PLATFORMS = [
  { id: 'windows', name: 'Windows', machine: '64-bit', suffix: 'windows-x64.zip' },
  { id: 'macos', name: 'macOS', machine: 'Apple silicon', suffix: 'macos-arm64.zip' },
  { id: 'linux', name: 'Linux', machine: '64-bit', suffix: 'linux-x64.tar.gz' },
] as const;

export type Platform = (typeof PLATFORMS)[number];

export interface Download {
  platform: Platform;
  url: string;
  bytes: number;
}

export const LATEST_RELEASE_URL = `${REPO_URL}/releases/latest`;

const files: Record<string, number> = release.files;

/** The project's downloads in the latest release, Windows first; empty when it has none. */
export function downloadsOf(projectId: string): Download[] {
  return PLATFORMS.flatMap((platform) => {
    const file = `${projectId}-${platform.suffix}`;
    const bytes = files[file];
    return bytes === undefined ? [] : [{ platform, bytes, url: `${LATEST_RELEASE_URL}/download/${file}` }];
  });
}
