import { useCallback, useSyncExternalStore } from 'react';

/** Values that could not be written to localStorage (blocked, private window) live here for the visit. */
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function read(key: string): string {
  const fromMemory = memory.get(key);
  if (fromMemory !== undefined) return fromMemory;
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.storageArea === window.localStorage) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * A boolean the visitor's browser remembers (localStorage, guarded by try/catch, with an in-memory
 * fallback). Server render and hydration use `fallback`; a client-only render reads the stored value
 * at once, so there is no flash. Every component using the same key stays in sync, also across tabs.
 */
export function useStoredFlag(key: string, fallback: boolean): readonly [boolean, (value: boolean) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => '',
  );
  const value = raw === '' ? fallback : raw === '1';
  const set = useCallback(
    (next: boolean) => {
      const text = next ? '1' : '0';
      memory.set(key, text);
      try {
        window.localStorage.setItem(key, text);
      } catch {
        /* blocked storage: the in-memory value still applies for this visit */
      }
      listeners.forEach((l) => l());
    },
    [key],
  );
  return [value, set] as const;
}
