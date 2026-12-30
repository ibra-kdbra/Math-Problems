/**
 * Shareable explorer state.
 *
 * Every kit control (Slider, Select, Toggle, Presets) and the shared switches report their value under a key
 * made from their label. The Share button in the stage toolbar builds a link that holds the values that differ
 * from the explorer's opening state:
 *
 *   /math-chaos/lorenz-attractor/?explore=lorenz-attractor&rho=99.96#explorer
 *
 * An explorer opened from such a link applies them in passes, so each one lands on the right state: switches and
 * selects (they decide which controls exist; three times, because a switch can bring up another one), then presets
 * (they set many values at once), then everything else. A control that appears later (after a mode change) takes its value when it mounts.
 *
 * Values from the address are untrusted: each control decodes and checks its own (numbers are clamped to the
 * slider's range, options and presets must exist) and anything it does not recognise is ignored.
 *
 * A page can also open an explorer already set up (a guided-track step): `initial` holds the same parameters,
 * used when the address has none for this explorer. Once everything has been applied, the provider reports
 * the keys nothing took (`onSettled`), so a misspelt setting shows up in tests instead of being lost.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

/** 0: switches and selects, 1: presets, 2: everything else. */
export type SharePriority = 0 | 1 | 2;

export interface ShareCodec<T> {
  /** The value as text for the address, or null when it has no shareable form. */
  encode: (value: T) => string | null;
  /** The value for a text from the address, or undefined when the text is not valid. */
  decode: (text: string) => T | undefined;
  equal?: (a: T, b: T) => boolean;
}

interface Entry {
  key: string;
  priority: SharePriority;
  read: () => string | null;
  write: (text: string) => void;
  initial: string | null;
}

export interface ShareInfo {
  /** Explorer (project) id. */
  id: string;
  /** Title of the explorer, for the embed code. */
  title: string;
  /** Absolute URL of the page that presents the explorer (the project page). */
  page: string;
  /** Absolute URL of the explorer's embed page. */
  embed: string;
  /** Settings to open with when the address holds none for this explorer, in share-link form ("a=1&b=2"). */
  initial?: string;
}

export interface ShareRegistry extends ShareInfo {
  register: (base: string, priority: SharePriority, read: () => string | null, write: (text: string) => void) => () => void;
  /** The values that differ from the opening state, as query parameters (without `explore`). */
  params: () => URLSearchParams;
}

export const ShareContext = createContext<ShareRegistry | null>(null);

/** The share registry of the surrounding explorer, or null (kit gallery, a control used on its own). */
export function useShare(): ShareRegistry | null {
  return useContext(ShareContext);
}

/** Query parameter that names the explorer a link is for. */
export const EXPLORE_PARAM = 'explore';
const MAX_PARAMS = 64;
/** The passes over a link: this many over the switches, one over the presets, one over the rest. */
const SWITCH_ROUNDS = 3;
const DONE = SWITCH_ROUNDS + 2;
const MAX_VALUE = 400;

/** A short, readable key for a label: "Prandtl number" -> "prandtl-number". */
export function shareKey(label: string): string {
  const slug = label
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug || 'value';
}

/** The values to apply: the page address's for explorer `id` (`?explore=<id>&...`), else the `initial` ones. */
function fromAddress(id: string, initial?: string): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof window === 'undefined') return out;
  let params = new URLSearchParams(window.location.search);
  if (params.get(EXPLORE_PARAM) !== id) {
    if (!initial) return out;
    params = new URLSearchParams(initial);
  }
  for (const [key, value] of params) {
    if (key === EXPLORE_PARAM || key === 'theme' || value.length > MAX_VALUE) continue;
    out.set(key, value);
    if (out.size >= MAX_PARAMS) break;
  }
  return out;
}

/** The link to an explorer in its current state: on its page, or on its embed page. */
export function shareLink(share: ShareRegistry, where: 'page' | 'embed'): string {
  const url = new URL(where === 'page' ? share.page : share.embed);
  const params = share.params();
  url.search = '';
  if ([...params.keys()].length) {
    url.searchParams.set(EXPLORE_PARAM, share.id);
    for (const [key, value] of params) url.searchParams.set(key, value);
  }
  return url.href;
}

