/**
 * Flower Pollination Algorithm explorer: flowers on a two-variable benchmark landscape, with global
 * pollination by Levy flights towards the best flower and local pollination between random flowers.
 */
import { useState } from 'react';
import { ControlGroup, Formula, Readout, Readouts, Slider, type ExplorerMeta, type ExplorerProps } from '../../kit';
import algo from '../_algo/algo.module.css';
import { SwarmExplorer } from '../_algo/SwarmExplorer';
import { DEFAULT_PARAMS, FlowerEngine, mantegnaSigma, type FlowerParams } from './flower';
import { Scroller } from '../_algo/Scroller';

export const meta: ExplorerMeta = {
  title: 'Flower pollination swarm',
  summary:
    'Flowers pollinate globally with Levy flights towards the best flower or locally between two random flowers. Change the switch probability, the step scale and the Levy index on a benchmark landscape and watch the best value so far.',
  aspect: '4 / 3',
};

export default function FlowerExplorer(_props: ExplorerProps) {
  const [n, setN] = useState(25);
  const [params, setParams] = useState<FlowerParams>(DEFAULT_PARAMS);
  const set = (k: keyof FlowerParams) => (v: number) => setParams((p) => ({ ...p, [k]: v }));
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
      kinds={[
        { color: '--domain-2', label: 'accepted global pollination (Levy flight)' },
        { color: '--domain-1', label: 'accepted local pollination' },
      ]}
      formulas={
        <Scroller className={algo.formulaStack} label="Formula, scrollable">
          <p className={algo.formulaCaption}>Pollination moves</p>
          <Formula tex={String.raw`\text{global: } x_i'=x_i+\gamma\,L(\lambda)\odot(g^\ast-x_i)\quad(\text{probability } p)`} display />
          <Formula tex={String.raw`\text{local: } x_i'=x_i+\varepsilon\,(x_j-x_k),\ \varepsilon\sim U(0,1)`} display />
          <Formula tex={String.raw`L=\frac{u}{|v|^{1/\lambda}},\quad u\sim N(0,\sigma_u^2),\ v\sim N(0,1)`} display />
        </Scroller>
      }
      paramControls={
        <>
          <ControlGroup title="Population">
            <Slider label="Flowers" tex="n" value={n} onChange={(v) => setN(Math.round(v))} min={5} max={100} step={1} decimals={0} hint="Changing the population starts a new run." />
          </ControlGroup>
          <ControlGroup title="Parameters (live)">
            <Slider label="Switch probability" tex="p" value={params.p} onChange={set('p')} min={0} max={1} step={0.01} hint="Probability of global pollination; the rest is local." />
            <Slider label="Global step scale" tex="\gamma" value={params.gamma} onChange={set('gamma')} min={0.001} max={1} step={0.001} log decimals={3} />
            <Slider label="Levy index" tex="\lambda" value={params.lambda} onChange={set('lambda')} min={0.3} max={2} step={0.01} hint="Smaller index: heavier tail, rarer but longer jumps." />
            <Readouts label="Levy step">
              <Readout label="σᵤ of Mantegna's algorithm" value={mantegnaSigma(params.lambda).toFixed(4)} note="0.6966 for λ = 1.5" />
            </Readouts>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          Same steps as <code>MH_flower_pollination_algorithm.py</code>: every candidate is built from the previous generation, clipped to the box, and replaces its flower when it is not worse. Long segments on the stage are Levy flights; most steps are short.
        </p>
      }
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
