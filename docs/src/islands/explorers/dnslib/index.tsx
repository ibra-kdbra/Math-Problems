/**
 * dnslib explorer: build a DNS query or response, see the bytes with every field highlighted and the
 * compression pointers drawn as arrows, or paste hex and see it decoded, with the first problem marked at
 * its byte. The encoder and the decoder follow the project's C++ library: whole-suffix compression, a
 * decompressor that only follows pointers strictly backwards, EDNS(0) and the record types it knows.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Button,
  ButtonRow,
  ExplorerFrame,
  Formula,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  Select,
  Slider,
  Stage,
  Toggle,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { TextField } from '../_shared/TextField';
import { StagePane, ViewSwitch } from '../_shared/StageView';
import {
  baseForm,
  blankRecord,
  buildMessage,
  FORM_TYPES,
  nextKey,
  PRESETS,
  RDATA_SYNTAX,
  type Form,
  type RecordForm,
} from './builder';
import { DnsError, OPCODE_NAMES, decode, encode, hex, messageToDig, messageToString, parseHex, rcodeToString, type Message, type Span, type SpanKind } from './dns';
import styles from './dns.module.css';

const BLANK_HEX_NOTE = 'Bytes in hexadecimal, separated by spaces or not; 0x and \\x prefixes and commas are accepted.';

export const meta: ExplorerMeta = {
  title: 'DNS message explorer',
  summary: 'Compose a DNS message and read its bytes, every field highlighted and every compression pointer an arrow, or paste hex and see it decoded.',
  aspect: '4 / 3',
};

// ---- hex view geometry -------------------------------------------------------------------------

const CELL_W = 24;
const CELL_H = 24;
const PITCH_X = 26;
const PITCH_Y = 38;
const GUTTER = 44;
const TOP = 22;

const KIND_CLASS: Record<SpanKind, string> = {
  id: styles.kindId!,
  flags: styles.kindFlags!,
  count: styles.kindCount!,
  label: styles.kindLabel!,
  root: styles.kindRoot!,
  pointer: styles.kindPointer!,
  type: styles.kindType!,
  class: styles.kindClass!,
  ttl: styles.kindTtl!,
  rdlength: styles.kindRdlength!,
  rdata: styles.kindRdata!,
  option: styles.kindOption!,
};

const KEY: [SpanKind, string][] = [
  ['id', 'ID'],
  ['flags', 'Flags'],
  ['count', 'Counts'],
  ['label', 'Name label'],
  ['pointer', 'Compression pointer'],
  ['root', 'Name end'],
  ['type', 'Type'],
  ['class', 'Class'],
  ['ttl', 'TTL'],
  ['rdlength', 'RDLENGTH'],
  ['rdata', 'Record data'],
  ['option', 'EDNS option'],
];

const VIEWS = [
  { id: 'bytes', label: 'Bytes' },
  { id: 'fields', label: 'Fields' },
  { id: 'dig', label: 'Dig' },
] as const;

interface HexViewProps {
  bytes: number[];
  spans: Span[];
  errorOffset: number;
  active: number | null;
  cursor: number;
  cols: number;
  scale: number;
  onActive: (span: number | null, byte: number | null) => void;
}

function geometry(cols: number, count: number) {
  const gap = cols === 16 ? 8 : 0;
  const ascii = cols === 16;
  const gridW = cols * PITCH_X + gap;
  const asciiX = GUTTER + gridW + 14;
  const width = ascii ? asciiX + cols * 8 + 8 : GUTTER + gridW + 6;
  const rows = Math.max(1, Math.ceil(count / cols));
  const height = TOP + rows * PITCH_Y;
  const pos = (i: number) => {
    const col = i % cols;
    return { x: GUTTER + col * PITCH_X + (cols === 16 && col >= 8 ? 8 : 0), y: TOP + Math.floor(i / cols) * PITCH_Y };
  };
  return { width, height, pos, asciiX, ascii };
}

function HexView({ bytes, spans, errorOffset, active, cursor, cols, scale, onActive }: HexViewProps) {
  const g = geometry(cols, bytes.length);
  const spanOf = useMemo(() => {
    const map = new Array<number>(bytes.length).fill(-1);
    spans.forEach((s, k) => {
      for (let i = s.start; i < s.end && i < bytes.length; i++) map[i] = k;
    });
    return map;
  }, [bytes.length, spans]);
  const activeSpan = active !== null ? spans[active] : undefined;
  const lastCovered = spans.reduce((m, s) => Math.max(m, s.end), 0);

  return (
    <svg className={styles.hex} width={g.width * scale} height={g.height * scale} viewBox={`0 0 ${g.width} ${g.height}`} data-stage-surface aria-hidden="false">
      <defs>
        <marker id="dns-arrow" viewBox="0 0 8 8" refX="4" refY="7" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M0 0 L4 8 L8 0 Z" className={styles.arrowHead} />
        </marker>
      </defs>
      {Array.from({ length: Math.ceil(bytes.length / cols) }, (_, r) => (
        <text key={r} className={styles.gutter} x={GUTTER - 8} y={TOP + r * PITCH_Y + 16} textAnchor="end">
          {(r * cols).toString(16).padStart(4, '0')}
        </text>
      ))}
      {spans.map((s, k) => {
        if (s.kind !== 'pointer' || s.target === undefined || s.target >= bytes.length) return null;
        const from = g.pos(s.start);
        const to = g.pos(s.target);
        const x1 = from.x + CELL_W / 2;
        const x2 = to.x + CELL_W / 2;
        const lift = 14 + Math.min(18, Math.abs(to.y - from.y) / PITCH_Y * 3);
        const path = to.y === from.y ? `M${x1} ${from.y} C${x1} ${from.y - lift * 1.6} ${x2} ${to.y - lift * 1.6} ${x2} ${to.y - 1}` : `M${x1} ${from.y} C${x1} ${from.y - lift} ${x2} ${to.y - lift} ${x2} ${to.y - 1}`;
        return <path key={k} d={path} className={styles.arrow} data-on={active === k || undefined} markerEnd="url(#dns-arrow)" />;
      })}
      {bytes.map((b, i) => {
        const p = g.pos(i);
        const k = spanOf[i]!;
        const span = k >= 0 ? spans[k] : undefined;
        const isActive = active !== null && k === active;
        const isTarget = activeSpan?.kind === 'pointer' && activeSpan.target === i;
        const unparsed = !span;
        return (
          <g
            key={i}
            className={[styles.cell, span ? KIND_CLASS[span.kind] : ''].join(' ')}
            transform={`translate(${p.x} ${p.y})`}
            data-active={isActive || isTarget || undefined}
            data-dim={active !== null && !isActive && !isTarget ? '' : undefined}
            data-cursor={cursor === i || undefined}
            data-error={errorOffset === i || undefined}
            data-unparsed={(unparsed && i >= lastCovered) || undefined}
            onPointerEnter={() => onActive(k >= 0 ? k : null, i)}
            onPointerLeave={() => onActive(null, null)}
            onPointerDown={() => onActive(k >= 0 ? k : null, i)}
          >
            <rect width={CELL_W} height={CELL_H} />
            <text x={CELL_W / 2} y={CELL_H / 2 + 0.5} textAnchor="middle" dominantBaseline="central">
              {b.toString(16).padStart(2, '0')}
            </text>
          </g>
        );
      })}
      {g.ascii &&
        bytes.map((b, i) => {
          const p = g.pos(i);
          const col = i % cols;
          const k = spanOf[i]!;
          return (
            <text key={`a${i}`} className={[styles.ascii, active !== null && k === active ? styles.asciiOn : ''].join(' ')} x={g.asciiX + col * 8 + 4} y={p.y + 16} textAnchor="middle">
              {b >= 0x21 && b < 0x7f ? String.fromCharCode(b) : '·'}
            </text>
          );
        })}
    </svg>
  );
}

// ---- the explorer ------------------------------------------------------------------------------

const TYPE_OPTIONS = [...FORM_TYPES].map((t) => ({ value: t as string, label: t }));
const CLASS_OPTIONS = ['IN', 'CH', 'HS', 'NONE', 'ANY'].map((c) => ({ value: c, label: c }));
const RCODE_OPTIONS = Array.from({ length: 16 }, (_, i) => ({ value: i, label: `${i} ${rcodeToString(i) || ''}`.trim() }));
const SECTION_OPTIONS = [
  { value: 'answer', label: 'Answer' },
  { value: 'authority', label: 'Authority' },
  { value: 'additional', label: 'Additional' },
];

function decodeSamples(): { id: string; label: string; hex: string; note: string }[] {
  const form = PRESETS.find((p) => p.id === 'answer')!.make();
  const built = buildMessage(form).message!;
  const good = encode(built).bytes;
  const text = (bytes: number[]) => hex(bytes).replace(/(..)/g, '$1 ').trim();
  const withByte = (i: number, v: number) => good.map((b, k) => (k === i ? v : b));
  return [
    { id: 'good', label: 'A valid answer', hex: text(good), note: 'The compression preset, as the library writes it.' },
    { id: 'loop', label: 'Pointer to itself', hex: text([0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xc0, 0x0c, 0x00, 0x01, 0x00, 0x01]), note: 'A name that is a pointer to its own first byte: refused, because pointers must point strictly backwards.' },
    { id: 'forward', label: 'Forward pointer', hex: text([0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xc0, 0x14, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00]), note: 'A pointer to a later offset.' },
    { id: 'truncated', label: 'Truncated', hex: text(good.slice(0, 40)), note: 'The message cut in the middle of a record.' },
    { id: 'trailing', label: 'Trailing byte', hex: text([...good, 0x00]), note: 'A byte after the last record is an error.' },
    { id: 'label-type', label: 'Reserved label type', hex: text(withByte(12, 0x43)), note: 'Label types 01 and 10 were retired by RFC 6891.' },
    { id: 'count', label: 'Count too large', hex: text(withByte(7, 0xff)), note: 'The answer count promises more records than the bytes can hold.' },
  ];
}

export default function DnsExplorer(_props: ExplorerProps) {
  const [mode, setMode] = useState<'compose' | 'decode'>('compose');
  const [form, setForm] = useState<Form>(() => PRESETS[1]!.make());
  const [preset, setPreset] = useState<string | null>('answer');
  const samples = useMemo(decodeSamples, []);
  const [hexText, setHexText] = useState(samples[0]!.hex);
  const [sample, setSample] = useState<string | null>('good');
  const [active, setActive] = useState<{ span: number | null; byte: number | null }>({ span: null, byte: null });
  const [cursor, setCursor] = useState(0);
  const [width, setWidth] = useState(720);
  const [shown, setShown] = useState<'bytes' | 'fields' | 'dig'>('bytes');
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.getBoundingClientRect().width));
    observer.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);
  const cols = width >= 680 ? 16 : 8;

  // ---- the model of what is shown --------------------------------------------------------------
  const view = useMemo(() => {
    if (mode === 'decode') {
      const parsed = parseHex(hexText);
      const decoded = parsed.error ? { spans: [] as Span[], error: undefined } : decode(parsed.bytes);
      return {
        bytes: parsed.bytes,
        spans: decoded.spans,
        message: decoded.message,
        error: parsed.error ? { message: parsed.error, offset: -1 } : decoded.error ? { message: decoded.error.message, offset: decoded.error.offset } : null,
        problems: [] as { field: string; message: string }[],
        roundTrip: null as string | null,
        plainSize: null as number | null,
      };
    }
    const built = buildMessage(form);
    if (!built.message) return { bytes: [] as number[], spans: [] as Span[], message: undefined as Message | undefined, error: null, problems: built.problems, roundTrip: null as string | null, plainSize: null as number | null };
    try {
      const encoded = encode(built.message, { compress: form.compress });
      const plain = form.compress ? encode(built.message, { compress: false }).bytes.length : encoded.bytes.length;
      const back = decode(encoded.bytes);
      const same = back.message && messageToString(back.message) === messageToString(built.message);
      return {
        bytes: encoded.bytes,
        spans: encoded.spans,
        message: built.message,
        error: null,
        problems: [] as { field: string; message: string }[],
        roundTrip: same ? 'Decoding these bytes gives back exactly the message you composed.' : `The decoded message differs from the composed one${back.error ? `: ${back.error.message}` : ''}.`,
        plainSize: plain,
      };
    } catch (e) {
      if (e instanceof DnsError) return { bytes: [] as number[], spans: [] as Span[], message: built.message, error: { message: e.message, offset: -1 }, problems: [] as { field: string; message: string }[], roundTrip: null as string | null, plainSize: null as number | null };
      throw e;
    }
  }, [mode, form, hexText]);

  const { bytes, spans } = view;
  const errorOffset = view.error ? view.error.offset : -1;
  const g = geometry(cols, bytes.length);
  // The bytes are drawn at their natural size or larger (never smaller), so the text stays at 12 px or more.
  const scale = Math.min(1.6, Math.max(1, (width - 48) / g.width));
  const activeSpan = active.span !== null ? spans[active.span] : undefined;
  const cursorSpan = spans.findIndex((s) => cursor >= s.start && cursor < s.end);
  const shownSpan = activeSpan ?? (cursorSpan >= 0 ? spans[cursorSpan] : undefined);
  const shownByte = active.byte ?? cursor;

  const onActive = useCallback((span: number | null, byte: number | null) => setActive({ span, byte }), []);

  const onKeyDown = (e: ReactKeyboardEvent<SVGSVGElement | HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (step !== undefined) {
      e.preventDefault();
      setCursor((c) => Math.min(bytes.length - 1, Math.max(0, c + step)));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setCursor(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setCursor(Math.max(0, bytes.length - 1));
    }
  };

  // ---- editing helpers ---------------------------------------------------------------------------
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setPreset(null);
  };
  const updateRecord = (key: number, patch: Partial<RecordForm>) => {
    setForm((f) => ({ ...f, records: f.records.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
    setPreset(null);
  };
  const problemFor = (field: string) => view.problems.find((p) => p.field === field)?.message ?? null;

  const flagToggles: [keyof Form, string][] = [
    ['qr', 'QR (response)'],
    ['aa', 'AA (authoritative)'],
    ['tc', 'TC (truncated)'],
    ['rd', 'RD (recursion desired)'],
    ['ra', 'RA (recursion available)'],
    ['ad', 'AD (authentic data)'],
    ['cd', 'CD (checking disabled)'],
    ['z', 'Z (reserved)'],
  ];

  const swatch = (kind: SpanKind) => <span className={[styles.swatch, KIND_CLASS[kind]].join(' ')} style={{ background: 'var(--cell-fill)' }} aria-hidden="true" />;

  const pointerCount = spans.filter((s) => s.kind === 'pointer').length;
  const recordCount = view.message ? view.message.questions.length + view.message.answers.length + view.message.authority.length + view.message.additional.length : 0;
  const flagsOn = flagToggles.filter(([key]) => form[key]).map(([, label]) => label.split(' ')[0]);

  /** What is under the cursor, the error and the round-trip check: shown at the top of every view. */
  const status = (
    <div className={styles.statusBlock}>
      <section className={styles.detail} aria-live="polite" aria-label="The field under the cursor">
        {bytes.length === 0 ? (
          <p className={styles.detailLine}>{view.problems.length ? 'Fix the fields marked in the form to see the bytes.' : view.error ? view.error.message : mode === 'decode' ? 'Paste hexadecimal bytes in the panel.' : 'No bytes.'}</p>
        ) : (
          <>
            <p className={styles.detailTitle}>
              Byte {shownByte} (0x{shownByte.toString(16).padStart(4, '0')}) = 0x{(bytes[shownByte] ?? 0).toString(16).padStart(2, '0')}
              {shownSpan ? `: ${shownSpan.group}, ${shownSpan.label}` : errorOffset === shownByte ? ': where the decoder stopped' : ': not decoded'}
            </p>
            {shownSpan && (
              <>
                <p className={styles.detailLine}>
                  {shownSpan.value}. Bytes {shownSpan.start} to {shownSpan.end - 1}: <span className={styles.mono}>{hex(bytes.slice(shownSpan.start, shownSpan.end))}</span>
                </p>
                {shownSpan.kind === 'pointer' && shownSpan.target !== undefined && (
                  <p className={styles.detailLine}>
                    Pointer: <span className={styles.mono}>{(0xc000 | shownSpan.target).toString(16)}</span> has the top two bits 11 and the offset 256·({bytes[shownSpan.start]! & 0x3f}) + {bytes[shownSpan.start + 1]} = {shownSpan.target}.
                  </p>
                )}
              </>
            )}
          </>
        )}
      </section>
      {view.error && bytes.length > 0 && (
        <p className={styles.error} role="alert">
          {view.error.offset >= 0 ? `Error at byte ${view.error.offset} (0x${view.error.offset.toString(16)}): ` : 'Error: '}
          {view.error.message}
        </p>
      )}
      {view.roundTrip && (
        <p className={styles.ok} role="status">
          {view.roundTrip}
        </p>
      )}
    </div>
  );

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      actions={
        <ViewSwitch
          label="Mode"
          tone="panel"
          items={[
            { id: 'compose', label: 'Compose' },
            { id: 'decode', label: 'Decode hex' },
          ]}
          value={mode}
          onChange={setMode}
        />
      }
      stage={
        <Stage label="The bytes of the message, each field highlighted" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="dns-message" snapshot={shown === 'bytes' && bytes.length > 0}>
          {shown === 'bytes' && (
            <StagePane label="The bytes of the message" hud={2} testId="dns-bytes">
              {status}
              {bytes.length > 0 && (
                <div
                  role="img"
                  tabIndex={0}
                  aria-label={`${bytes.length} bytes of the message. Arrow keys move through the bytes; the selected field is described above.`}
                  className={styles.hexBox}
                  onKeyDown={onKeyDown}
                >
                  <HexView bytes={bytes} spans={spans} errorOffset={errorOffset} active={active.span} cursor={cursor} cols={cols} scale={scale} onActive={onActive} />
                </div>
              )}
            </StagePane>
          )}
          {shown === 'fields' && (
            <StagePane label="Every field of the message" hud={2}>
              {status}
              {spans.length > 0 && (
                <table className={styles.fields}>
                  <thead>
                    <tr>
                      <th scope="col">Offset</th>
                      <th scope="col">Field</th>
                      <th scope="col">Bytes</th>
                      <th scope="col">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spans.map((s, k) => (
                      <tr key={k} data-active={active.span === k || undefined} onPointerEnter={() => setActive({ span: k, byte: s.start })} onPointerLeave={() => setActive({ span: null, byte: null })}>
                        <td className={styles.mono}>{s.start}</td>
                        <td>
                          {swatch(s.kind)}
                          {s.group}: {s.label}
                        </td>
                        <td className={styles.mono}>
                          {hex(bytes.slice(s.start, Math.min(s.end, s.start + 12)))}
                          {s.end - s.start > 12 ? '…' : ''}
                        </td>
                        <td>{s.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </StagePane>
          )}
          {shown === 'dig' && (
            <StagePane label="The message in the layout of dig" hud={2}>
              {status}
              {view.message ? (
                <pre className={styles.pre} tabIndex={0} aria-label="The decoded message, in the layout of dig">
                  {messageToDig(view.message)}
                </pre>
              ) : (
                <p className={styles.detailLine}>There is no message to show yet.</p>
              )}
            </StagePane>
          )}
        </Stage>
      }
      transport={<ViewSwitch label="View" items={VIEWS} value={shown} onChange={setShown} />}
      hud={[
        { label: 'Size', value: bytes.length, decimals: 0, unit: 'bytes' },
        { label: 'Pointers', value: pointerCount, decimals: 0 },
      ]}
      formulas={<Formula tex={String.raw`\textstyle\sum_{i=1}^{k}(1+\ell_i)+1 \le 255,\qquad 1\le \ell_i\le 63`} />}
      legend={
        shown === 'bytes' ? (
          <ul className={styles.key} aria-label="Colours of the fields">
            {KEY.map(([kind, label]) => (
              <li key={kind}>
                {swatch(kind)}
                {label}
              </li>
            ))}
          </ul>
        ) : undefined
      }
      controls={
        mode === 'compose' ? (
          <>
            <Presets
              items={PRESETS.map((p) => ({ id: p.id, label: p.label, hint: p.note }))}
              value={preset}
              onChange={(id) => {
                const p = PRESETS.find((x) => x.id === id)!;
                setForm(p.make());
                setPreset(p.id);
                setCursor(0);
              }}
              label="Examples"
            />
            <PanelSection title="Header" summary={`ID ${form.id}`}>
              <Slider label="Message ID" value={form.id} onChange={(v) => set('id', Math.round(v))} min={0} max={65535} step={1} decimals={0} />
              <div className={styles.row2}>
                <Select label="Opcode" value={form.opcode} options={OPCODE_NAMES.map(([v, n]) => ({ value: v, label: n }))} onChange={(v) => set('opcode', v)} />
                <Select label="Response code" value={form.rcode} options={RCODE_OPTIONS} onChange={(v) => set('rcode', v)} />
              </div>
            </PanelSection>
            <PanelSection title="Flags" defaultOpen={false} summary={flagsOn.join(' ') || 'none'}>
              <div className={styles.flags}>
                {flagToggles.map(([key, label]) => (
                  <Toggle key={key} label={label} checked={form[key] as boolean} onChange={(v) => set(key, v as never)} />
                ))}
              </div>
            </PanelSection>
            <PanelSection title="Question" summary={form.hasQuestion ? `${form.qname} ${form.qtype}` : 'none'}>
              <Toggle label="Include a question" checked={form.hasQuestion} onChange={(v) => set('hasQuestion', v)} />
              {form.hasQuestion && (
                <>
                  <TextField label="Name" name="qname" value={form.qname} onChange={(v) => set('qname', v)} error={problemFor('question')} hint="Labels separated by dots; \. is a dot inside a label, \DDD any byte." />
                  <div className={styles.row2}>
                    <Select label="Type" value={form.qtype} options={TYPE_OPTIONS} onChange={(v) => set('qtype', v)} />
                    <Select label="Class" value={form.qclass} options={CLASS_OPTIONS} onChange={(v) => set('qclass', v)} />
                  </div>
                </>
              )}
            </PanelSection>
            <PanelSection title="Records" summary={`${form.records.length}`}>
              {form.records.map((r, i) => {
                const syntax = RDATA_SYNTAX[r.type];
                return (
                  <div key={r.key} className={styles.record}>
                    <div className={styles.recordHead}>
                      <h5 className={styles.recordTitle}>Record {i + 1}</h5>
                      <Button size="sm" variant="ghost" icon="close" label={`Remove record ${i + 1}`} onClick={() => setForm((f) => ({ ...f, records: f.records.filter((x) => x.key !== r.key) }))} />
                    </div>
                    <div className={styles.row2}>
                      <Select label={`Record ${i + 1} section`} value={r.section} options={SECTION_OPTIONS} onChange={(v) => updateRecord(r.key, { section: v as RecordForm['section'] })} />
                      <Select label={`Record ${i + 1} type`} value={r.type} options={TYPE_OPTIONS} onChange={(v) => updateRecord(r.key, { type: v, rdata: RDATA_SYNTAX[v]?.example ?? '' })} />
                    </div>
                    <TextField label={`Record ${i + 1} name`} value={r.name} onChange={(v) => updateRecord(r.key, { name: v })} />
                    <div className={styles.row2}>
                      <Select label={`Record ${i + 1} class`} value={r.cls} options={CLASS_OPTIONS} onChange={(v) => updateRecord(r.key, { cls: v })} />
                      <TextField label={`Record ${i + 1} TTL`} value={r.ttl} onChange={(v) => updateRecord(r.key, { ttl: v })} />
                    </div>
                    <TextField label={`Record ${i + 1} data`} value={r.rdata} onChange={(v) => updateRecord(r.key, { rdata: v })} hint={syntax?.help} error={problemFor(`record-${r.key}`)} />
                  </div>
                );
              })}
              <ButtonRow>
                <Button size="sm" onClick={() => setForm((f) => ({ ...f, records: [...f.records, blankRecord('answer', f.hasQuestion ? f.qname : 'example.org')] }))}>
                  Add a record
                </Button>
              </ButtonRow>
            </PanelSection>
            <PanelSection title="EDNS(0)" defaultOpen={false} summary={form.edns ? `on, ${form.udpSize} bytes` : 'off'}>
              <Toggle label="Add an OPT record" checked={form.edns} onChange={(v) => set('edns', v)} hint="The UDP size travels in the class field." />
              {form.edns && (
                <>
                  <Slider label="UDP payload size" value={form.udpSize} onChange={(v) => set('udpSize', Math.round(v))} min={512} max={4096} step={1} decimals={0} unit="bytes" />
                  <Toggle label="DO (DNSSEC OK)" checked={form.dnssecOk} onChange={(v) => set('dnssecOk', v)} />
                  <Slider label="EDNS version" value={form.version} onChange={(v) => set('version', Math.round(v))} min={0} max={255} step={1} decimals={0} />
                  {form.options.map((o, i) => (
                    <div key={o.key} className={styles.row2}>
                      <TextField label={`Option ${i + 1} code`} value={o.code} onChange={(v) => setForm((f) => ({ ...f, options: f.options.map((x) => (x.key === o.key ? { ...x, code: v } : x)) }))} hint="10 is COOKIE, 12 is PADDING" error={problemFor(`option-${o.key}`)} />
                      <TextField label={`Option ${i + 1} data (hex)`} value={o.hex} onChange={(v) => setForm((f) => ({ ...f, options: f.options.map((x) => (x.key === o.key ? { ...x, hex: v } : x)) }))} />
                    </div>
                  ))}
                  <ButtonRow>
                    <Button size="sm" onClick={() => setForm((f) => ({ ...f, options: [...f.options, { key: nextKey(), code: '12', hex: '0000' }] }))}>
                      Add an option
                    </Button>
                    {form.options.length > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, options: f.options.slice(0, -1) }))}>
                        Remove the last option
                      </Button>
                    )}
                  </ButtonRow>
                </>
              )}
            </PanelSection>
            <PanelSection title="Encoding" summary={form.compress ? 'compressed' : 'plain'}>
              <Toggle label="Compress names" checked={form.compress} onChange={(v) => set('compress', v)} hint="Whole suffixes are shared, ignoring case." />
              <ButtonRow>
                <Button
                  size="sm"
                  onClick={() => {
                    setHexText(hex(bytes).replace(/(..)/g, '$1 ').trim());
                    setSample(null);
                    setMode('decode');
                  }}
                  disabled={bytes.length === 0}
                >
                  Open these bytes in the decoder
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setForm(baseForm()); setPreset(null); }}>
                  Start again
                </Button>
              </ButtonRow>
            </PanelSection>
          </>
        ) : (
          <>
            <Presets
              items={samples.map((s) => ({ id: s.id, label: s.label, hint: s.note }))}
              value={sample}
              onChange={(id) => {
                const s = samples.find((x) => x.id === id)!;
                setHexText(s.hex);
                setSample(s.id);
                setCursor(0);
              }}
              label="Sample messages"
            />
            <PanelSection title="Hexadecimal message">
              <TextField label="Bytes in hex" name="hex" rows={6} value={hexText} onChange={(v) => { setHexText(v); setSample(null); setCursor(0); }} hint={BLANK_HEX_NOTE} />
            </PanelSection>
          </>
        )
      }
      readouts={
        <Readouts label="The message">
          <Readout label="Classic UDP" value={bytes.length > 512 ? 'too big' : 'fits'} note="512 bytes; more needs EDNS or TCP" />
          {view.plainSize !== null && <Readout label="Without compression" value={view.plainSize} decimals={0} unit="bytes" note={view.plainSize > bytes.length ? `compression saves ${view.plainSize - bytes.length} bytes` : 'no repeated suffixes'} />}
          <Readout label="Records" value={recordCount} decimals={0} note="questions and resource records" />
        </Readouts>
      }
      model={<Formula display tex={String.raw`\text{pointer } (b_0, b_1),\ b_0 \ge \mathtt{C0}_{16}:\quad \text{offset} = 256\,(b_0 \bmod 64) + b_1,\ \ 0 \le \text{offset} < 2^{14}`} />}
      about="Encoding and decoding follow the C++ library. Every pointer must point strictly backwards, at most 128 are followed in a name, names stay within 255 bytes, and each record’s data must fill exactly its RDLENGTH. A record count promising more than the remaining bytes can hold is refused before anything is read."
      keys={[
        { keys: ['←', '→', '↑', '↓'], action: 'Move through the bytes' },
        { keys: ['Home', 'End'], action: 'First or last byte' },
        { keys: 'Hover', action: 'Describe the field' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- Static picture shown before the explorer loads (rendered on the server) ----------------------

/** The header of a DNS message, byte by byte, drawn as the explorer draws it. */
export function Fallback() {
  const bytes = [0x1a, 0x2b, 0x81, 0x80, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x03, 0x77, 0x77, 0x77, 0x07, 0x65, 0x78, 0x61, 0x6d, 0x70, 0x6c, 0x65, 0x03, 0x6f, 0x72, 0x67, 0x00, 0x00, 0x01, 0x00, 0x01, 0xc0, 0x0c];
  const kinds: SpanKind[] = ['id', 'id', 'flags', 'flags', 'count', 'count', 'count', 'count', 'count', 'count', 'count', 'count', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'label', 'root', 'type', 'type', 'class', 'class', 'pointer', 'pointer'];
  const g = geometry(16, bytes.length);
  return (
    <svg className={styles.fallbackSvg} viewBox={`0 0 ${g.width} ${g.height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="The first bytes of a DNS response: header, the name www.example.org as length-prefixed labels, type, class, and a compression pointer">
      {bytes.map((b, i) => {
        const p = g.pos(i);
        return (
          <g key={i} className={[styles.cell, KIND_CLASS[kinds[i]!]].join(' ')} transform={`translate(${p.x} ${p.y})`}>
            <rect width={CELL_W} height={CELL_H} />
            <text x={CELL_W / 2} y={CELL_H / 2 + 0.5} textAnchor="middle" dominantBaseline="central">
              {b.toString(16).padStart(2, '0')}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
