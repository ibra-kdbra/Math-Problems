/** What the swarm explorers need from an algorithm engine. No DOM access. */
export interface SwarmEngine {
  readonly n: number;
  /** Current positions, x then y per individual. */
  readonly x: Float64Array;
  /** Positions before the last generation. */
  readonly prev: Float64Array;
  /** What the last generation did to each individual: 0 nothing drawn, 1..k the kind of move (accepted), 255 rejected. */
  readonly kind: Uint8Array;
  /** 0..1 brightness of each individual. */
  readonly glow: Float32Array;
  gen: number;
  best: { x: number; y: number; f: number };
  readonly bestHistory: number[];
  readonly meanHistory: number[];
  nfev: number;
  step(): void;
}
