/**
 * Firefly Algorithm explorer: a swarm moving on a two-variable benchmark landscape, with the
 * parameters of Unique_Algorithms/FireflyAlgorithm (alpha, beta0, gamma, theta, population).
 */
import { useState } from 'react';
import { Formula, Presets, Slider, type ExplorerMeta, type ExplorerProps } from '../../kit';
import algo from '../_algo/algo.module.css';
import { Scroller } from '../_algo/Scroller';
import { SwarmExplorer } from '../_algo/SwarmExplorer';
import { DEFAULT_PARAMS, FireflyEngine, type FireflyParams } from './firefly';

export const meta: ExplorerMeta = {
  title: 'Firefly algorithm swarm',
  summary: 'Fireflies move towards brighter ones on a two-variable benchmark landscape; watch the best value so far fall as the random step decays.',
  aspect: '4 / 3',
};

const PRESETS: readonly { id: string; label: string; hint: string; params: FireflyParams }[] = [
  { id: 'default', label: 'Default', hint: 'The settings of FireflyAlgorithm.py.', params: DEFAULT_PARAMS },
  { id: 'explore', label: 'Explore', hint: 'Large random steps that fade slowly: wide search.', params: { alpha0: 0.9, beta0: 1, gammaScale: 1, theta: 0.995 } },
  { id: 'converge', label: 'Converge', hint: 'Small steps that fade fast: the swarm settles early.', params: { alpha0: 0.2, beta0: 1, gammaScale: 1, theta: 0.9 } },
  { id: 'no-decay', label: 'No decay', hint: 'θ = 1: the random step never shrinks.', params: { ...DEFAULT_PARAMS, theta: 1 } },
];

export default function FireflyExplorer(_props: ExplorerProps) {
  const [n, setN] = useState(25);
  const [params, setParams] = useState<FireflyParams>(DEFAULT_PARAMS);
  const [preset, setPreset] = useState<string | null>('default');
  const set = (k: keyof FireflyParams) => (v: number) => {
    setPreset(null);
    setParams((p) => ({ ...p, [k]: v }));
  };
  return (
    <SwarmExplorer<FireflyEngine>
      title={meta.title}
      summary={meta.summary}
      create={(l, seed) => new FireflyEngine(l, n, seed, params)}
      sync={(e) => e.setParams(params)}
      restartKey={String(n)}
      maxGenerations={500}
      rate={6}
      snapshotName="firefly-swarm"
      stageLabel="Fireflies on a benchmark landscape"
      subject="swarm"
      kinds={[
        { color: '--domain-1', label: 'Move towards brighter' },
        { color: '--domain-2', label: 'Brightest: random step' },
      ]}
      formula={<Formula tex={String.raw`x_i\leftarrow x_i+\beta_0e^{-\gamma r_{ij}^2}(x_j-x_i)+\alpha_t\bigl(u-\tfrac12\bigr)\odot(ub-lb),\quad \alpha_t=\alpha_0\theta^{t}`} />}
      model={
        <>
          <p className={algo.formulaCaption}>Attractiveness</p>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\beta(r)=\beta_0\,e^{-\gamma r^2}`} display />
          </Scroller>
          <p className={algo.formulaCaption}>Move of firefly i towards a brighter j</p>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`x_i\leftarrow x_i+\beta_0e^{-\gamma r_{ij}^2}(x_j-x_i)+\alpha_t\bigl(u-\tfrac12\bigr)\odot(ub-lb)`} display />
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
          <Slider label="Fireflies" tex="n" value={n} onChange={(v) => setN(Math.round(v))} min={5} max={100} step={1} decimals={0} hint="A new population starts a new run." />
          <Slider label="Random step" tex="\alpha_0" value={params.alpha0} onChange={set('alpha0')} min={0} max={1} step={0.01} hint="Fraction of the box width." />
          <Slider label="Attractiveness" tex="\beta_0" value={params.beta0} onChange={set('beta0')} min={0} max={2} step={0.01} />
          <Slider label="Light absorption" tex="\gamma L^2" value={params.gammaScale} onChange={set('gammaScale')} min={0.01} max={100} step={0.01} log decimals={2} hint="γ times the squared box width; 1 is the default." />
          <Slider label="Step decay" tex="\theta" value={params.theta} onChange={set('theta')} min={0.9} max={1} step={0.001} decimals={3} />
        </>
      }
      about="The moves follow FireflyAlgorithm.py: comparisons use the values from the start of the generation, and every brighter firefly pulls in turn, from the dimmest to the brightest. Positions are clipped to the box after each generation."
    />
  );
}

export function Fallback() {
  const dots = [
    [30, 40],
    [55, 60],
    [72, 35],
    [48, 25],
    [64, 66],
    [38, 70],
    [80, 54],
  ] as const;
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 100 100" role="img" aria-label="Fireflies scattered over a landscape of rings" preserveAspectRatio="xMidYMid meet">
      {[40, 30, 20, 11].map((r) => (
        <circle key={r} cx={55} cy={52} r={r} fill="none" stroke="var(--domain-4)" strokeOpacity={0.6} />
      ))}
      {dots.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3} fill="var(--domain-1)" />
      ))}
    </svg>
  );
}
