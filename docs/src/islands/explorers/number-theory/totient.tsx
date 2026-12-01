import { useMemo } from 'react';
import { useState } from 'react';
import { ControlGroup, ExplorerFrame, Formula, Legend, Readout, Readouts, Slider, Stage } from '../../kit';
import algo from '../_algo/algo.module.css';
import { LineChart, type ChartSeries } from '../_algo/LineChart';
import { ChartBlock } from '../_algo/Segmented';
import { useDrawn } from '../_algo/useDrawn';
import { coprimeResidues, factorise, totient, totientTable } from './nt';
import { ModeTabs, SUMMARY, TITLE, type ModeProps } from './common';
import { Scroller } from '../_algo/Scroller';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', edge: '--stage-edge', accent: '--color-accent', mark: '--domain-2' } as const;
const PLOT_MAX = 500;
const superscript = (e: number) => (e === 1 ? '' : `^{${e}}`);

export function TotientMode({ mode, setMode }: ModeProps) {
  const [n, setN] = useState(36);
  const table = useMemo(() => totientTable(PLOT_MAX), []);
  const factors = useMemo(() => factorise(n), [n]);
  const phi = useMemo(() => totient(n), [n]);
  const residues = useMemo(() => coprimeResidues(n), [n]);

  const { ref } = useDrawn(
    SPEC,
    (ctx, w, h, c) => {
      const R = Math.min(w, h) / 2 - 26;
      const cx = w / 2;
      const cy = h / 2;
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
        if (n <= 40) {
          ctx.fillStyle = on ? c.ink.css : c.muted.css;
          ctx.font = '11px JetBrains Mono Variable, ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(k === n ? n : k), cx + (R + 15) * Math.cos(a), cy + (R + 15) * Math.sin(a));
        }
      }
      ctx.fillStyle = c.ink.css;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `650 ${Math.min(34, R * 0.3)}px Source Serif 4 Variable, Georgia, serif`;
      ctx.fillText(`φ(${n}) = ${phi}`, cx, cy - 6);
      ctx.fillStyle = c.muted.css;
      ctx.font = '12px Inter Variable, system-ui, sans-serif';
      ctx.fillText(`${phi} of the ${n} residues are coprime to ${n}`, cx, cy + Math.min(22, R * 0.2));
    },
    [n, phi, residues],
  );

  const series: ChartSeries[] = useMemo(() => {
    const ks = Array.from({ length: PLOT_MAX }, (_, i) => i + 1);
    return [
      { id: 'phi', label: 'φ(k)', color: '--domain-1', xs: ks, ys: ks.map((k) => table[k]!), dots: true, noLine: true, radius: 2.2 },
      { id: 'line', label: 'k − 1 (primes)', color: '--stage-ink-muted', xs: [1, PLOT_MAX], ys: [0.0001, PLOT_MAX - 1], dashed: true, width: 1.2 },
      { id: 'now', label: `φ(${n})`, color: '--domain-2', xs: [n], ys: [phi], dots: true, noLine: true },
    ];
  }, [table, n, phi]);

  const productTex = factors.length
    ? `\\varphi(${n}) = ${n}${factors.map((f) => `\\left(1-\\tfrac1{${f.p}}\\right)`).join('')} = ${phi}`
    : `\\varphi(1) = 1`;
  const factorTex = n === 1 ? '1' : factors.map((f) => `${f.p}${superscript(f.e)}`).join('\\cdot ');

  return (
    <ExplorerFrame
      title={TITLE}
      summary={SUMMARY}
      actions={<ModeTabs mode={mode} setMode={setMode} />}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Euler&rsquo;s totient</p>
            <Formula tex={String.raw`\varphi(n)=\#\{1\le k\le n:\gcd(k,n)=1\}=n\prod_{p\mid n}\Bigl(1-\frac1p\Bigr)`} display />
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>For n = {n}</p>
            <Formula tex={`${n} = ${factorTex}`} display />
            <Formula tex={productTex} display />
          </Scroller>
        </>
      }
      stage={
        <Stage label="The residues 1 to n on a circle, those coprime to n highlighted" aspect="4 / 3" narrowAspect="1 / 1" snapshotName="euler-phi">
          <canvas ref={ref} className={algo.canvas} role="img" aria-label={`The residues 1 to ${n} on a circle. The ${phi} residues coprime to ${n} are highlighted.`} />
        </Stage>
      }
      legend={
        <Legend
          items={[
            { color: 'var(--color-accent)', shape: 'dot', label: 'coprime to n: counted by φ(n)' },
            { color: 'var(--stage-ink-muted)', shape: 'dot', label: 'shares a factor with n' },
          ]}
        />
      }
      readouts={
        <>
          <Readouts label="Totient">
            <Readout label="φ(n)" value={String(phi)} />
            <Readout label="Prime factorisation" value={<span data-testid="phi-factors">{n === 1 ? '1' : factors.map((f) => `${f.p}${f.e > 1 ? `^${f.e}` : ''}`).join(' · ')}</span>} />
            <Readout label="Coprime residues counted" value={String(residues.length)} note={residues.length === phi ? 'agrees with the product formula' : 'differs from the product formula'} />
            <Readout label="Residues" value={residues.slice(0, 48).join(', ') + (residues.length > 48 ? ', …' : '')} wide />
          </Readouts>
          <ChartBlock title="φ(k) for k up to 500: primes sit on the line φ(k) = k − 1, the highlighted point is your n">
            <LineChart series={series} xLabel="k" yLabel="φ(k)" xDomain={[1, PLOT_MAX]} yDomain={[0, PLOT_MAX]} ariaLabel="Scatter plot of Euler's phi function for k up to 500 with the chosen n highlighted" height="15rem" />
          </ChartBlock>
        </>
      }
      controls={
        <ControlGroup title="Number">
          <Slider label="n" value={n} onChange={(v) => setN(Math.round(v))} min={1} max={PLOT_MAX} step={1} decimals={0} hint="Try primes (φ = n − 1), prime powers and products of two primes: φ(pq) = (p − 1)(q − 1)." />
        </ControlGroup>
      }
      footer={
        <p>
          For a prime <Formula tex="p" />, <Formula tex={String.raw`\varphi(p^k)=p^{k-1}(p-1)`} />; <Formula tex={String.raw`\varphi`} /> is multiplicative on coprime arguments. Euler&rsquo;s theorem, <Formula tex={String.raw`a^{\varphi(n)}\equiv 1 \pmod n`} /> for coprime a and n, is what the modular-power panel can verify.
        </p>
      }
    />
  );
}
