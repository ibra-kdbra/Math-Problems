import { useMemo, useState } from 'react';
import { Formula, PanelSection, Presets, Readout, Readouts, Slider, Stage, type ThemeColor } from '../../kit';
import algo from '../_algo/algo.module.css';
import { DrawnCanvas } from '../_algo/DrawnCanvas';
import { fitPlot } from '../_algo/layout';
import { LineChart, type ChartSeries } from '../_algo/LineChart';
import { ChartBlock } from '../_algo/Segmented';
import { Scroller } from '../_algo/Scroller';
import { StageKey } from '../_algo/StageKey';
import { coprimeResidues, factorise, totient, totientTable } from './nt';
import { FULL_SCREEN, type ModeParts } from './common';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', edge: '--stage-edge', accent: '--color-accent', mark: '--domain-2' } as const;
const PLOT_MAX = 500;
const superscript = (e: number) => (e === 1 ? '' : `^{${e}}`);

const EXAMPLES = [
  { id: '36', n: 36, hint: 'Two prime squares: φ(36) = 12.' },
  { id: '97', n: 97, hint: 'A prime p has φ(p) = p − 1.' },
  { id: '128', n: 128, hint: 'A prime power: φ(2ᵏ) = 2ᵏ⁻¹.' },
  { id: '210', n: 210, hint: 'Four distinct primes: φ = 1·2·4·6 = 48.' },
  { id: '360', n: 360, hint: 'Many divisors: φ(360) = 96.' },
];

