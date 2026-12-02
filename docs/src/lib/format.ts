import { t } from '../i18n/ui';

const BUILD_SYSTEMS: Record<string, string> = {
  cmake: 'CMake',
  make: 'Make',
  qmake: 'qmake (Qt)',
  msbuild: 'MSBuild (Visual Studio)',
  gradle: 'Gradle',
  go: 'Go modules',
  python: 'Python (pip)',
};

export function buildSystemLabel(system: string): string {
  if (system === 'static') return t('buildsystem.static');
  if (system === 'manual') return t('buildsystem.manual');
  return BUILD_SYSTEMS[system] ?? system;
}

/** SPDX page for a license identifier, when it is a plain SPDX id. */
export function licenseUrl(id: string): string | undefined {
  if (!/^[A-Za-z0-9.+-]+$/.test(id) || id.startsWith('LicenseRef-') || id === 'NOASSERTION') return undefined;
  return `https://spdx.org/licenses/${id}.html`;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
