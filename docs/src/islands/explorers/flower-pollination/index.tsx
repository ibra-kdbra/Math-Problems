/**
 * Flower Pollination Algorithm explorer: flowers on a two-variable benchmark landscape, with global
 * pollination by Levy flights towards the best flower and local pollination between random flowers.
 */
import { useState } from 'react';
import { Formula, Presets, Readout, Slider, type ExplorerMeta, type ExplorerProps } from '../../kit';
import algo from '../_algo/algo.module.css';
import { Scroller } from '../_algo/Scroller';
import { SwarmExplorer } from '../_algo/SwarmExplorer';
import { DEFAULT_PARAMS, FlowerEngine, mantegnaSigma, type FlowerParams } from './flower';

export const meta: ExplorerMeta = {
  title: 'Flower pollination swarm',
  summary: 'Flowers pollinate globally with Levy flights towards the best flower, or locally between two random flowers; watch the best value so far fall.',
  aspect: '4 / 3',
};

const PRESETS: readonly { id: string; label: string; hint: string; params: FlowerParams }[] = [
  { id: 'default', label: 'Default', hint: 'The settings of the project: p = 0.8, λ = 1.5.', params: DEFAULT_PARAMS },
  { id: 'global', label: 'Global', hint: 'Almost always a Levy flight towards the best flower.', params: { p: 0.95, gamma: 0.1, lambda: 1.5 } },
  { id: 'local', label: 'Local', hint: 'Mostly local pollination between random flowers.', params: { p: 0.1, gamma: 0.1, lambda: 1.5 } },
  { id: 'heavy', label: 'Heavy tail', hint: 'λ = 0.5: rarer but much longer jumps.', params: { p: 0.8, gamma: 0.1, lambda: 0.5 } },
];

export default function FlowerExplorer(_props: ExplorerProps) {
  const [n, setN] = useState(25);
  const [params, setParams] = useState<FlowerParams>(DEFAULT_PARAMS);
  const [preset, setPreset] = useState<string | null>('default');
  const set = (k: keyof FlowerParams) => (v: number) => {
    setPreset(null);
    setParams((p) => ({ ...p, [k]: v }));
  };
  return (
    <SwarmExplorer<FlowerEngine>
      title={meta.title}
      summary={meta.summary}
      create={(l, seed) => new FlowerEngine(l, n, seed, params)}
      sync={(e) => e.setParams(params)}
      restartKey={String(n)}
      maxGenerations={1000}
      rate={14}
      snapshotName="flower-pollination"
      stageLabel="Flowers on a benchmark landscape"
      subject="swarm"
      kinds={[
        { color: '--domain-2', label: 'Global (Levy flight)' },
        { color: '--domain-1', label: 'Local' },
      ]}
      formula={<Formula tex={String.raw`\text{global: } x_i'=x_i+\gamma\,L(\lambda)\odot(g^\ast-x_i);\quad \text{local: } x_i'=x_i+\varepsilon\,(x_j-x_k)`} />}
      model={
        <>
          <p className={algo.formulaCaption}>Global pollination, with probability p</p>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`x_i'=x_i+\gamma\,L(\lambda)\odot(g^\ast-x_i)`} display />
          </Scroller>
          <p className={algo.formulaCaption}>Local pollination</p>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`x_i'=x_i+\varepsilon\,(x_j-x_k),\ \varepsilon\sim U(0,1)`} display />
          </Scroller>
          <p className={algo.formulaCaption}>Levy step (Mantegna)</p>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`L=\frac{u}{|v|^{1/\lambda}},\quad u\sim N(0,\sigma_u^2),\ v\sim N(0,1)`} display />
          </Scroller>
        </>
      }
      presets={
        <Presets
          items={PRESETS.map(({ id, label, hint }) => ({ id, label, hint }))}
          value={preset}
          onChange={(id) => {
            setPreset(id);
            setParams(PRESETS.find((p) => p.id === id)!.params);
          }}
        />
      }
      parameters={
        <>
          <Slider label="Flowers" tex="n" value={n} onChange={(v) => setN(Math.round(v))} min={5} max={100} step={1} decimals={0} hint="A new population starts a new run." />
          <Slider label="Switch probability" tex="p" value={params.p} onChange={set('p')} min={0} max={1} step={0.01} hint="Chance of global pollination." />
          <Slider label="Global step" tex="\gamma" value={params.gamma} onChange={set('gamma')} min={0.001} max={1} step={0.001} log decimals={3} />
          <Slider label="Levy index" tex="\lambda" value={params.lambda} onChange={set('lambda')} min={0.3} max={2} step={0.01} hint="Smaller: rarer, longer jumps." />
        </>
      }
      extraValues={<Readout label="Levy scale" tex="\sigma_u" value={mantegnaSigma(params.lambda).toFixed(4)} note="0.6966 for λ = 1.5" />}
      about="The steps follow MH_flower_pollination_algorithm.py: every candidate is built from the previous generation, clipped to the box, and replaces its flower when it is not worse. Long segments on the stage are Levy flights; most steps are short."
    />
  );
}

export function Fallback() {
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 100 100" role="img" aria-label="A Levy flight: many short steps and a few long jumps" preserveAspectRatio="xMidYMid meet">
      <polyline points="20,70 24,66 22,60 28,58 30,50 34,52 36,46 70,28 72,32 76,30 80,36" fill="none" stroke="var(--domain-2)" strokeWidth={1.4} strokeLinejoin="round" />
      {[
        [20, 70],
        [36, 46],
        [70, 28],
        [80, 36],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3} fill="var(--domain-5)" />
      ))}
    </svg>
  );
}
