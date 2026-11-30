/** Interface strings for client scripts, rendered into the page from src/i18n/ui.ts by BaseLayout. */
let strings: Record<string, string> | undefined;

export function ui(key: string, fallback: string): string {
  if (!strings) {
    try {
      strings = JSON.parse(document.getElementById('ui-strings')?.textContent ?? '{}') as Record<string, string>;
    } catch {
      strings = {};
    }
  }
  return strings[key] ?? fallback;
}
