/**
 * Firefly Algorithm explorer: a swarm moving on a two-variable benchmark landscape, with the
 * parameters of Unique_Algorithms/FireflyAlgorithm (alpha, beta0, gamma, theta, population).
 */
import { useState } from 'react';
import { ControlGroup, Formula, Slider, type ExplorerMeta, type ExplorerProps } from '../../kit';
import algo from '../_algo/algo.module.css';
import { SwarmExplorer } from '../_algo/SwarmExplorer';
import { DEFAULT_PARAMS, FireflyEngine, type FireflyParams } from './firefly';
import { Scroller } from '../_algo/Scroller';

export const meta: ExplorerMeta = {
  title: 'Firefly algorithm swarm',
  summary:
    'Fireflies move towards every brighter firefly on a two-variable benchmark landscape, with a random step that decays each generation. Change the population, alpha, beta0, gamma and theta and watch the best value so far.',
  aspect: '4 / 3',
};

export default function FireflyExplorer(_props: ExplorerProps) {
  const [n, setN] = useState(25);
  const [params, setParams] = useState<FireflyParams>(DEFAULT_PARAMS);
  const set = (k: keyof FireflyParams) => (v: number) => setParams((p) => ({ ...p, [k]: v }));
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
      kinds={[
        { color: '--domain-1', label: 'last move of a firefly towards brighter ones' },
        { color: '--domain-2', label: 'brightest firefly: random step kept' },
      ]}
      formulas={
        <Scroller className={algo.formulaStack} label="Formula, scrollable">
          <p className={algo.formulaCaption}>Attractiveness and move</p>
          <Formula tex={String.raw`\beta(r)=\beta_0\,e^{-\gamma r^2}`} display />
          <Formula tex={String.raw`x_i\leftarrow x_i+\beta_0e^{-\gamma r_{ij}^2}(x_j-x_i)+\alpha_t\bigl(u-\tfrac12\bigr)\odot(ub-lb),\quad \alpha_t=\alpha_0\theta^{t}`} display />
        </Scroller>
      }
      paramControls={
        <>
          <ControlGroup title="Swarm">
            <Slider label="Fireflies" tex="n" value={n} onChange={(v) => setN(Math.round(v))} min={5} max={100} step={1} decimals={0} hint="Changing the population starts a new run. Each generation costs n evaluations and n² pulls." />
          </ControlGroup>
          <ControlGroup title="Parameters (live)">
            <Slider label="Initial random step" tex="\alpha_0" value={params.alpha0} onChange={set('alpha0')} min={0} max={1} step={0.01} hint="Fraction of the box width." />
            <Slider label="Attractiveness at distance 0" tex="\beta_0" value={params.beta0} onChange={set('beta0')} min={0} max={2} step={0.01} />
            <Slider label="Light absorption (relative)" tex="\gamma L^2" value={params.gammaScale} onChange={set('gammaScale')} min={0.01} max={100} step={0.01} log decimals={2} hint="gamma times the squared box width; 1 is the project's default." />
            <Slider label="Decay of the random step" tex="\theta" value={params.theta} onChange={set('theta')} min={0.9} max={1} step={0.001} decimals={3} hint="theta = 1 keeps the swarm from settling." />
          </ControlGroup>
        </>
      }
      footer={
        <p>
          Same moves as <code>FireflyAlgorithm.py</code>: comparisons use the values from the start of the generation, the pull of every brighter firefly is applied in turn from the dimmest to the brightest, and positions are clipped to the box after each generation.
        </p>
      }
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