export function ShareProvider({ info, onSettled, children }: { info: ShareInfo; onSettled?: (unused: string[]) => void; children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>());
  // The opening value of every key ever seen, so a control that unmounts and mounts again (it moved with a
  // mode change) still compares with where the explorer started.
  const initials = useRef(new Map<string, string | null>());
  const pending = useRef<Map<string, string> | null>(null);
  if (pending.current === null) pending.current = fromAddress(info.id, info.initial);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const [phase, setPhase] = useState(() => (pending.current!.size ? 0 : DONE));
  const [tick, setTick] = useState(0);

  const registry = useMemo<ShareRegistry>(
    () => ({
      ...info,
      register(base, priority, read, write) {
        let key = base;
        for (let n = 2; entries.current.has(key); n++) key = `${base}-${n}`;
        if (!initials.current.has(key)) initials.current.set(key, read());
        const entry: Entry = { key, priority, read, write, initial: initials.current.get(key) ?? null };
        entries.current.set(key, entry);
        if (pending.current!.has(key)) setTick((t) => t + 1);
        return () => {
          if (entries.current.get(key) === entry) entries.current.delete(key);
        };
      },
      params() {
        const out = new URLSearchParams();
        for (const entry of entries.current.values()) {
          const value = entry.read();
          if (value !== null && value !== entry.initial) out.set(entry.key, value);
        }
        return out;
      },
    }),
    // The info strings are fixed for an explorer's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [info.id, info.page, info.embed, info.title, info.initial],
  );

  // Runs after the controls' own effects, so every control that is on screen has registered.
  useEffect(() => {
    const queue = pending.current!;
    // Everything taken already (a preset alone, say): go straight to the last phase, which reports.
    if (!queue.size) {
      if (phase !== DONE) setPhase(DONE);
      return;
    }
    const apply = (pick: (e: Entry) => boolean, consume: boolean) => {
      for (const entry of [...entries.current.values()]) {
        const text = queue.get(entry.key);
        if (text === undefined || !pick(entry)) continue;
        if (consume) queue.delete(entry.key);
        try {
          entry.write(text);
        } catch {
          // A value that an explorer cannot take must never break it.
        }
      }
    };
    if (phase < SWITCH_ROUNDS) {
      apply((e) => e.priority === 0, false);
      setPhase(phase + 1);
    } else if (phase === SWITCH_ROUNDS) {
      apply((e) => e.priority === 1, true);
      setPhase(phase + 1);
    } else {
      apply(() => true, true);
      if (phase !== DONE) setPhase(DONE);
    }
  }, [phase, tick]);

  // A moment after the last pass (controls that mount late take their values on mounting), report what is left.
  useEffect(() => {
    if (phase !== DONE) return;
    const timer = window.setTimeout(() => settled.current?.([...pending.current!.keys()]), 1200);
    return () => window.clearTimeout(timer);
  }, [phase, tick]);

  return <ShareContext.Provider value={registry}>{children}</ShareContext.Provider>;
}

/**
 * Reports a control's value to the surrounding explorer's share registry and takes the value a link holds.
 * Every kit control calls it with its label; nothing else is needed in an explorer.
 */
export function useShareValue<T>(label: string, value: T, onChange: ((value: T) => void) | undefined, codec: ShareCodec<T>, priority: SharePriority = 2) {
  const latest = useRef({ value, onChange, codec });
  latest.current = { value, onChange, codec };
  useShareState(
    typeof onChange === 'function' ? shareKey(label) : null,
    () => latest.current.codec.encode(latest.current.value),
    (text) => {
      const { value: current, onChange: set, codec: c } = latest.current;
      const next = c.decode(text);
      if (next === undefined || !set) return;
      if (c.equal ? c.equal(next, current) : Object.is(next, current)) return;
      set(next);
    },
    priority,
  );
}

/**
 * Shares state that no control shows (a view, a camera) under `key`: `read` gives it as text (null when there is
 * nothing to share), `write` checks a text from a link and applies it. Pass a null key to share nothing.
 */
export function useShareState(key: string | null, read: () => string | null, write: (text: string) => void, priority: SharePriority = 2) {
  const share = useContext(ShareContext);
  const latest = useRef({ read, write });
  latest.current = { read, write };
  useEffect(() => {
    if (!share || !key) return;
    return share.register(
      key,
      priority,
      () => latest.current.read(),
      (text) => latest.current.write(text),
    );
  }, [share, key, priority]);
}

/** Numbers: up to 10 significant figures, clamped to [min, max] when read back. */
export function numberCodec(min = -Infinity, max = Infinity): ShareCodec<number> {
  return {
    encode: (v) => (Number.isFinite(v) ? String(Number(v.toPrecision(10))) : null),
    decode: (text) => {
      if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text.trim())) return undefined;
      const n = Number(text);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
    },
    equal: (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)),
  };
}

/** One of a fixed list of values (select options, switch items, preset ids). */
export function choiceCodec<T extends string | number>(values: readonly T[]): ShareCodec<T | null> {
  return {
    encode: (v) => (v === null || v === undefined ? null : String(v)),
    decode: (text) => values.find((v) => String(v) === text),
  };
}

export const booleanCodec: ShareCodec<boolean> = {
  encode: (v) => (v ? '1' : '0'),
  decode: (text) => (text === '1' || text === 'true' ? true : text === '0' || text === 'false' ? false : undefined),
};
