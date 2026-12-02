/**
 * Cryptography benchmark explorer: the committed results of the Cryptography-Analysis project (RSA-OAEP and
 * ECDSA from OpenSSL against the post-quantum KEMs and signatures of liboqs, measured with one protocol:
 * 5 warm-up and 100 measured repetitions, median and 95th percentile). Pick an operation, a message size
 * and the algorithms to compare: times, key and signature sizes, and the classical against post-quantum
 * trade-off between bytes on the wire and time.
 */
import { useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, ExplorerFrame, Formula, Legend, PanelSection, Presets, Readout, Readouts, Select, Stage, Toggle, type ExplorerMeta, type ExplorerProps } from '../../kit';
import { DockTools, StagePane, ViewSwitch, useElementWidth } from '../_shared/StageView';
import { BarChart, GROUP_COLOR, Scatter, SizeChart, SIZE_NAMES, arrowNavigation, type BarItem, type PointItem, type SizeItem } from './charts';
import {
  ALGORITHMS,
  ENVIRONMENT,
  GROUPS,
  GROUP_KIND,
  MESSAGE_SIZES,
  ROLES,
  ROWS,
  algorithmInfo,
  formatBytes,
  formatTime,
  rowFor,
  type Group,
  type RoleId,
} from './data';
import styles from './analysis.module.css';

export const meta: ExplorerMeta = {
  title: 'Benchmark explorer',
  summary: 'Times and sizes of classical and post-quantum algorithms, measured with one protocol: filter, compare and see the trade-off between bytes and time.',
  aspect: '4 / 3',
};

type View = 'times' | 'sizes' | 'compare';
const VIEWS = [
  { id: 'times', label: 'Times' },
  { id: 'sizes', label: 'Sizes' },
  { id: 'compare', label: 'Trade-off' },
] as const;
type Kind = 'all' | 'classical' | 'pq';
const CATEGORY_CHOICES: (number | 'none')[] = [1, 2, 3, 5, 'none'];


function csvOf(algorithms: string[]): string {
  const header = 'family,algorithm,operation,message_bytes,iterations,median_us,p95_us,mean_us,min_us,public_key_bytes,secret_key_bytes,ciphertext_or_signature_bytes,library';
  const rows = ROWS.filter((r) => algorithms.includes(r.algorithm)).map((r) =>
    [r.family, r.algorithm, r.operation, r.messageBytes, r.iterations, r.median, r.p95, r.mean, r.min, r.publicKey, r.secretKey, r.output, r.library].join(','),
  );
  return [header, ...rows].join('\n') + '\n';
}

