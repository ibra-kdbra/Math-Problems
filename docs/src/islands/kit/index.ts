/**
 * Island toolkit: hooks and components shared by every explorer and demo. See ../README.md.
 *
 *   import { ExplorerFrame, Stage, Slider, Formula, useHiDPICanvas, ... } from '../../kit';
 */
export { Button, type ButtonProps } from './Button';
export { ControlGroup, ButtonRow } from './ControlGroup';
export { ExplorerFrame, type ExplorerFrameProps, type HudItem, type KeyHint } from './ExplorerFrame';
export { Formula, type FormulaProps } from './Formula';
export { Icon, type IconName } from './Icon';
export { Legend, type LegendItem } from './Legend';
export { PanelSection, type PanelSectionProps } from './PanelSection';
export { Presets, type PresetItem, type PresetsProps } from './Presets';
export { Readout, Readouts, type ReadoutProps } from './Readout';
export { SharePopover } from './SharePopover';
export { ShareProvider, numberCodec, choiceCodec, booleanCodec, useShare, useShareState, useShareValue, shareKey, shareLink, type ShareCodec, type ShareInfo, type SharePriority } from './share';
export { Select, type SelectOption, type SelectProps } from './Select';
export { Slider, type SliderProps } from './Slider';
export { Stage, type StageProps } from './Stage';
export { Toggle, type ToggleProps } from './Toggle';
export { Transport, type TransportProps } from './Transport';

export { useAnimationLoop, type AnimationLoopOptions, type Frame } from './hooks/useAnimationLoop';
export { useHiDPICanvas, type CanvasMetrics, type HiDPICanvas } from './hooks/useHiDPICanvas';
export { useInView } from './hooks/useInView';
export { usePageVisible } from './hooks/usePageVisible';
export { usePlayback, type Playback, type PlaybackOptions } from './hooks/usePlayback';
export { useReducedMotion } from './hooks/useReducedMotion';
export { useStoredFlag } from './hooks/useStoredFlag';
export { useSampler } from './hooks/useSampler';
export { SERIES, useColorScheme, useThemeColors, type Theme, type ThemeColor } from './hooks/useThemeColors';
export { useWorker, type WorkerHandle } from './hooks/useWorker';
export type { ExplorerMeta, ExplorerModule, ExplorerProps } from './types';
