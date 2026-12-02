import { Button } from './Button';
import { useContext } from 'react';
import { DockContext } from './frameContext';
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

/**
 * Play/pause, step, reset and speed, as one toolbar. Give it to the `transport` prop of <ExplorerFrame>, which
 * floats it over the bottom of the stage; below 34rem of frame width the Play caption collapses to its icon.
 */
export function Transport({ playing, onPlayPause, onStep, onReset, speed = 1, onSpeedChange, speeds = DEFAULT_SPEEDS, subject = 'simulation', disabled }: TransportProps) {
  const floating = useContext(DockContext);
  return (
    <div className={styles.transport} data-floating={floating || undefined} role="toolbar" aria-label={`${subject} playback`}>
      <Button variant="primary" className={styles.playButton} icon={playing ? 'pause' : 'play'} onClick={onPlayPause} disabled={disabled} aria-keyshortcuts="Space">
        <span className={styles.playLabel}>{playing ? 'Pause' : 'Play'}</span>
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
