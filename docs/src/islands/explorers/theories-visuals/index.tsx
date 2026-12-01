/**
 * Chaos theory visuals explorer: the logistic-map bifurcation diagram with its cobweb and Lyapunov
 * exponent, and the Lorenz system integrated by Euler and by RK4, as in Math_Chaos/Theories_Visuals.
 */
import { useState } from 'react';
import { Button, ButtonRow, type ExplorerMeta, type ExplorerProps } from '../../kit';
import shared from '../_dynamics/shared.module.css';
import { LogisticView } from './LogisticView';
import { LorenzView } from './LorenzView';
import { bifurcationDensity } from './theories';

export const meta: ExplorerMeta = {
  title: 'Chaos theory explorer',
  summary:
    'Zoom into the bifurcation diagram of the logistic map, read the cobweb and the Lyapunov exponent at any r, and compare forward Euler with Runge-Kutta 4 on the Lorenz system.',
  aspect: '4 / 3',
};

type View = 'logistic' | 'lorenz';

export default function TheoriesVisualsExplorer(_props: ExplorerProps) {
  const [view, setView] = useState<View>('logistic');
  const tabs = (
    <ButtonRow label="Choose the system">
      <Button size="sm" pressed={view === 'logistic'} onClick={() => setView('logistic')}>
        Logistic map
      </Button>
      <Button size="sm" pressed={view === 'lorenz'} onClick={() => setView('lorenz')}>
        Lorenz: Euler against RK4
      </Button>
    </ButtonRow>
  );
  return view === 'logistic' ? (
    <LogisticView actions={tabs} title={meta.title} summary="The bifurcation diagram of the logistic map: drag a rectangle to zoom, and move over it to choose r and see its cobweb plot and Lyapunov exponent." />
  ) : (
    <LorenzView actions={tabs} title="Lorenz: Euler against RK4" summary="The Lorenz equations integrated with forward Euler and with the classical Runge-Kutta method at the same step, from the project's start (0, 1, 1.05), and the error of each against a fine reference." />
  );
}

/** The bifurcation diagram for r from 2.4 to 4 as an SVG (computed on the server). */
export function Fallback() {
  const W = 240;
  const H = 135;
  const density = bifurcationDensity({ r0: 2.4, r1: 4, x0: 0, x1: 1 }, W, H, 0.4, 300, 60);
  const rects: string[] = [];
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      if (density[y * W + x]! === 0) {
        x++;
        continue;
      }
      let e = x;
      while (e < W && density[y * W + e]! > 0) e++;
      rects.push(`M${x} ${y}h${e - x}v1h-${e - x}z`);
      x = e;
    }
  }
  return (
    <svg className={shared.fallbackSvg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Bifurcation diagram of the logistic map: a single branch that splits into two, four, eight and finally a band of chaos with narrow windows">
      <path d={rects.join('')} fill="var(--domain-1)" fillOpacity="0.8" />
    </svg>
  );
}
