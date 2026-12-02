import { useCallback, useRef, useState } from 'react';

export interface PlaybackOptions {
  /** Start playing; ignored (the explorer starts paused on a static frame) with reduced motion. */
  autoplay?: boolean;
  speed?: number;
}

export interface Playback {
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  toggle: () => void;
  speed: number;
  setSpeed: (speed: number) => void;
  /** Always the latest values, for use inside animation callbacks without re-subscribing. */
  playingRef: { readonly current: boolean };
  speedRef: { readonly current: number };
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Play/pause and speed state for an explorer. Explorers are created on the client, so the
 * reduced-motion preference is known at the first render: with it, playback starts paused.
 */
export function usePlayback({ autoplay = true, speed: initialSpeed = 1 }: PlaybackOptions = {}): Playback {
  const [playing, setPlayingState] = useState(() => autoplay && !prefersReducedMotion());
  const [speed, setSpeedState] = useState(initialSpeed);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  playingRef.current = playing;
  speedRef.current = speed;
  const setPlaying = useCallback((value: boolean) => {
    playingRef.current = value;
    setPlayingState(value);
  }, []);
  const setSpeed = useCallback((value: number) => {
    speedRef.current = value;
    setSpeedState(value);
  }, []);
  const toggle = useCallback(() => setPlaying(!playingRef.current), [setPlaying]);
  return { playing, setPlaying, toggle, speed, setSpeed, playingRef, speedRef };
}
