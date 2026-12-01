import { Button } from './Button';
import { Select } from './Select';
import styles from './controls.module.css';

export interface TransportProps {
  playing: boolean;
  onPlayPause: () => void;
  /** Advance one step (shown when given). */
  onStep?: () => void;
  onReset?: () => void;
  speed?: number;
  onSpeedChange?: (speed: number) => void;
  speeds?: readonly number[];
  /** Name of what is being controlled, for example "simulation"; used in button labels. */
  subject?: string;
  disabled?: boolean;
}

const DEFAULT_SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

/** Play/pause, step, reset and speed, as one toolbar. */
export function Transport({ playing, onPlayPause, onStep, onReset, speed = 1, onSpeedChange, speeds = DEFAULT_SPEEDS, subject = 'simulation', disabled }: TransportProps) {
  return (
    <div className={styles.transport} role="toolbar" aria-label={`${subject} playback`}>
      <Button variant="primary" icon={playing ? 'pause' : 'play'} onClick={onPlayPause} disabled={disabled} aria-keyshortcuts="Space">
        {playing ? 'Pause' : 'Play'}
      </Button>
      {onStep && <Button icon="step" label={`Step the ${subject} forward`} onClick={onStep} disabled={disabled || playing} />}
      {onReset && <Button icon="reset" label={`Restart the ${subject}`} onClick={onReset} disabled={disabled} />}
      {onSpeedChange && (
        <div className={styles.transportSpeed}>
          <Select
            label="Speed"
            hideLabel
            value={speed}
            options={speeds.map((s) => ({ value: s, label: `${s}×` }))}
            onChange={onSpeedChange}
          />
        </div>
      )}
    </div>
  );
}