export function useTotient(_active: boolean): ModeParts {
  const [n, setN] = useState(36);
  const table = useMemo(() => totientTable(PLOT_MAX), []);
  const factors = useMemo(() => factorise(n), [n]);
  const phi = useMemo(() => totient(n), [n]);
  const residues = useMemo(() => coprimeResidues(n), [n]);

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, c: Record<keyof typeof SPEC, ThemeColor>) => {
    const box = fitPlot(w, h, 1, { left: 30, right: 30, top: 30, bottom: 30, hud: 3 });
    const R = box.w / 2;
    const cx = box.x + R;
    const cy = box.y + R;
    const coprime = new Set(residues);
    ctx.strokeStyle = c.edge.css;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    const radius = Math.max(1.6, Math.min(7, (Math.PI * R) / n / 1.6));
    for (let k = 1; k <= n; k++) {
      const a = (2 * Math.PI * k) / n - Math.PI / 2;
      const x = cx + R * Math.cos(a);
      const y = cy + R * Math.sin(a);
      const on = coprime.has(k);
      ctx.fillStyle = on ? c.accent.css : c.muted.alpha(0.45);
      ctx.beginPath();
      ctx.arc(x, y, on ? radius * 1.15 : radius * 0.8, 0, Math.PI * 2);
      ctx.fill();
      if (n <= 40 && R > 120) {
        ctx.fillStyle = on ? c.ink.css : c.muted.css;
        ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(k), cx + (R + 16) * Math.cos(a), cy + (R + 16) * Math.sin(a));
      }
    }
    ctx.fillStyle = c.ink.css;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `650 ${Math.max(16, Math.min(34, R * 0.3))}px "Source Serif 4 Variable", Georgia, serif`;
    ctx.fillText(`φ(${n}) = ${phi}`, cx, cy - 6);
    ctx.fillStyle = c.muted.css;
    ctx.font = '13px Inter Variable, system-ui, sans-serif';
    ctx.fillText(`${phi} of ${n} residues are coprime`, cx, cy + Math.min(24, R * 0.2));
  };

  const series: ChartSeries[] = useMemo(() => {
    const ks = Array.from({ length: PLOT_MAX }, (_, i) => i + 1);
    return [
      { id: 'phi', label: 'φ(k)', color: '--domain-1', xs: ks, ys: ks.map((k) => table[k]!), dots: true, noLine: true, radius: 2.2 },
      { id: 'line', label: 'k − 1 (primes)', color: '--stage-ink-muted', xs: [1, PLOT_MAX], ys: [0.0001, PLOT_MAX - 1], dashed: true, width: 1.2 },
      { id: 'now', label: `φ(${n})`, color: '--domain-2', xs: [n], ys: [phi], dots: true, noLine: true },
    ];
  }, [table, n, phi]);

  const productTex = factors.length ? `\\varphi(${n}) = ${n}${factors.map((f) => `\\left(1-\\tfrac1{${f.p}}\\right)`).join('')} = ${phi}` : `\\varphi(1) = 1`;
  const factorTex = n === 1 ? '1' : factors.map((f) => `${f.p}${superscript(f.e)}`).join('\\cdot ');
  const factorText = n === 1 ? '1' : factors.map((f) => `${f.p}${f.e > 1 ? `^${f.e}` : ''}`).join(' · ');

  return {
    stage: (
      <Stage key="totient" label="The residues 1 to n on a circle, those coprime to n highlighted" aspect="4 / 3" narrowAspect="4 / 5" snapshotName="euler-phi">
        <DrawnCanvas spec={SPEC} draw={draw} deps={[n, phi, residues]} label={`The residues 1 to ${n} on a circle. The ${phi} residues coprime to ${n} are highlighted.`} />
      </Stage>
    ),
    hud: [
      { label: 'φ(n)', value: String(phi) },
      { label: 'Factorisation', value: <span data-testid="phi-factors">{factorText}</span> },
    ],
    formulas: <Formula tex={`\\varphi(n)=n\\prod_{p\\mid n}\\Bigl(1-\\frac1p\\Bigr),\\qquad ${productTex}`} />,
    legend: (
      <StageKey
        items={[
          { color: 'var(--color-accent)', mark: 'dot', label: 'Coprime to n' },
          { color: 'var(--stage-ink-muted)', mark: 'dot', label: 'Shares a factor' },
        ]}
      />
    ),
    controls: (
      <>
        <Presets label="Examples" items={EXAMPLES.map((e) => ({ id: e.id, label: `n = ${e.n}`, hint: e.hint }))} value={EXAMPLES.some((e) => e.n === n) ? String(n) : null} onChange={(id) => setN(Number(id))} />
        <PanelSection title="Number">
          <Slider label="n" value={n} onChange={(v) => setN(Math.round(v))} min={1} max={PLOT_MAX} step={1} decimals={0} hint="Try primes, prime powers and products of two primes." />
        </PanelSection>
      </>
    ),
    readouts: (
      <>
        <Readouts label="Totient">
          <Readout label="Coprime counted" value={String(residues.length)} note={residues.length === phi ? 'agrees with the product formula' : 'differs from the product formula'} />
        </Readouts>
        <p className={algo.note}>
          Coprime residues: {residues.slice(0, 24).join(', ')}
          {residues.length > 24 ? ', …' : ''}
        </p>
        <ChartBlock title="φ(k) for k up to 500: primes sit on the line φ(k) = k − 1; your n is highlighted">
          <LineChart series={series} xLabel="k" yLabel="φ(k)" xDomain={[1, PLOT_MAX]} yDomain={[0, PLOT_MAX]} ariaLabel="Scatter plot of Euler's phi function for k up to 500 with the chosen n highlighted" height="12rem" />
        </ChartBlock>
      </>
    ),
    model: (
      <>
        <p className={algo.formulaCaption}>Euler’s totient</p>
        <Scroller className={algo.formulaRow} label="Formula, scrollable">
          <Formula tex={String.raw`\varphi(n)=\#\{1\le k\le n:\gcd(k,n)=1\}`} display />
        </Scroller>
        <p className={algo.formulaCaption}>For n = {n}</p>
        <Scroller className={algo.formulaRow} label="Formula, scrollable">
          <Formula tex={`${n} = ${factorTex}`} display />
        </Scroller>
        <Scroller className={algo.formulaRow} label="Formula, scrollable">
          <Formula tex={productTex} display />
        </Scroller>
      </>
    ),
    about: 'For a prime p, φ(p^k) = p^(k−1)(p − 1), and φ is multiplicative on coprime arguments. Euler’s theorem, a^φ(n) ≡ 1 (mod n) for coprime a and n, is what the modular-power mode can verify.',
    keys: [FULL_SCREEN],
  };
}
