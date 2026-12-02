/**
 * JPEG explorer: the project's encoder in the browser. Pick or draw an 8x8 block and follow it through
 * the DCT, the quantisation table scaled by a quality setting, the zig-zag order and the run-length and
 * Huffman code, then back through the inverse DCT; the whole picture is encoded at the same quality, with
 * its real file size and PSNR, and the result can be saved as an ordinary .jpg file.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  Button,
  ButtonRow,
  ExplorerFrame,
  Formula,
  Legend,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  Select,
  Slider,
  Stage,
  useHiDPICanvas,
  useStoredFlag,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import shared from '../_shared/shared.module.css';
import { StagePane, ViewSwitch } from '../_shared/StageView';
import { SAMPLE_IMAGES, imageFromFile, makeImage, type SampleImage } from './images';
import { ANNEX_K_CHROMA, ANNEX_K_LUMA, CHROMA_TABLES, LUMA_TABLES, SAMPLINGS, ZIGZAG, bmpSize, blockSamples, decodeToRgb, encodeJpeg, lumaFactors, psnr, scaleQuantTable, type RgbImage, type Sampling } from './jpeg';
import { BLOCK_PRESETS, analyseBlock, type BlockLab } from './lab';
import styles from './jpeg.module.css';

export const meta: ExplorerMeta = {
  title: 'JPEG explorer',
  summary: 'Follow one 8×8 block through the DCT, quantisation, zig-zag order and Huffman code, then see the whole picture’s file size and PSNR.',
  aspect: '4 / 3',
};

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', accent: '--color-accent', bg: '--stage-bg', surface: '--color-surface' } as const;
const CHANNELS = ['Y (luma)', 'Cb (blue chroma)', 'Cr (red chroma)'];
type View = 'picture' | 'block' | 'code';
const VIEWS = [
  { id: 'picture', label: 'Picture' },
  { id: 'block', label: 'Block' },
  { id: 'code', label: 'Code' },
] as const;
const HUD_KEY = 'mp-explorer-hud-shown';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function formatBytes(n: number): string {
  return n >= 10000 ? `${(n / 1024).toFixed(1)} kB` : `${n} bytes`;
}

// ---- grids ------------------------------------------------------------------------------------

interface CellStyle {
  text: string;
  bg?: string;
  fg?: string;
  title?: string;
  corner?: string;
}

function grayCell(v: number): CellStyle {
  const c = clamp(Math.round(v), 0, 255);
  return { text: String(c), bg: `rgb(${c} ${c} ${c})`, fg: c < 118 ? '#fff' : '#000' };
}

/** A diverging colour: positive in blue, negative in orange, strength by a log scale so small values show. */
function heat(v: number, ref: number): { bg: string } {
  const t = Math.min(1, Math.log1p(Math.abs(v)) / Math.log1p(ref));
  const pct = Math.round(t * 55);
  return { bg: `color-mix(in srgb, var(${v >= 0 ? '--domain-1' : '--domain-2'}) ${pct}%, var(--color-surface))` };
}