export default function BenchmarkExplorer(_props: ExplorerProps) {
  const [view, setView] = useState<View>('times');
  const [asTable, setAsTable] = useState(false);
  const [groups, setGroups] = useState<Set<Group>>(() => new Set(GROUPS.filter((g) => g !== 'Kyber (round 3)')));
  const [kind, setKind] = useState<Kind>('all');
  const [categories, setCategories] = useState<Set<number | 'none'>>(new Set());
  const [role, setRole] = useState<RoleId>('forward');
  const [size, setSize] = useState<number>(230);
  const [log, setLog] = useState(true);
  const [sort, setSort] = useState<'value' | 'name'>('value');
  const [purpose, setPurpose] = useState<'kem' | 'signature'>('kem');
  const [active, setActive] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageWidth = useElementWidth(stageRef);
  const chartWidth = stageWidth - 48;

  const algorithms = useMemo(
    () =>
      ALGORITHMS.filter((a) => {
        const info = algorithmInfo(a);
        if (!groups.has(info.group)) return false;
        if (kind === 'classical' && !info.classical) return false;
        if (kind === 'pq' && info.classical) return false;
        if (categories.size > 0 && !categories.has(info.category ?? 'none')) return false;
        return true;
      }),
    [groups, kind, categories],
  );

  const bars = useMemo<BarItem[]>(() => {
    const items: BarItem[] = [];
    for (const a of algorithms) {
      const row = rowFor(a, role, size);
      if (!row) continue;
      items.push({ key: a, label: a, group: row.group, classical: row.classical, value: row.median, high: row.p95, text: `${formatTime(row.median)} (${formatTime(row.p95)})` });
    }
    return items.sort((x, y) => (sort === 'value' ? x.value - y.value : x.label.localeCompare(y.label)));
  }, [algorithms, role, size, sort]);

  const sizes = useMemo<SizeItem[]>(() => {
    const items = algorithms.map((a) => {
      const r = algorithmInfo(a);
      return { key: a, label: a, group: r.group, classical: r.classical, publicKey: r.publicKey, secretKey: r.secretKey, output: r.output };
    });
    return items.sort((x, y) => (sort === 'value' ? x.publicKey + x.output - (y.publicKey + y.output) : x.label.localeCompare(y.label)));
  }, [algorithms, sort]);

  const points = useMemo<PointItem[]>(() => {
    const out: PointItem[] = [];
    for (const a of algorithms) {
      const info = algorithmInfo(a);
      const kindOf = GROUP_KIND[info.group];
      if (purpose === 'kem' ? kindOf === 'signature' : kindOf !== 'signature') continue;
      const first = rowFor(a, 'forward', size) ?? rowFor(a, 'forward', 32);
      const second = rowFor(a, 'inverse', size) ?? rowFor(a, 'inverse', 32);
      if (!first || !second) continue;
      out.push({ key: a, label: a, group: info.group, classical: info.classical, category: info.category, bytes: info.publicKey + info.output, time: first.median + second.median });
    }
    return out;
  }, [algorithms, purpose, size]);

  const count = view === 'times' ? bars.length : view === 'sizes' ? sizes.length : points.length;
  const index = Math.min(active, Math.max(0, count - 1));
  const activeName = view === 'times' ? bars[index]?.key : view === 'sizes' ? sizes[index]?.key : points[index]?.key;
  const info = activeName ? algorithmInfo(activeName) : null;
  const activeBar = view === 'times' ? bars[index] : undefined;
  const activeRow = activeName && view === 'times' ? rowFor(activeName, role, size) : undefined;
  const onKeyDown = arrowNavigation(count, index, setActive);

  const toggleGroup = (g: Group) =>
    setGroups((s) => {
      const next = new Set(s);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  const toggleCategory = (c: number | 'none') =>
    setCategories((s) => {
      const next = new Set(s);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });

  const usesMessage = role !== 'keygen' && view !== 'sizes';
  const roleLabel = ROLES.find((r) => r.id === role)!.label;
  const rolesAvailable = ROLES.filter((r) => ROWS.some((row) => (r.members as readonly string[]).includes(row.operation)));

  const download = () => {
    const url = URL.createObjectURL(new Blob([csvOf(algorithms)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cryptography-benchmarks-filtered.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  // The two ends of what is shown: the HUD names one, the panel's Values the other.
  const ends = useMemo(() => {
    if (view === 'times' && bars.length > 1) {
      const first = bars[0]!;
      const last = bars[bars.length - 1]!;
      return { low: { label: 'Fastest', name: first.label, note: formatTime(first.value) }, high: { label: 'Slowest', name: last.label, note: `${formatTime(last.value)}, ${(last.value / first.value).toFixed(0)}× the fastest` } };
    }
    if (view === 'sizes' && sizes.length > 1) {
      const byKey = sizes.slice().sort((a, b) => a.publicKey - b.publicKey);
      const lo = byKey[0]!;
      const hi = byKey[byKey.length - 1]!;
      return { low: { label: 'Smallest key', name: lo.label, note: formatBytes(lo.publicKey) }, high: { label: 'Largest public key', name: hi.label, note: formatBytes(hi.publicKey) } };
    }
    if (view === 'compare' && points.length > 1) {
      const byBytes = points.slice().sort((a, b) => a.bytes - b.bytes);
      const lo = byBytes[0]!;
      const hi = byBytes[byBytes.length - 1]!;
      return { low: { label: 'Fewest bytes', name: lo.label, note: formatBytes(lo.bytes) }, high: { label: 'Most bytes', name: hi.label, note: formatBytes(hi.bytes) } };
    }
    return null;
  }, [view, bars, sizes, points]);

  const list = view === 'times' ? bars : view === 'sizes' ? sizes : points;
  const paneLabel = view === 'times' ? `${roleLabel}: median time per algorithm` : view === 'sizes' ? 'Key and signature sizes per algorithm' : 'Time against bytes on the wire';

  const detail = (
    <section className={styles.detail} aria-live="polite" aria-label="The selected algorithm">
      {info ? (
        <>
          <p className={styles.detailTitle}>
            {info.algorithm}{' '}
            <span className={styles.note}>
              ({info.classical ? 'classical, ' : 'post-quantum, '}
              {info.group}
              {info.category ? `, NIST category ${info.category}` : ''})
            </span>
          </p>
          {view === 'times' && activeBar && activeRow && (
            <p className={styles.detailLine}>
              {roleLabel}: median {formatTime(activeRow.median)}, 95th percentile {formatTime(activeRow.p95)}, mean {formatTime(activeRow.mean)}, fastest {formatTime(activeRow.min)}, over {activeRow.iterations} runs
              {activeRow.messageBytes ? ` of a ${activeRow.messageBytes}-byte message` : ''}.
            </p>
          )}
          <p className={styles.detailLine}>
            Public key {formatBytes(info.publicKey)}, secret key {formatBytes(info.secretKey)}, {info.group === 'ECDSA' || info.group === 'Falcon' || info.group === 'ML-DSA' ? 'signature' : 'ciphertext'} {formatBytes(info.output)}. Measured with {info.library}.
          </p>
          {view === 'compare' && points[index] && (
            <p className={styles.detailLine}>
              Bytes on the wire {formatBytes(points[index]!.bytes)}; time {formatTime(points[index]!.time)}.
            </p>
          )}
        </>
      ) : (
        <p className={styles.detailLine}>Nothing selected.</p>
      )}
    </section>
  );

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label={paneLabel} containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="cryptography-benchmarks" snapshot={!asTable}>
          <StagePane label={asTable ? 'Data table' : paneLabel} hud={2}>
            {detail}
            {count === 0 ? (
              <p className={styles.detailLine}>No algorithm matches the filters, or none was measured for this operation and message size.</p>
            ) : asTable ? (
              <div className={styles.scroll} tabIndex={0} role="group" aria-label="Data table">
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Algorithm</th>
                      <th scope="col">Category</th>
                      {view === 'times' && (
                        <>
                          <th scope="col">Median</th>
                          <th scope="col">95th percentile</th>
                        </>
                      )}
                      {view === 'sizes' && (
                        <>
                          <th scope="col">Public key</th>
                          <th scope="col">Secret key</th>
                          <th scope="col">Ciphertext / signature</th>
                        </>
                      )}
                      {view === 'compare' && (
                        <>
                          <th scope="col">Bytes</th>
                          <th scope="col">Time</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((item, i) => {
                      const a = algorithmInfo(item.key);
                      return (
                        <tr key={item.key} data-active={i === index || undefined} onPointerEnter={() => setActive(i)}>
                          <td>
                            <span className={[styles.swatch, a.classical ? styles.swatchSquare : ''].join(' ')} style={{ background: GROUP_COLOR[a.group] }} aria-hidden="true" />
                            {item.label}
                          </td>
                          <td>{a.category ?? '–'}</td>
                          {view === 'times' && (
                            <>
                              <td className={styles.num}>{formatTime((item as BarItem).value)}</td>
                              <td className={styles.num}>{formatTime((item as BarItem).high ?? 0)}</td>
                            </>
                          )}
                          {view === 'sizes' && (
                            <>
                              <td className={styles.num}>{formatBytes((item as SizeItem).publicKey)}</td>
                              <td className={styles.num}>{formatBytes((item as SizeItem).secretKey)}</td>
                              <td className={styles.num}>{formatBytes((item as SizeItem).output)}</td>
                            </>
                          )}
                          {view === 'compare' && (
                            <>
                              <td className={styles.num}>{formatBytes((item as PointItem).bytes)}</td>
                              <td className={styles.num}>{formatTime((item as PointItem).time)}</td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className={styles.chartBox} role="img" tabIndex={0} aria-label={`${paneLabel}: ${count} algorithms. Use the arrow keys to move through them; the selected one is described above.`} onKeyDown={onKeyDown}>
                {view === 'times' ? (
                  <BarChart width={chartWidth} items={bars} log={log} active={index} onActive={setActive} title={`${roleLabel}${usesMessage && rowFor(bars[0]?.key ?? '', role, size)?.messageBytes ? `, ${size}-byte message` : ''}: median (and 95th percentile)`} unit="time" />
                ) : view === 'sizes' ? (
                  <SizeChart width={chartWidth} items={sizes} log={log} active={index} onActive={setActive} />
                ) : (
                  <Scatter
                    width={chartWidth}
                    items={points}
                    active={index}
                    onActive={setActive}
                    xTitle={purpose === 'kem' ? 'bytes sent: public key + ciphertext' : 'bytes sent: public key + signature'}
                    yTitle={purpose === 'kem' ? 'median time: encapsulate + decapsulate' : 'median time: sign + verify'}
                  />
                )}
              </div>
            )}
          </StagePane>
        </Stage>
      }
      transport={
        <>
          <ViewSwitch
            label="Chart"
            items={VIEWS}
            value={view}
            onChange={(v) => {
              setView(v);
              setActive(0);
            }}
          />
          <DockTools label="Data" items={[{ label: 'Show the values as a table', text: 'Table', pressed: asTable, onClick: () => setAsTable((v) => !v) }]} />
        </>
      }
      hud={[
        { label: 'Algorithms', value: count, decimals: 0 },
        ...(ends ? [{ label: ends.low.label, value: ends.low.name }] : []),
      ]}
      formulas={<Formula tex={String.raw`\text{key establishment: } t = t_{\text{enc}} + t_{\text{dec}},\quad \text{bytes} = |pk| + |ct|`} />}
      legend={
        <>
          <Legend
            label="Algorithm groups (square: classical, circle: post-quantum)"
            items={GROUPS.filter((g) => groups.has(g)).map((g) => ({ color: GROUP_COLOR[g], label: `${g}${g === 'RSA-OAEP' || g === 'ECDSA' ? ' (classical)' : ''}`, shape: g === 'RSA-OAEP' || g === 'ECDSA' ? ('square' as const) : ('dot' as const) }))}
          />
          {view === 'sizes' && <Legend label="Bars" items={SIZE_NAMES.map((n, i) => ({ color: ['var(--domain-1)', 'var(--domain-8)', 'var(--domain-3)'][i]!, label: n, shape: 'square' as const }))} />}
        </>
      }
      controls={
        <>
          <Presets
            items={[
              { id: 'all', label: 'All', hint: 'Classical and post-quantum algorithms together.' },
              { id: 'classical', label: 'Classical', hint: 'RSA and ECDSA, from OpenSSL.' },
              { id: 'pq', label: 'Post-quantum', hint: 'The KEMs and signatures of liboqs.' },
            ]}
            value={kind}
            onChange={(id) => setKind(id as Kind)}
            label="Kind"
          />
          <PanelSection title="Compare" summary={view === 'times' ? roleLabel : view === 'compare' ? (purpose === 'kem' ? 'key establishment' : 'signatures') : 'sizes'}>
            {view === 'times' && <Select label="Operation" value={role} options={rolesAvailable.map((r) => ({ value: r.id as string, label: r.label }))} onChange={(v) => setRole(v as RoleId)} />}
            {view === 'compare' && (
              <Select label="Task" value={purpose} options={[{ value: 'kem', label: 'Key establishment' }, { value: 'signature', label: 'Signatures' }]} onChange={(v) => setPurpose(v as 'kem' | 'signature')} />
            )}
            {(usesMessage || view === 'compare') && (
              <Select label="Message size" value={size} options={MESSAGE_SIZES.map((s) => ({ value: s as number, label: `${s} bytes` }))} onChange={setSize} hint="KEM operations do not depend on it." />
            )}
            {view !== 'compare' && <Toggle label="Logarithmic scale" checked={log} onChange={setLog} />}
            {view !== 'compare' && <Select label="Order" value={sort} options={[{ value: 'value', label: 'By value' }, { value: 'name', label: 'By name' }]} onChange={(v) => setSort(v as 'value' | 'name')} />}
          </PanelSection>
          <PanelSection title="Groups" defaultOpen={false} summary={`${groups.size} of ${GROUPS.length}`}>
            <div className={styles.chips} role="group" aria-label="Algorithm groups">
              {GROUPS.map((g) => (
                <button key={g} type="button" className={styles.chip} aria-pressed={groups.has(g)} onClick={() => toggleGroup(g)}>
                  <span className={[styles.swatch, g === 'RSA-OAEP' || g === 'ECDSA' ? styles.swatchSquare : ''].join(' ')} style={{ background: GROUP_COLOR[g] }} aria-hidden="true" />
                  {g}
                </button>
              ))}
            </div>
          </PanelSection>
          <PanelSection title="Security level" defaultOpen={false} summary={categories.size ? `${categories.size} chosen` : 'any'}>
            <div className={styles.chips} role="group" aria-label="NIST security category">
              {CATEGORY_CHOICES.map((c) => (
                <button key={String(c)} type="button" className={styles.chip} aria-pressed={categories.has(c)} onClick={() => toggleCategory(c)} title={c === 'none' ? 'No category given' : `NIST category ${c}`}>
                  {c === 'none' ? 'no category' : `category ${c}`}
                </button>
              ))}
            </div>
            <p className={styles.note}>None chosen means all. Categories are those of the project’s README.</p>
          </PanelSection>
        </>
      }
      readouts={
        <>
          <Readouts label="Summary of what is shown">
            {ends && <Readout label={ends.high.label} value={ends.high.name} note={ends.high.note} />}
            {ends && <Readout label={ends.low.label} value={ends.low.name} note={ends.low.note} />}
            <Readout label="Measured" value={ALGORITHMS.length} decimals={0} note="algorithms in the committed results" />
          </Readouts>
          <ButtonRow>
            <Button size="sm" onClick={download}>
              Download these rows (CSV)
            </Button>
          </ButtonRow>
          <details className={styles.envDetails}>
            <summary>Machine, compiler and library versions of the run</summary>
            <pre className={styles.env} tabIndex={0}>
              {ENVIRONMENT}
            </pre>
          </details>
        </>
      }
      model={<Formula display tex={String.raw`\text{signatures: } t = t_{\text{sign}} + t_{\text{verify}},\quad \text{bytes} = |pk| + |\sigma|`} />}
      about="The values are the CSV files in the project’s results folder, from one run on one shared machine: compare algorithms measured in the same run and read the p95 whisker as the spread. KEM operations take microseconds and RSA key generation hundreds of milliseconds. The price of the post-quantum schemes is bytes: keys and ciphertexts or signatures one to two orders of magnitude larger."
      keys={[
        { keys: ['↑', '↓'], action: 'Move through the algorithms' },
        { keys: ['Home', 'End'], action: 'First or last' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- Static picture shown before the explorer loads (rendered on the server) ----------------------

/** Key-generation medians of the three families on a logarithmic scale, straight from the committed results. */
export function Fallback() {
  const picks = ['RSA-2048', 'ECDSA-P-256-SHA256', 'ML-KEM-768', 'FrodoKEM-976-AES', 'BIKE-L3', 'Falcon-512', 'ML-DSA-65'];
  const rows = picks.flatMap((a) => {
    const r = ROWS.find((x) => x.algorithm === a && x.operation === 'keygen');
    return r ? [r] : [];
  });
  const lo = Math.log10(Math.min(...rows.map((r) => r.median)) * 0.8);
  const hi = Math.log10(Math.max(...rows.map((r) => r.median)) * 1.2);
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 320 170" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Median key-generation time on a logarithmic scale for RSA-2048, ECDSA P-256, ML-KEM-768, FrodoKEM-976, BIKE-L3, Falcon-512 and ML-DSA-65">
      {rows.map((r, i) => (
        <g key={r.algorithm} transform={`translate(0 ${10 + i * 22})`}>
          <text x={4} y={12} fontSize={9} fill="var(--stage-ink)" fontFamily="var(--font-sans)">
            {r.algorithm.replace('ECDSA-P-256-SHA256', 'ECDSA P-256')}
          </text>
          <rect x={96} y={3} width={Math.max(3, ((Math.log10(r.median) - lo) / (hi - lo)) * 200)} height={12} rx={2} fill={GROUP_COLOR[r.group]} />
        </g>
      ))}
    </svg>
  );
}