function BlockGrid({ title, note, cells, overlay, selected }: { title: string; note?: ReactNode; cells: CellStyle[]; overlay?: ReactNode; selected?: number }) {
  return (
    <figure className={styles.fig}>
      <figcaption className={styles.figCap}>{title}</figcaption>
      <div className={styles.wrap}>
        <table className={styles.grid} aria-label={title}>
          <tbody>
            {Array.from({ length: 8 }, (_, r) => (
              <tr key={r}>
                {cells.slice(r * 8, r * 8 + 8).map((cell, c) => (
                  <td key={c} style={{ background: cell.bg, color: cell.fg } as CSSProperties} title={cell.title} data-corner={cell.corner ? '' : undefined} data-selected={selected === r * 8 + c || undefined}>
                    {cell.corner && <span className={styles.order}>{cell.corner}</span>}
                    {cell.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {overlay}
      </div>
      {note && <p className={styles.figNote}>{note}</p>}
    </figure>
  );
}

function ZigzagPath({ solid }: { solid?: boolean }) {
  const points = ZIGZAG.map((n) => `${(n % 8) + 0.5},${Math.floor(n / 8) + 0.5}`).join(' ');
  return (
    <svg className={[styles.path, solid ? styles.pathSolid : ''].join(' ')} viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}

const fmt1 = (v: number) => (Math.abs(v) < 0.05 ? '0' : v.toFixed(1)).replace('-', '−');
const fmtInt = (v: number) => String(Math.round(v)).replace('-', '−');

// ---- the block editor -------------------------------------------------------------------------

function BlockEditor({ values, onPaint, brush }: { values: number[]; onPaint: (index: number) => void; brush: number }) {
  const [focus, setFocus] = useState(0);
  const painting = useRef(false);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (index: number) => {
    const next = clamp(index, 0, 63);
    setFocus(next);
    cellRefs.current[next]?.focus();
  };
  const onKey = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
    if (step !== undefined) {
      e.preventDefault();
      const col = index % 8;
      if ((e.key === 'ArrowLeft' && col === 0) || (e.key === 'ArrowRight' && col === 7)) return;
      move(index + step);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPaint(index);
    }
  };
  return (
    <figure className={styles.fig}>
      <figcaption className={styles.figCap}>Draw the block: drag to paint with the brush value ({brush})</figcaption>
      <div
        className={styles.wrap}
        onPointerUp={() => (painting.current = false)}
        onPointerLeave={() => (painting.current = false)}
        onPointerMove={(e) => {
          if (!painting.current) return;
          const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
          const idx = el?.closest<HTMLElement>('[data-cell]')?.dataset.cell;
          if (idx !== undefined) onPaint(Number(idx));
        }}
      >
        <table className={styles.grid} aria-label="Block editor: 64 samples, press Enter or Space on a cell to paint it">
          <tbody>
            {Array.from({ length: 8 }, (_, r) => (
              <tr key={r}>
                {Array.from({ length: 8 }, (_, c) => {
                  const i = r * 8 + c;
                  const cell = grayCell(values[i]!);
                  return (
                    <td key={c} style={{ background: cell.bg, color: cell.fg }}>
                      <button
                        type="button"
                        ref={(el) => {
                          cellRefs.current[i] = el;
                        }}
                        className={styles.editCell}
                        data-cell={i}
                        tabIndex={focus === i ? 0 : -1}
                        aria-label={`Row ${r + 1}, column ${c + 1}, value ${Math.round(values[i]!)}`}
                        style={{ color: cell.fg }}
                        onFocus={() => setFocus(i)}
                        onKeyDown={(e) => onKey(e, i)}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          painting.current = true;
                          onPaint(i);
                        }}
                      >
                        {cell.text}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

// ---- the explorer -----------------------------------------------------------------------------

export default function JpegExplorer(_props: ExplorerProps) {
  const [kind, setKind] = useState<SampleImage>('scene');
  const [custom, setCustom] = useState<{ image: RgbImage; name: string } | null>(null);
  const [quality, setQuality] = useState(40);
  const [sampling, setSampling] = useState<Sampling>('4:2:0');
  const [channel, setChannel] = useState(0);
  const [mode, setMode] = useState<'image' | 'draw'>('image');
  const [block, setBlock] = useState({ bx: 13, by: 8 });
  const [drawn, setDrawn] = useState<number[]>(() => BLOCK_PRESETS.find((p) => p.id === 'edge')!.make());
  const [brush, setBrush] = useState(235);
  const [split, setSplit] = useState(50);
  const [fileError, setFileError] = useState('');
  const [view, setView] = useState<View>('picture');
  const [hudShown] = useStoredFlag(HUD_KEY, true);

  const source = useMemo(() => custom?.image ?? makeImage(kind), [custom, kind]);
  const dq = useDeferredValue(quality);
  const ds = useDeferredValue(sampling);
  const enc = useMemo(() => encodeJpeg(source, dq, ds), [source, dq, ds]);
  const decoded = useMemo(() => decodeToRgb(enc), [enc]);
  const wholePsnr = useMemo(() => psnr(source.pixels, 3, decoded, 4, source.width * source.height), [source, decoded]);
  const { h, v } = lumaFactors(enc.sampling);

  // ---- the block under study ------------------------------------------------------------------
  const lumaAcross = Math.ceil(source.width / 8);
  const lumaDown = Math.ceil(source.height / 8);
  const bx = clamp(block.bx, 0, lumaAcross - 1);
  const by = clamp(block.by, 0, lumaDown - 1);
  const quantTables = [enc.components[0].quant, enc.components[1].quant, enc.components[2].quant];

  const lab: BlockLab = useMemo(() => {
    if (mode === 'draw') return analyseBlock(drawn, scaleQuantTable(ANNEX_K_LUMA, enc.quality), 0, LUMA_TABLES);
    const comp = enc.components[channel]!;
    const cx = channel === 0 ? bx : Math.floor(bx / h);
    const cy = channel === 0 ? by : Math.floor(by / v);
    const index = cy * comp.blocksAcross + cx;
    const position = comp.order.indexOf(index);
    const previousDc = position > 0 ? comp.blocks[comp.order[position - 1]!]![0]! : 0;
    const raw = blockSamples(comp.plane, cx * 8, cy * 8);
    return analyseBlock(Array.from(raw, (s) => s + 128), comp.quant, previousDc, channel === 0 ? LUMA_TABLES : CHROMA_TABLES);
  }, [mode, drawn, enc, channel, bx, by, h, v]);

  const table = mode === 'draw' || channel === 0 ? quantTables[0]! : quantTables[1]!;
  const baseTable = mode === 'draw' || channel === 0 ? ANNEX_K_LUMA : ANNEX_K_CHROMA;
  const scale = enc.quality < 50 ? Math.trunc(5000 / enc.quality) : 200 - 2 * enc.quality;

  // ---- stage ------------------------------------------------------------------------------------
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, get2d, metricsRef, metrics } = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const originalCanvas = useRef<HTMLCanvasElement | null>(null);
  const decodedCanvas = useRef<HTMLCanvasElement | null>(null);

  const layout = useCallback(() => {
    const { width, height } = metricsRef.current;
    // Keep the picture clear of the values (top left), the toolbar (top right) and the floating dock (bottom).
    const pad = 12;
    const top = hudShown ? 108 : 56;
    const bottom = width < 540 ? 128 : 80;
    const scaleToFit = Math.max(0.1, Math.min((width - 2 * pad) / source.width, (height - top - bottom) / source.height));
    const w = source.width * scaleToFit;
    const hh = source.height * scaleToFit;
    return { x: (width - w) / 2, y: top + (height - top - bottom - hh) / 2, w, h: hh, scale: scaleToFit };
  }, [metricsRef, source.width, source.height, hudShown]);

  const draw = useCallback(() => {
    const ctx = get2d();
    const t = themeRef.current;
    const { width, height } = metricsRef.current;
    const a = originalCanvas.current;
    const b = decodedCanvas.current;
    if (!ctx || !t.ready || width === 0 || !a || !b) return;
    const c = t.colors;
    const L = layout();
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = L.scale < 1.2;
    const cut = L.x + L.w * (split / 100);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.x, L.y, cut - L.x, L.h);
    ctx.clip();
    ctx.drawImage(a, L.x, L.y, L.w, L.h);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(cut, L.y, L.x + L.w - cut, L.h);
    ctx.clip();
    ctx.drawImage(b, L.x, L.y, L.w, L.h);
    ctx.restore();
    // divider and labels
    ctx.strokeStyle = c.surface.css;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cut, L.y);
    ctx.lineTo(cut, L.y + L.h);
    ctx.stroke();
    ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const chip = (text: string, x: number, align: 'left' | 'right') => {
      const w = ctx.measureText(text).width + 14;
      const left = align === 'left' ? x : x - w;
      ctx.fillStyle = c.bg.alpha(0.78);
      ctx.beginPath();
      ctx.roundRect(left, L.y + L.h - 28, w, 22, 5);
      ctx.fill();
      ctx.fillStyle = c.ink.css;
      ctx.textAlign = 'left';
      ctx.fillText(text, left + 7, L.y + L.h - 17);
    };
    if (split > 12) chip('Original', L.x + 6, 'left');
    if (split < 88) chip(`JPEG, quality ${enc.quality}`, L.x + L.w - 6, 'right');
    // the block under study: its footprint in the picture
    const bw = mode === 'image' && channel > 0 ? 8 * h : 8;
    const bh = mode === 'image' && channel > 0 ? 8 * v : 8;
    const px = mode === 'image' && channel > 0 ? Math.floor(bx / h) * 8 * h : bx * 8;
    const py = mode === 'image' && channel > 0 ? Math.floor(by / v) * 8 * v : by * 8;
    ctx.lineWidth = 3;
    ctx.strokeStyle = c.bg.css;
    ctx.strokeRect(L.x + px * L.scale, L.y + py * L.scale, bw * L.scale, bh * L.scale);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = c.accent.css;
    ctx.strokeRect(L.x + px * L.scale, L.y + py * L.scale, bw * L.scale, bh * L.scale);
  }, [get2d, metricsRef, layout, split, enc.quality, mode, channel, bx, by, h, v]);

  // The two pictures as canvases, rebuilt when they change.
  useEffect(() => {
    const make = (data: ArrayLike<number>, stride: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = source.width;
      canvas.height = source.height;
      const ctx = canvas.getContext('2d')!;
      const image = ctx.createImageData(source.width, source.height);
      for (let i = 0; i < source.width * source.height; i++) {
        image.data[i * 4] = data[i * stride]!;
        image.data[i * 4 + 1] = data[i * stride + 1]!;
        image.data[i * 4 + 2] = data[i * stride + 2]!;
        image.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      return canvas;
    };
    originalCanvas.current = make(source.pixels, 3);
    decodedCanvas.current = make(decoded, 4);
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, decoded]);

  useEffect(() => {
    draw();
  }, [draw, metrics, theme.colors, theme.scheme, view]);

  const pick = useCallback(
    (clientX: number, clientY: number, target: HTMLElement) => {
      const rect = target.getBoundingClientRect();
      const L = layout();
      const ix = (clientX - rect.left - L.x) / L.scale;
      const iy = (clientY - rect.top - L.y) / L.scale;
      if (ix < 0 || iy < 0 || ix >= source.width || iy >= source.height) return;
      setBlock({ bx: clamp(Math.floor(ix / 8), 0, lumaAcross - 1), by: clamp(Math.floor(iy / 8), 0, lumaDown - 1) });
      setMode('image');
    },
    [layout, source.width, source.height, lumaAcross, lumaDown],
  );
  const dragging = useRef(false);
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    pick(e.clientX, e.clientY, e.currentTarget);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragging.current) pick(e.clientX, e.clientY, e.currentTarget);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    setMode('image');
    setBlock({ bx: clamp(bx + step[0]!, 0, lumaAcross - 1), by: clamp(by + step[1]!, 0, lumaDown - 1) });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await imageFromFile(file);
      setCustom({ image, name: file.name });
      setBlock({ bx: Math.floor(image.width / 16), by: Math.floor(image.height / 16) });
      setFileError('');
    } catch {
      setFileError('That file could not be read as a picture.');
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([enc.bytes.slice().buffer], { type: 'image/jpeg' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `picture-q${enc.quality}.jpg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const paint = useCallback((index: number) => {
    setDrawn((d) => {
      if (d[index] === brush) return d;
      const next = d.slice();
      next[index] = brush;
      return next;
    });
  }, [brush]);

  // ---- derived display values ------------------------------------------------------------------
  const maxAc = Math.max(8, ...lab.coefficients.slice(1).map(Math.abs));
  const bmp = bmpSize(source.width, source.height);
  const labTitle =
    mode === 'draw' ? 'Drawn block, luma table' : `Block (${bx}, ${by}), ${CHANNELS[channel]}${channel > 0 && (h > 1 || v > 1) ? `, covering ${8 * h}×${8 * v} pixels` : ''}`;
  const cosineTex = String.raw`F(u,v) = \tfrac14\,C(u)\,C(v)\sum_{x=0}^{7}\sum_{y=0}^{7} f(x,y)\,\cos\tfrac{(2x+1)u\pi}{16}\,\cos\tfrac{(2y+1)v\pi}{16}`;
  const quantTex = String.raw`Q_{uv}\!=\!\mathrm{clamp}_{1..255}\!\left\lfloor \tfrac{Q^{K}_{uv}\,s + 50}{100}\right\rfloor,\ s = \begin{cases}5000/q & q<50\\ 200-2q & q\ge 50\end{cases},\quad\hat F(u,v) = \mathrm{round}\!\left(\tfrac{F(u,v)}{Q_{uv}}\right)`;
  const onPicture = view === 'picture';
  const ratio = bmp / enc.bytes.length;
  const psnrText = Number.isFinite(wholePsnr) ? `${wholePsnr.toFixed(2)} dB` : 'lossless';

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label="The picture before and after JPEG compression, with the chosen block outlined"
          containerRef={stageRef}
          aspect="4 / 3"
          narrowAspect="4 / 5"
          snapshotName="jpeg-comparison"
          snapshot={onPicture}
        >
          <div className={styles.pictureBox} data-hidden={!onPicture || undefined}>
            <canvas
              ref={canvasRef}
              className={styles.canvas}
              role="img"
              tabIndex={0}
              aria-label={`Picture ${source.width} by ${source.height} pixels, original on the left and JPEG at quality ${enc.quality} on the right. Click to choose a block; arrow keys move the chosen block.`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={() => (dragging.current = false)}
              onPointerCancel={() => (dragging.current = false)}
              onKeyDown={onKeyDown}
            />
          </div>
          {view === 'block' && (
            <StagePane label="The block through the codec">
              <h4 className={styles.labTitle}>{labTitle}</h4>
              <div className={styles.labGrid}>
                {mode === 'draw' && <BlockEditor values={drawn} onPaint={paint} brush={brush} />}
                <BlockGrid title="Samples f(x, y)" note="Level shifted by −128 before the transform." cells={lab.samples.map(grayCell)} />
                <BlockGrid title="DCT coefficients F(u, v)" note="The top-left is the DC term, 8 times the mean." cells={lab.coefficients.map((c) => ({ text: fmtInt(c), ...heat(c, maxAc), title: `F = ${c.toFixed(2)}` }))} />
                <BlockGrid
                  title={`Quantisation table, quality ${enc.quality}`}
                  note={`Annex K table, scaled by s = ${scale}%.`}
                  cells={table.map((q, i) => ({ text: String(q), bg: `color-mix(in srgb, var(--domain-4) ${Math.round(Math.min(1, Math.log(q) / Math.log(255)) * 50)}%, var(--color-surface))`, title: `Annex K value ${baseTable[i]}` }))}
                />
                <BlockGrid
                  title="Quantised coefficients, zig-zag path"
                  note={`${lab.nonZero} non-zero AC values; corner numbers give the zig-zag order.`}
                  cells={lab.quantisedGrid.map((q, i) => ({ text: fmtInt(q), ...heat(q, 40), title: `k = ${ZIGZAG.indexOf(i)}`, corner: String(ZIGZAG.indexOf(i)) }))}
                  overlay={<ZigzagPath solid />}
                />
                <BlockGrid title="Reconstructed block" note="Dequantise, inverse DCT, add 128, round, clamp." cells={lab.reconstructed.map(grayCell)} />
                <BlockGrid
                  title={`Error (decoded − original), peak ${lab.maxError.toFixed(1)}`}
                  note={`MSE ${lab.mse.toFixed(2)}, block PSNR ${Number.isFinite(lab.psnr) ? `${lab.psnr.toFixed(1)} dB` : 'lossless'}.`}
                  cells={lab.error.map((e) => ({ text: fmt1(e), ...heat(e, 40) }))}
                />
              </div>
            </StagePane>
          )}
          {view === 'code' && (
            <StagePane label="Run-length and Huffman code of the block">
              <h4 className={styles.labTitle}>
                Entropy code of {labTitle.toLowerCase().startsWith('drawn') ? 'the drawn block' : `block (${bx}, ${by})`}: {lab.bits} bits ({(lab.bits / 8).toFixed(1)} bytes) against {64 * 8} raw
              </h4>
              <div className={styles.scroll}>
                <table className={styles.symbols}>
                  <thead>
                    <tr>
                      <th scope="col">Item</th>
                      <th scope="col">k</th>
                      <th scope="col">Run / size</th>
                      <th scope="col">Value</th>
                      <th scope="col">Huffman code</th>
                      <th scope="col">Extra bits</th>
                      <th scope="col">Bits</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lab.symbols.map((s, i) => (
                      <tr key={i}>
                        <td>{s.kind === 'DC' ? 'DC difference' : s.kind === 'AC' ? 'AC' : s.kind === 'ZRL' ? 'ZRL (16 zeros)' : 'End of block'}</td>
                        <td className={styles.mono}>{s.kind === 'EOB' ? `${s.at}–63` : s.at}</td>
                        <td className={styles.mono}>{s.kind === 'DC' ? `size ${s.category}` : `${s.run} / ${s.category}`}</td>
                        <td className={styles.mono}>{s.kind === 'AC' || s.kind === 'DC' ? fmtInt(s.value) : '–'}</td>
                        <td className={styles.mono}>{s.codeBits.toString(2).padStart(s.codeLength, '0')}</td>
                        <td className={styles.mono}>{s.extraLength > 0 ? s.extraBits.toString(2).padStart(s.extraLength, '0') : '–'}</td>
                        <td className={styles.mono}>{s.codeLength + s.extraLength}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </StagePane>
          )}
        </Stage>
      }
      transport={<ViewSwitch label="View" items={VIEWS} value={view} onChange={setView} />}
      hud={onPicture ? [{ label: 'File size', value: formatBytes(enc.bytes.length) }, { label: 'PSNR', value: psnrText }] : undefined}
      formulas={<Formula tex={cosineTex} />}
      legend={
        onPicture ? (
          <Legend
            label="What is drawn"
            items={[
              { color: 'var(--color-accent)', label: 'Block under study', shape: 'square' },
              { color: 'var(--stage-ink-muted)', label: `Left: original. Right: decoded from ${formatBytes(enc.bytes.length)}`, shape: 'line' },
            ]}
          />
        ) : undefined
      }
      controls={
        <>
          <Presets
            items={SAMPLE_IMAGES.map((s) => ({ id: s.id as string, label: s.label, hint: s.note }))}
            value={custom ? null : kind}
            onChange={(id) => {
              setCustom(null);
              setKind(id as SampleImage);
            }}
            label="Sample pictures"
          />
          <PanelSection title="Compression" summary={`q ${quality}, ${sampling}`}>
            <Slider label="Quality" tex="q" value={quality} onChange={(v) => setQuality(Math.round(v))} min={1} max={100} step={1} decimals={0} hint="50 is the Annex K table itself." />
            <Select label="Chroma subsampling" value={sampling} options={SAMPLINGS.map((s) => ({ value: s, label: s }))} onChange={setSampling} hint="4:2:0: one colour sample per 2×2 pixels." />
            <Slider label="Compare split" value={split} onChange={setSplit} min={0} max={100} step={1} decimals={0} unit="% original" />
            <ButtonRow>
              <Button size="sm" onClick={download}>
                Save as .jpg
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection title="Block" summary={mode === 'draw' ? 'drawn' : `(${bx}, ${by}), ${CHANNELS[channel]!.split(' ')[0]}`}>
            <ViewSwitch
              label="Where the block comes from"
              tone="panel"
              items={[
                { id: 'image', label: 'From the picture' },
                { id: 'draw', label: 'Draw my own' },
              ]}
              value={mode}
              onChange={(m) => {
                setMode(m);
                if (m === 'draw') setView('block');
              }}
            />
            {mode === 'image' ? (
              <>
                <Select label="Channel" value={channel} options={CHANNELS.map((label, value) => ({ value, label }))} onChange={setChannel} />
                <ButtonRow label="Move the block">
                  <Button size="sm" icon="arrow-left" label="Block left" onClick={() => setBlock({ bx: clamp(bx - 1, 0, lumaAcross - 1), by })} />
                  <Button size="sm" icon="arrow-right" label="Block right" onClick={() => setBlock({ bx: clamp(bx + 1, 0, lumaAcross - 1), by })} />
                  <Button size="sm" icon="arrow-up" label="Block up" onClick={() => setBlock({ bx, by: clamp(by - 1, 0, lumaDown - 1) })} />
                  <Button size="sm" icon="arrow-down" label="Block down" onClick={() => setBlock({ bx, by: clamp(by + 1, 0, lumaDown - 1) })} />
                </ButtonRow>
                <p className={styles.stat}>
                  Block column {bx}, row {by} of {lumaAcross}×{lumaDown}
                </p>
              </>
            ) : (
              <>
                <Slider label="Brush value" value={brush} onChange={(x) => setBrush(Math.round(x))} min={0} max={255} step={1} decimals={0} />
                <Presets
                  items={BLOCK_PRESETS.map((p) => ({ id: p.id, label: p.id === 'cosine' ? 'One cosine' : p.label }))}
                  value={null}
                  onChange={(id) => setDrawn(BLOCK_PRESETS.find((p) => p.id === id)!.make().map((x) => clamp(Math.round(x), 0, 255)))}
                  label="Block presets"
                />
              </>
            )}
          </PanelSection>
          <PanelSection title="Your picture" defaultOpen={false} summary={custom ? custom.name : 'sample'}>
            <div className={styles.fileRow}>
              <label htmlFor="jpeg-file" className={shared.textLabel}>
                Use your own picture
              </label>
              <input id="jpeg-file" className={styles.fileInput} type="file" accept="image/*" onChange={(e) => void onFile(e.target.files?.[0])} />
              <p className={shared.textHint}>Scaled to at most 256×192 pixels, kept in your browser.</p>
              {fileError && (
                <p className={shared.textError} role="status">
                  {fileError}
                </p>
              )}
            </div>
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="The whole picture">
          <Readout label="Compression" value={`${ratio.toFixed(1)} : 1`} note={`24-bit BMP: ${formatBytes(bmp)}`} />
          <Readout label="Bits per pixel" value={(enc.bytes.length * 8 / (source.width * source.height)).toFixed(2)} />
          <Readout label="Headers and tables" value={formatBytes(enc.headerBytes)} note={`entropy-coded data: ${formatBytes(enc.entropyBytes)}`} />
        </Readouts>
      }
      model={<Formula display tex={quantTex} />}
      about="The encoder follows the C++ one: RGB to YCbCr (BT.601), chroma averaged over its box, 8×8 blocks shifted by −128, the orthonormal DCT, division by the scaled table, zig-zag order, and the DC difference and (run, size) symbols coded with the Annex K Huffman tables. The file you can save is the one the program would write."
      keys={[
        { keys: 'Click', action: 'Choose a block in the picture' },
        { keys: ['←', '→', '↑', '↓'], action: 'Move the block (picture focused)' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- Static picture shown before the explorer loads (rendered on the server) ----------------------

/** The zig-zag order of an 8x8 block, numbered 0 to 63. */
export function Fallback() {
  const points = ZIGZAG.map((n) => `${(n % 8) * 12 + 10},${Math.floor(n / 8) * 12 + 10}`).join(' ');
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 110 110" preserveAspectRatio="xMidYMid meet" role="img" aria-label="The zig-zag order of the 64 coefficients of an 8 by 8 block, from the top-left DC term to the bottom-right corner">
      <g fill="var(--color-surface-2)" stroke="var(--stage-ink-muted)" strokeOpacity={0.4} strokeWidth={0.3}>
        {Array.from({ length: 64 }, (_, i) => (
          <rect key={i} x={(i % 8) * 12 + 4} y={Math.floor(i / 8) * 12 + 4} width={12} height={12} />
        ))}
      </g>
      <polyline points={points} fill="none" stroke="var(--color-accent)" strokeWidth={1} strokeLinejoin="round" />
      <g fontFamily="var(--font-mono)" fontSize={3.4} fill="var(--stage-ink)" textAnchor="middle">
        {ZIGZAG.map((n, k) => (
          <text key={k} x={(n % 8) * 12 + 10} y={Math.floor(n / 8) * 12 + 11.2}>
            {k}
          </text>
        ))}
      </g>
    </svg>
  );
}
