/**
 * dnslib in TypeScript: the wire format of DNS messages (RFC 1035 and friends) with the behaviour of the
 * C++ library: names with label escapes, compression by whole suffixes (case-insensitive), decompression
 * where every pointer must point strictly backwards, EDNS(0), and the record types the library knows. Both
 * directions record which bytes belong to which field ("spans"), so the explorer can highlight them, and a
 * decoding error carries the offset of the byte where it was found.
 */

// ---- registries -------------------------------------------------------------------------------

export const TYPE_NAMES: readonly [number, string][] = [
  [1, 'A'], [2, 'NS'], [3, 'MD'], [4, 'MF'], [5, 'CNAME'], [6, 'SOA'], [7, 'MB'], [8, 'MG'], [9, 'MR'], [10, 'NULL'], [11, 'WKS'], [12, 'PTR'], [13, 'HINFO'], [14, 'MINFO'], [15, 'MX'], [16, 'TXT'],
  [28, 'AAAA'], [33, 'SRV'], [35, 'NAPTR'], [41, 'OPT'], [43, 'DS'], [46, 'RRSIG'], [47, 'NSEC'], [48, 'DNSKEY'], [251, 'IXFR'], [252, 'AXFR'], [253, 'MAILB'], [254, 'MAILA'], [255, 'ANY'],
];
export const CLASS_NAMES: readonly [number, string][] = [[1, 'IN'], [2, 'CS'], [3, 'CH'], [4, 'HS'], [254, 'NONE'], [255, 'ANY']];
const RCODE_NAMES = ['NOERROR', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED', 'YXDOMAIN', 'YXRRSET', 'NXRRSET', 'NOTAUTH', 'NOTZONE', '', '', '', '', '', 'BADVERS', 'BADKEY', 'BADTIME', 'BADMODE', 'BADNAME', 'BADALG', 'BADTRUNC', 'BADCOOKIE'];
export const OPCODE_NAMES: readonly [number, string][] = [[0, 'QUERY'], [1, 'IQUERY'], [2, 'STATUS'], [4, 'NOTIFY'], [5, 'UPDATE']];

export const typeToString = (t: number): string => TYPE_NAMES.find(([v]) => v === t)?.[1] ?? `TYPE${t}`;
export const classToString = (c: number): string => CLASS_NAMES.find(([v]) => v === c)?.[1] ?? `CLASS${c}`;
export const opcodeToString = (o: number): string => OPCODE_NAMES.find(([v]) => v === o)?.[1] ?? `OPCODE${o}`;
export const rcodeToString = (r: number): string => (RCODE_NAMES[r] ? RCODE_NAMES[r]! : `RCODE${r}`);

export function parseType(text: string): number | null {
  const upper = text.trim().toUpperCase();
  const named = TYPE_NAMES.find(([, n]) => n === upper);
  if (named) return named[0];
  const m = /^TYPE(\d+)$/.exec(upper);
  return m && Number(m[1]) <= 0xffff ? Number(m[1]) : null;
}

export function parseClass(text: string): number | null {
  const upper = text.trim().toUpperCase();
  const named = CLASS_NAMES.find(([, n]) => n === upper);
  if (named) return named[0];
  const m = /^CLASS(\d+)$/.exec(upper);
  return m && Number(m[1]) <= 0xffff ? Number(m[1]) : null;
}

export class DnsError extends Error {
  constructor(
    message: string,
    /** Offset of the byte where the problem was found (decoding), or -1 when it has no place in a message. */
    readonly offset = -1,
  ) {
    super(message);
  }
}

export const MAX_LABEL_LENGTH = 63;
export const MAX_NAME_LENGTH = 255;
export const MAX_POINTER_HOPS = 128;

// ---- names ------------------------------------------------------------------------------------

/** Labels as raw byte arrays, leftmost first. */
export type Labels = number[][];

const isDigit = (c: string) => c >= '0' && c <= '9';

/** Parses the text form of a name ("www.example.com", escapes \. \\ \DDD, one optional trailing dot). */
export function parseName(text: string): Labels {
  if (text === '' || text === '.') return [];
  const labels: Labels = [];
  let current: number[] = [];
  let used = 1; // wire length so far: the final zero byte is counted at the end
  const finish = () => {
    if (current.length === 0) throw new DnsError('empty label in domain name');
    if (current.length > MAX_LABEL_LENGTH) throw new DnsError('label longer than 63 bytes');
    used += 1 + current.length;
    if (used > MAX_NAME_LENGTH) throw new DnsError('domain name longer than 255 bytes');
    labels.push(current);
    current = [];
  };
  let endsWithDot = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    endsWithDot = false;
    if (c === '.') {
      finish();
      endsWithDot = true;
    } else if (c === '\\') {
      if (++i === text.length) throw new DnsError('domain name ends with a lone backslash');
      if (isDigit(text[i]!)) {
        if (i + 2 >= text.length || !isDigit(text[i + 1]!) || !isDigit(text[i + 2]!)) throw new DnsError('\\DDD escape needs three digits');
        const value = Number(text.slice(i, i + 3));
        if (value > 255) throw new DnsError('\\DDD escape above 255');
        current.push(value);
        i += 2;
      } else {
        current.push(text.charCodeAt(i) & 0xff);
      }
    } else {
      const code = text.charCodeAt(i);
      if (code > 255) throw new DnsError('names are written in ASCII; use \\DDD for other bytes');
      current.push(code);
    }
  }
  if (!endsWithDot) finish();
  else if (current.length > 0) finish();
  return labels;
}

const isPlain = (b: number) => b > 0x20 && b < 0x7f && ![0x22, 0x28, 0x29, 0x2e, 0x3b, 0x5c, 0x40, 0x24].includes(b);

export function escapeLabel(label: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < label.length; i++) {
    const b = label[i]!;
    if (isPlain(b)) out += String.fromCharCode(b);
    else if (b <= 0x20 || b >= 0x7f) out += `\\${String(b).padStart(3, '0')}`;
    else out += `\\${String.fromCharCode(b)}`;
  }
  return out;
}

export const joinName = (labels: Labels): string => labels.map(escapeLabel).join('.');

/** Presentation form: with a trailing dot, "." for the root. */
export function absoluteName(text: string): string {
  return joinName(parseName(text)) + '.';
}

export const wireLength = (labels: Labels): number => labels.reduce((n, l) => n + 1 + l.length, 1);

const fold = (b: number) => (b >= 65 && b <= 90 ? b + 32 : b);
const suffixKey = (labels: Labels, from: number): string => labels.slice(from).map((l) => `${l.length}:${l.map(fold).join(',')}`).join('|');

// ---- messages ---------------------------------------------------------------------------------

export interface Header {
  id: number;
  qr: boolean;
  opcode: number;
  aa: boolean;
  tc: boolean;
  rd: boolean;
  ra: boolean;
  z: boolean;
  ad: boolean;
  cd: boolean;
  rcode: number;
}

export interface Question {
  name: string;
  type: number;
  qclass: number;
}

export interface EdnsOption {
  code: number;
  data: number[];
}

export type RData =
  | { kind: 'A'; address: number[] }
  | { kind: 'AAAA'; address: number[] }
  | { kind: 'Domain'; name: string }
  | { kind: 'MX'; preference: number; exchange: string }
  | { kind: 'SOA'; mname: string; rname: string; serial: number; refresh: number; retry: number; expire: number; minimum: number }
  | { kind: 'TXT'; strings: number[][] }
  | { kind: 'HINFO'; cpu: number[]; os: number[] }
  | { kind: 'MINFO'; rmailbx: string; emailbx: string }
  | { kind: 'WKS'; address: number[]; protocol: number; bitmap: number[] }
  | { kind: 'SRV'; priority: number; weight: number; port: number; target: string }
  | { kind: 'NAPTR'; order: number; preference: number; flags: number[]; services: number[]; regexp: number[]; replacement: string }
  | { kind: 'OPT'; options: EdnsOption[] }
  | { kind: 'DS'; keyTag: number; algorithm: number; digestType: number; digest: number[] }
  | { kind: 'DNSKEY'; flags: number; protocol: number; algorithm: number; publicKey: number[] }
  | { kind: 'RRSIG'; covered: number; algorithm: number; labels: number; originalTtl: number; expiration: number; inception: number; keyTag: number; signer: string; signature: number[] }
  | { kind: 'NSEC'; next: string; types: number[] }
  | { kind: 'Opaque'; data: number[] };

export interface DnsRecord {
  name: string;
  type: number;
  rclass: number;
  ttl: number;
  data: RData;
}

export interface Message {
  header: Header;
  questions: Question[];
  answers: DnsRecord[];
  authority: DnsRecord[];
  additional: DnsRecord[];
}

export function emptyHeader(): Header {
  return { id: 0, qr: false, opcode: 0, aa: false, tc: false, rd: false, ra: false, z: false, ad: false, cd: false, rcode: 0 };
}

export function headerFlags(h: Header): number {
  return (h.qr ? 1 << 15 : 0) | ((h.opcode & 0xf) << 11) | (h.aa ? 1 << 10 : 0) | (h.tc ? 1 << 9 : 0) | (h.rd ? 1 << 8 : 0) | (h.ra ? 1 << 7 : 0) | (h.z ? 1 << 6 : 0) | (h.ad ? 1 << 5 : 0) | (h.cd ? 1 << 4 : 0) | (h.rcode & 0xf);
}

export function setHeaderFlags(h: Header, w: number) {
  h.qr = !!(w & 0x8000);
  h.opcode = (w >> 11) & 0xf;
  h.aa = !!(w & 0x400);
  h.tc = !!(w & 0x200);
  h.rd = !!(w & 0x100);
  h.ra = !!(w & 0x80);
  h.z = !!(w & 0x40);
  h.ad = !!(w & 0x20);
  h.cd = !!(w & 0x10);
  h.rcode = w & 0xf;
}

export interface Edns {
  udpSize: number;
  extendedRcode: number;
  version: number;
  dnssecOk: boolean;
  reservedFlags: number;
  options: EdnsOption[];
}

export function ednsOf(m: Message): Edns | null {
  for (const rr of m.additional) {
    if (rr.type !== 41 || rr.data.kind !== 'OPT') continue;
    return { udpSize: rr.rclass, extendedRcode: rr.ttl >>> 24, version: (rr.ttl >>> 16) & 0xff, dnssecOk: (rr.ttl & 0x8000) !== 0, reservedFlags: rr.ttl & 0x7fff, options: rr.data.options };
  }
  return null;
}

export function setEdns(m: Message, e: Edns) {
  m.additional = m.additional.filter((r) => !(r.type === 41 && r.data.kind === 'OPT'));
  m.additional.push({ name: '', type: 41, rclass: e.udpSize, ttl: (((e.extendedRcode & 0xff) << 24) | ((e.version & 0xff) << 16) | (e.dnssecOk ? 0x8000 : 0) | (e.reservedFlags & 0x7fff)) >>> 0, data: { kind: 'OPT', options: e.options } });
}

export const fullRcode = (m: Message): number => ((ednsOf(m)?.extendedRcode ?? 0) << 4) | m.header.rcode;

// ---- spans ------------------------------------------------------------------------------------

export type SpanKind = 'id' | 'flags' | 'count' | 'label' | 'pointer' | 'root' | 'type' | 'class' | 'ttl' | 'rdlength' | 'rdata' | 'option';

export interface Span {
  start: number;
  end: number;
  kind: SpanKind;
  /** Where the field lives: Header, Question 1, Answer 2 ... */
  group: string;
  /** Short field name: "ID", "label", "pointer", "TYPE"... */
  label: string;
  /** The value in words, such as "MX (15)" or "label 'www'". */
  value: string;
  /** For a compression pointer: the offset it points to. */
  target?: number;
}

// ---- encoding ---------------------------------------------------------------------------------

class WireWriter {
  readonly out: number[] = [];
  readonly spans: Span[] = [];
  private readonly suffixes = new Map<string, number>();
  group = 'Header';
  constructor(readonly limit: number) {}

  private reserve(n: number) {
    if (n > this.limit - this.out.length) throw new DnsError(`message larger than ${this.limit} bytes`);
  }
  mark(kind: SpanKind, label: string, value: string, from: number, target?: number) {
    this.spans.push({ start: from, end: this.out.length, kind, group: this.group, label, value, target });
  }
  u8(v: number) {
    this.reserve(1);
    this.out.push(v & 0xff);
  }
  u16(v: number) {
    this.reserve(2);
    this.out.push((v >> 8) & 0xff, v & 0xff);
  }
  u32(v: number) {
    this.reserve(4);
    this.out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }
  bytes(data: ArrayLike<number>) {
    this.reserve(data.length);
    for (let i = 0; i < data.length; i++) this.out.push(data[i]! & 0xff);
  }
  patch16(at: number, v: number) {
    this.out[at] = (v >> 8) & 0xff;
    this.out[at + 1] = v & 0xff;
  }
  characterString(s: number[]) {
    if (s.length > 255) throw new DnsError('character-string longer than 255 bytes');
    this.u8(s.length);
    this.bytes(s);
  }

  /** A name, compressed by whole suffixes when `compress` is set; every label and pointer becomes a span. */
  name(text: string, compress: boolean, what: string) {
    const labels = parseName(text);
    for (let first = 0; first < labels.length; first++) {
      if (compress) {
        const key = suffixKey(labels, first);
        const found = this.suffixes.get(key);
        if (found !== undefined) {
          const from = this.out.length;
          this.u16(0xc000 | found);
          this.mark('pointer', `${what}: pointer`, `to offset ${found}, the rest of the name: ${joinName(labels.slice(first)) || '.'}`, from, found);
          return;
        }
        if (this.out.length <= 0x3fff) this.suffixes.set(key, this.out.length);
      }
      const from = this.out.length;
      this.u8(labels[first]!.length);
      this.bytes(labels[first]!);
      this.mark('label', `${what}: label`, `'${escapeLabel(labels[first]!)}' (${labels[first]!.length} bytes)`, from);
    }
    const from = this.out.length;
    this.u8(0);
    this.mark('root', `${what}: root`, 'end of the name (zero length)', from);
  }
}

function typeLabel(type: number) {
  return `${typeToString(type)} (${type})`;
}

function encodeRData(type: number, cls: number, data: RData, out: WireWriter, compress: boolean) {
  const field = (kind: SpanKind, label: string, value: string, body: () => void) => {
    const from = out.out.length;
    body();
    out.mark(kind, label, value, from);
  };
  const expected = layoutOf(type, cls);
  if (data.kind !== 'Opaque' && data.kind !== expected) throw new DnsError(`RDATA layout does not belong to type ${typeToString(type)} in class ${classToString(cls)}`);
  switch (data.kind) {
    case 'Opaque': field('rdata', 'RDATA', `${data.data.length} opaque bytes`, () => out.bytes(data.data)); break;
    case 'A': field('rdata', 'ADDRESS', formatIPv4(data.address), () => out.bytes(data.address)); break;
    case 'AAAA': field('rdata', 'ADDRESS', formatIPv6(data.address), () => out.bytes(data.address)); break;
    case 'Domain': out.name(data.name, compress, typeToString(type)); break;
    case 'MX':
      field('rdata', 'PREFERENCE', String(data.preference), () => out.u16(data.preference));
      out.name(data.exchange, compress, 'EXCHANGE');
      break;
    case 'SOA':
      out.name(data.mname, compress, 'MNAME');
      out.name(data.rname, compress, 'RNAME');
      for (const [label, value] of [['SERIAL', data.serial], ['REFRESH', data.refresh], ['RETRY', data.retry], ['EXPIRE', data.expire], ['MINIMUM', data.minimum]] as const) field('rdata', label, String(value), () => out.u32(value));
      break;
    case 'TXT': for (const s of data.strings) field('rdata', 'character-string', JSON.stringify(String.fromCharCode(...s)), () => out.characterString(s)); break;
    case 'HINFO':
      field('rdata', 'CPU', JSON.stringify(String.fromCharCode(...data.cpu)), () => out.characterString(data.cpu));
      field('rdata', 'OS', JSON.stringify(String.fromCharCode(...data.os)), () => out.characterString(data.os));
      break;
    case 'MINFO':
      out.name(data.rmailbx, compress, 'RMAILBX');
      out.name(data.emailbx, compress, 'EMAILBX');
      break;
    case 'WKS':
      field('rdata', 'ADDRESS', formatIPv4(data.address), () => out.bytes(data.address));
      field('rdata', 'PROTOCOL', String(data.protocol), () => out.u8(data.protocol));
      field('rdata', 'BITMAP', `${data.bitmap.length} bytes`, () => out.bytes(data.bitmap));
      break;
    case 'SRV':
      field('rdata', 'PRIORITY', String(data.priority), () => out.u16(data.priority));
      field('rdata', 'WEIGHT', String(data.weight), () => out.u16(data.weight));
      field('rdata', 'PORT', String(data.port), () => out.u16(data.port));
      out.name(data.target, false, 'TARGET');
      break;
    case 'NAPTR':
      field('rdata', 'ORDER', String(data.order), () => out.u16(data.order));
      field('rdata', 'PREFERENCE', String(data.preference), () => out.u16(data.preference));
      field('rdata', 'FLAGS', JSON.stringify(String.fromCharCode(...data.flags)), () => out.characterString(data.flags));
      field('rdata', 'SERVICES', JSON.stringify(String.fromCharCode(...data.services)), () => out.characterString(data.services));
      field('rdata', 'REGEXP', JSON.stringify(String.fromCharCode(...data.regexp)), () => out.characterString(data.regexp));
      out.name(data.replacement, false, 'REPLACEMENT');
      break;
    case 'OPT':
      for (const option of data.options) {
        if (option.data.length > 0xffff) throw new DnsError('EDNS option longer than 65535 bytes');
        field('option', 'option code', `${ednsOptionName(option.code)} (${option.code})`, () => out.u16(option.code));
        field('option', 'option length', String(option.data.length), () => out.u16(option.data.length));
        if (option.data.length) field('option', 'option data', hex(option.data), () => out.bytes(option.data));
      }
      break;
    case 'DS':
      field('rdata', 'KEY TAG', String(data.keyTag), () => out.u16(data.keyTag));
      field('rdata', 'ALGORITHM', String(data.algorithm), () => out.u8(data.algorithm));
      field('rdata', 'DIGEST TYPE', String(data.digestType), () => out.u8(data.digestType));
      field('rdata', 'DIGEST', hex(data.digest), () => out.bytes(data.digest));
      break;
    case 'DNSKEY':
      field('rdata', 'FLAGS', String(data.flags), () => out.u16(data.flags));
      field('rdata', 'PROTOCOL', String(data.protocol), () => out.u8(data.protocol));
      field('rdata', 'ALGORITHM', String(data.algorithm), () => out.u8(data.algorithm));
      field('rdata', 'PUBLIC KEY', `${data.publicKey.length} bytes`, () => out.bytes(data.publicKey));
      break;
    case 'RRSIG':
      field('rdata', 'TYPE COVERED', typeLabel(data.covered), () => out.u16(data.covered));
      field('rdata', 'ALGORITHM', String(data.algorithm), () => out.u8(data.algorithm));
      field('rdata', 'LABELS', String(data.labels), () => out.u8(data.labels));
      field('rdata', 'ORIGINAL TTL', String(data.originalTtl), () => out.u32(data.originalTtl));
      field('rdata', 'EXPIRATION', formatTime(data.expiration), () => out.u32(data.expiration));
      field('rdata', 'INCEPTION', formatTime(data.inception), () => out.u32(data.inception));
      field('rdata', 'KEY TAG', String(data.keyTag), () => out.u16(data.keyTag));
      out.name(data.signer, false, 'SIGNER');
      field('rdata', 'SIGNATURE', `${data.signature.length} bytes`, () => out.bytes(data.signature));
      break;
    case 'NSEC': {
      out.name(data.next, false, 'NEXT');
      const types = [...new Set(data.types)].sort((a, b) => a - b);
      for (let i = 0; i < types.length; ) {
        const window = types[i]! >> 8;
        const bits = new Array<number>(32).fill(0);
        let used = 0;
        for (; i < types.length && types[i]! >> 8 === window; i++) {
          const low = types[i]! & 0xff;
          bits[low >> 3]! |= 0x80 >> (low & 7);
          used = (low >> 3) + 1;
        }
        field('rdata', 'type bitmap window', `window ${window}, ${used} bytes`, () => {
          out.u8(window);
          out.u8(used);
          out.bytes(bits.slice(0, used));
        });
      }
      break;
    }
  }
}

function encodeRecord(out: WireWriter, rr: DnsRecord, compress: boolean) {
  const group = out.group;
  let from = out.out.length;
  out.name(rr.name, compress, 'NAME');
  from = out.out.length;
  out.u16(rr.type);
  out.mark('type', 'TYPE', typeLabel(rr.type), from);
  from = out.out.length;
  out.u16(rr.rclass);
  out.mark('class', rr.type === 41 ? 'UDP payload size' : 'CLASS', rr.type === 41 ? String(rr.rclass) : `${classToString(rr.rclass)} (${rr.rclass})`, from);
  from = out.out.length;
  out.u32(rr.ttl);
  out.mark('ttl', rr.type === 41 ? 'extended RCODE, version, flags' : 'TTL', rr.type === 41 ? `rcode ${rr.ttl >>> 24}, version ${(rr.ttl >>> 16) & 0xff}, DO ${(rr.ttl & 0x8000) !== 0 ? 1 : 0}` : `${rr.ttl} seconds`, from);
  const lengthAt = out.out.length;
  out.u16(0);
  out.group = group;
  encodeRData(rr.type, rr.rclass, rr.data, out, compress);
  const length = out.out.length - lengthAt - 2;
  if (length > 0xffff) throw new DnsError('RDATA longer than 65535 bytes');
  out.patch16(lengthAt, length);
  out.spans.push({ start: lengthAt, end: lengthAt + 2, kind: 'rdlength', group, label: 'RDLENGTH', value: `${length} bytes` });
}

export interface Encoded {
  bytes: number[];
  spans: Span[];
}

export function encode(m: Message, options: { compress?: boolean; sizeLimit?: number } = {}): Encoded {
  const compress = options.compress ?? true;
  const out = new WireWriter(Math.min(options.sizeLimit ?? 65535, 65535));
  const count = (n: number, section: string) => {
    if (n > 0xffff) throw new DnsError(`more than 65535 entries in the ${section} section`);
    return n;
  };
  const flags = headerFlags(m.header);
  let at = out.out.length;
  out.u16(m.header.id);
  out.mark('id', 'ID', String(m.header.id), at);
  at = out.out.length;
  out.u16(flags);
  out.mark('flags', 'FLAGS', describeFlags(flags), at);
  for (const [label, n] of [['QDCOUNT', m.questions.length], ['ANCOUNT', m.answers.length], ['NSCOUNT', m.authority.length], ['ARCOUNT', m.additional.length]] as const) {
    at = out.out.length;
    out.u16(count(n, label));
    out.mark('count', label, String(n), at);
  }
  m.questions.forEach((q, i) => {
    out.group = `Question ${i + 1}`;
    out.name(q.name, compress, 'QNAME');
    at = out.out.length;
    out.u16(q.type);
    out.mark('type', 'QTYPE', typeLabel(q.type), at);
    at = out.out.length;
    out.u16(q.qclass);
    out.mark('class', 'QCLASS', `${classToString(q.qclass)} (${q.qclass})`, at);
  });
  const sections: [string, DnsRecord[]][] = [['Answer', m.answers], ['Authority', m.authority], ['Additional', m.additional]];
  for (const [title, list] of sections)
    list.forEach((rr, i) => {
      out.group = `${title} ${i + 1}`;
      encodeRecord(out, rr, compress);
    });
  return { bytes: out.out, spans: out.spans };
}

export function describeFlags(w: number): string {
  const names: [number, string][] = [[15, 'QR'], [10, 'AA'], [9, 'TC'], [8, 'RD'], [7, 'RA'], [6, 'Z'], [5, 'AD'], [4, 'CD']];
  const set = names.filter(([bit]) => w & (1 << bit)).map(([, n]) => n);
  return `${set.length ? set.join(' ') : 'no flag bits'}, opcode ${opcodeToString((w >> 11) & 0xf)}, rcode ${rcodeToString(w & 0xf)}`;
}

// ---- decoding ---------------------------------------------------------------------------------

class WireReader {
  pos = 0;
  limit: number;
  readonly spans: Span[] = [];
  group = 'Header';
  constructor(readonly data: ArrayLike<number>) {
    this.limit = data.length;
  }
  get size() {
    return this.data.length;
  }
  get remaining() {
    return this.limit - this.pos;
  }
  mark(kind: SpanKind, label: string, value: string, from: number, target?: number) {
    this.spans.push({ start: from, end: this.pos, kind, group: this.group, label, value, target });
  }
  need(n: number) {
    if (n > this.limit - this.pos) throw new DnsError('unexpected end of data', Math.min(this.pos, Math.max(0, this.size - 1)));
  }
  u8() {
    this.need(1);
    return this.data[this.pos++]!;
  }
  u16() {
    this.need(2);
    const v = (this.data[this.pos]! << 8) | this.data[this.pos + 1]!;
    this.pos += 2;
    return v;
  }
  u32() {
    this.need(4);
    let v = 0;
    for (let i = 0; i < 4; i++) v = v * 256 + this.data[this.pos++]!;
    return v;
  }
  bytes(n: number): number[] {
    this.need(n);
    const out = Array.from({ length: n }, (_, i) => this.data[this.pos + i]!);
    this.pos += n;
    return out;
  }
  characterString(): number[] {
    const length = this.u8();
    return this.bytes(length);
  }
  setLimit(end: number, at: number) {
    if (end > this.size || end < this.pos) throw new DnsError('field extends beyond the end of the message', at);
    this.limit = end;
  }

  /**
   * A name: labels ended by a zero byte or by a pointer to an earlier position. Every pointer must point
   * strictly backwards (below the start of the name and below the previous target), so reading terminates.
   */
  name(what: string): string {
    const text: string[] = [];
    let length = 1;
    let cursor = this.pos;
    let bound = this.limit;
    let lowest = this.pos;
    let resumeAt = 0;
    let hops = 0;
    let followed = false;
    const data = this.data;
    for (;;) {
      if (cursor >= bound) throw new DnsError('domain name runs past the end of the data', Math.min(cursor, this.size - 1));
      const head = data[cursor]!;
      const kind = head & 0xc0;
      if (kind === 0) {
        if (head === 0) {
          if (!followed) this.spans.push({ start: cursor, end: cursor + 1, kind: 'root', group: this.group, label: `${what}: root`, value: 'end of the name (zero length)' });
          cursor += 1;
          break;
        }
        if (head > bound - cursor - 1) throw new DnsError('label runs past the end of the data', cursor);
        length += 1 + head;
        if (length > MAX_NAME_LENGTH) throw new DnsError('domain name longer than 255 bytes', cursor);
        const label = Array.from({ length: head }, (_, i) => data[cursor + 1 + i]!);
        text.push(escapeLabel(label));
        if (!followed) this.spans.push({ start: cursor, end: cursor + 1 + head, kind: 'label', group: this.group, label: `${what}: label`, value: `'${escapeLabel(label)}' (${head} bytes)` });
        cursor += 1 + head;
      } else if (kind === 0xc0) {
        if (bound - cursor < 2) throw new DnsError('truncated compression pointer', cursor);
        const target = ((head & 0x3f) << 8) | data[cursor + 1]!;
        if (target >= lowest) throw new DnsError('compression pointer does not point backwards', cursor);
        if (++hops > MAX_POINTER_HOPS) throw new DnsError('too many compression pointers in one name', cursor);
        if (!followed) {
          followed = true;
          resumeAt = cursor + 2;
          bound = this.size;
          this.spans.push({ start: cursor, end: cursor + 2, kind: 'pointer', group: this.group, label: `${what}: pointer`, value: `to offset ${target}`, target });
        }
        lowest = target;
        cursor = target;
      } else {
        throw new DnsError('unsupported label type', cursor);
      }
    }
    this.pos = followed ? resumeAt : cursor;
    return text.join('.');
  }
}

export function layoutOf(type: number, cls: number): RData['kind'] {
  const internet = cls === 1;
  switch (type) {
    case 2: case 3: case 4: case 5: case 7: case 8: case 9: case 12: return 'Domain';
    case 41: return 'OPT';
    case 43: return 'DS';
    case 48: return 'DNSKEY';
    case 46: return 'RRSIG';
    case 47: return 'NSEC';
    case 6: return 'SOA';
    case 15: return 'MX';
    case 16: return 'TXT';
    case 13: return 'HINFO';
    case 14: return 'MINFO';
    case 1: return internet ? 'A' : 'Opaque';
    case 28: return internet ? 'AAAA' : 'Opaque';
    case 11: return internet ? 'WKS' : 'Opaque';
    case 33: return internet ? 'SRV' : 'Opaque';
    case 35: return internet ? 'NAPTR' : 'Opaque';
    default: return 'Opaque';
  }
}

export function ednsOptionName(code: number): string {
  return ({ 3: 'NSID', 8: 'ECS', 9: 'EXPIRE', 10: 'COOKIE', 11: 'KEEPALIVE', 12: 'PADDING' } as Record<number, string>)[code] ?? `OPTION${code}`;
}

function readLayout(kind: RData['kind'], r: WireReader): RData {
  const field = <T,>(kindOfSpan: SpanKind, label: string, read: () => T, show: (v: T) => string): T => {
    const from = r.pos;
    const v = read();
    r.mark(kindOfSpan, label, show(v), from);
    return v;
  };
  const num = (v: number) => String(v);
  switch (kind) {
    case 'A': return { kind, address: field('rdata', 'ADDRESS', () => r.bytes(4), formatIPv4) };
    case 'AAAA': return { kind, address: field('rdata', 'ADDRESS', () => r.bytes(16), formatIPv6) };
    case 'Domain': return { kind, name: r.name('NAME') };
    case 'MX': {
      const preference = field('rdata', 'PREFERENCE', () => r.u16(), num);
      return { kind, preference, exchange: r.name('EXCHANGE') };
    }
    case 'SOA': {
      const mname = r.name('MNAME');
      const rname = r.name('RNAME');
      const serial = field('rdata', 'SERIAL', () => r.u32(), num);
      const refresh = field('rdata', 'REFRESH', () => r.u32(), num);
      const retry = field('rdata', 'RETRY', () => r.u32(), num);
      const expire = field('rdata', 'EXPIRE', () => r.u32(), num);
      const minimum = field('rdata', 'MINIMUM', () => r.u32(), num);
      return { kind, mname, rname, serial, refresh, retry, expire, minimum };
    }
    case 'TXT': {
      const strings: number[][] = [];
      while (r.remaining > 0) strings.push(field('rdata', 'character-string', () => r.characterString(), (s) => JSON.stringify(String.fromCharCode(...s))));
      return { kind, strings };
    }
    case 'HINFO': {
      const cpu = field('rdata', 'CPU', () => r.characterString(), (s) => JSON.stringify(String.fromCharCode(...s)));
      const os = field('rdata', 'OS', () => r.characterString(), (s) => JSON.stringify(String.fromCharCode(...s)));
      return { kind, cpu, os };
    }
    case 'MINFO': return { kind, rmailbx: r.name('RMAILBX'), emailbx: r.name('EMAILBX') };
    case 'WKS': {
      const address = field('rdata', 'ADDRESS', () => r.bytes(4), formatIPv4);
      const protocol = field('rdata', 'PROTOCOL', () => r.u8(), num);
      const bitmap = field('rdata', 'BITMAP', () => r.bytes(r.remaining), (b) => `${b.length} bytes`);
      return { kind, address, protocol, bitmap };
    }
    case 'SRV': {
      const priority = field('rdata', 'PRIORITY', () => r.u16(), num);
      const weight = field('rdata', 'WEIGHT', () => r.u16(), num);
      const port = field('rdata', 'PORT', () => r.u16(), num);
      return { kind, priority, weight, port, target: r.name('TARGET') };
    }
    case 'NAPTR': {
      const q = (s: number[]) => JSON.stringify(String.fromCharCode(...s));
      const order = field('rdata', 'ORDER', () => r.u16(), num);
      const preference = field('rdata', 'PREFERENCE', () => r.u16(), num);
      const flags = field('rdata', 'FLAGS', () => r.characterString(), q);
      const services = field('rdata', 'SERVICES', () => r.characterString(), q);
      const regexp = field('rdata', 'REGEXP', () => r.characterString(), q);
      return { kind, order, preference, flags, services, regexp, replacement: r.name('REPLACEMENT') };
    }
    case 'OPT': {
      const options: EdnsOption[] = [];
      while (r.remaining > 0) {
        const code = field('option', 'option code', () => r.u16(), (c) => `${ednsOptionName(c)} (${c})`);
        const length = field('option', 'option length', () => r.u16(), num);
        const from = r.pos;
        const data = r.bytes(length);
        if (length) r.mark('option', 'option data', hex(data), from);
        options.push({ code, data });
      }
      return { kind, options };
    }
    case 'DS': {
      const keyTag = field('rdata', 'KEY TAG', () => r.u16(), num);
      const algorithm = field('rdata', 'ALGORITHM', () => r.u8(), num);
      const digestType = field('rdata', 'DIGEST TYPE', () => r.u8(), num);
      const digest = field('rdata', 'DIGEST', () => r.bytes(r.remaining), hex);
      return { kind, keyTag, algorithm, digestType, digest };
    }
    case 'DNSKEY': {
      const flags = field('rdata', 'FLAGS', () => r.u16(), num);
      const protocol = field('rdata', 'PROTOCOL', () => r.u8(), num);
      const algorithm = field('rdata', 'ALGORITHM', () => r.u8(), num);
      const publicKey = field('rdata', 'PUBLIC KEY', () => r.bytes(r.remaining), (b) => `${b.length} bytes`);
      return { kind, flags, protocol, algorithm, publicKey };
    }
    case 'RRSIG': {
      const covered = field('rdata', 'TYPE COVERED', () => r.u16(), typeLabel);
      const algorithm = field('rdata', 'ALGORITHM', () => r.u8(), num);
      const labels = field('rdata', 'LABELS', () => r.u8(), num);
      const originalTtl = field('rdata', 'ORIGINAL TTL', () => r.u32(), num);
      const expiration = field('rdata', 'EXPIRATION', () => r.u32(), formatTime);
      const inception = field('rdata', 'INCEPTION', () => r.u32(), formatTime);
      const keyTag = field('rdata', 'KEY TAG', () => r.u16(), num);
      const signer = r.name('SIGNER');
      const signature = field('rdata', 'SIGNATURE', () => r.bytes(r.remaining), (b) => `${b.length} bytes`);
      return { kind, covered, algorithm, labels, originalTtl, expiration, inception, keyTag, signer, signature };
    }
    case 'NSEC': {
      const next = r.name('NEXT');
      const types: number[] = [];
      let previousWindow = -1;
      while (r.remaining > 0) {
        const from = r.pos;
        const window = r.u8();
        const length = r.u8();
        if (window <= previousWindow) throw new DnsError('NSEC type bitmap windows are not in ascending order', from);
        if (length === 0 || length > 32) throw new DnsError('NSEC type bitmap block must be 1 to 32 bytes long', from + 1);
        previousWindow = window;
        const bits = r.bytes(length);
        r.mark('rdata', 'type bitmap window', `window ${window}, ${length} bytes`, from);
        for (let byte = 0; byte < length; byte++) for (let bit = 0; bit < 8; bit++) if (bits[byte]! & (0x80 >> bit)) types.push(window * 256 + byte * 8 + bit);
      }
      return { kind, next, types };
    }
    case 'Opaque': return { kind, data: field('rdata', 'RDATA', () => r.bytes(r.remaining), (b) => `${b.length} opaque bytes`) };
  }
}

function readRecord(r: WireReader): DnsRecord {
  const name = r.name('NAME');
  let from = r.pos;
  const type = r.u16();
  r.mark('type', 'TYPE', typeLabel(type), from);
  from = r.pos;
  const rclass = r.u16();
  r.mark('class', type === 41 ? 'UDP payload size' : 'CLASS', type === 41 ? String(rclass) : `${classToString(rclass)} (${rclass})`, from);
  from = r.pos;
  const ttl = r.u32();
  r.mark('ttl', type === 41 ? 'extended RCODE, version, flags' : 'TTL', type === 41 ? `rcode ${ttl >>> 24}, version ${(ttl >>> 16) & 0xff}, DO ${(ttl & 0x8000) !== 0 ? 1 : 0}` : `${ttl} seconds`, from);
  from = r.pos;
  const length = r.u16();
  r.mark('rdlength', 'RDLENGTH', `${length} bytes`, from);
  const start = r.pos;
  const outerLimit = r.limit;
  if (length > outerLimit - start) throw new DnsError('RDATA runs past the end of the message', start - 2);
  const end = start + length;
  r.setLimit(end, start - 2);
  const updatePrerequisite = length === 0 && (rclass === 255 || rclass === 254);
  const data = readLayout(updatePrerequisite ? 'Opaque' : layoutOf(type, rclass), r);
  if (r.pos !== end) throw new DnsError(`${typeToString(type)} RDATA longer than its fields (${end - r.pos} bytes left)`, r.pos);
  r.limit = outerLimit;
  return { name, type, rclass, ttl, data };
}

export interface Decoded {
  message?: Message;
  spans: Span[];
  error?: DnsError;
}

/** Decodes a message, keeping the spans of everything read before an error; `error.offset` is the byte at fault. */
export function decode(data: ArrayLike<number>): Decoded {
  const r = new WireReader(data);
  try {
    const m: Message = { header: emptyHeader(), questions: [], answers: [], authority: [], additional: [] };
    const header = (kind: SpanKind, label: string, read: () => number, show: (v: number) => string) => {
      const from = r.pos;
      const v = read();
      r.mark(kind, label, show(v), from);
      return v;
    };
    m.header.id = header('id', 'ID', () => r.u16(), String);
    setHeaderFlags(m.header, header('flags', 'FLAGS', () => r.u16(), describeFlags));
    const counts: number[] = [];
    const countAt: number[] = [];
    for (const label of ['QDCOUNT', 'ANCOUNT', 'NSCOUNT', 'ARCOUNT']) {
      countAt.push(r.pos);
      counts.push(header('count', label, () => r.u16(), String));
    }
    if (counts[0]! > r.remaining / 5) throw new DnsError('question count exceeds the size of the message', countAt[0]!);
    for (let i = 0; i < counts[0]!; i++) {
      r.group = `Question ${i + 1}`;
      const name = r.name('QNAME');
      const type = header('type', 'QTYPE', () => r.u16(), typeLabel);
      const qclass = header('class', 'QCLASS', () => r.u16(), (c) => `${classToString(c)} (${c})`);
      m.questions.push({ name, type, qclass });
    }
    const sections: [string, number, DnsRecord[]][] = [['Answer', counts[1]!, m.answers], ['Authority', counts[2]!, m.authority], ['Additional', counts[3]!, m.additional]];
    sections.forEach(([title, count, list], s) => {
      if (count > Math.floor(r.remaining / 11)) throw new DnsError('record count exceeds the size of the message', countAt[s + 1]!);
      for (let i = 0; i < count; i++) {
        r.group = `${title} ${i + 1}`;
        list.push(readRecord(r));
      }
    });
    if (r.remaining !== 0) throw new DnsError(`trailing data after the last record (${r.remaining} bytes)`, r.pos);
    return { message: m, spans: r.spans };
  } catch (e) {
    if (e instanceof DnsError) return { spans: r.spans, error: e };
    throw e;
  }
}

// ---- text -------------------------------------------------------------------------------------

export const hex = (data: ArrayLike<number>): string => Array.from(data as ArrayLike<number>, (b) => b.toString(16).padStart(2, '0')).join('');

export function base64(data: number[]): string {
  const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < data.length; i += 3) {
    const left = data.length - i;
    const chunk = (data[i]! << 16) | (left > 1 ? data[i + 1]! << 8 : 0) | (left > 2 ? data[i + 2]! : 0);
    out += digits[chunk >> 18]! + digits[(chunk >> 12) & 63]! + (left > 1 ? digits[(chunk >> 6) & 63]! : '=') + (left > 2 ? digits[chunk & 63]! : '=');
  }
  return out;
}

export function formatTime(seconds: number): string {
  const d = new Date(seconds * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export const formatIPv4 = (a: number[]): string => a.join('.');

export function formatIPv6(a: number[]): string {
  if (a.slice(0, 10).every((b) => b === 0) && a[10] === 0xff && a[11] === 0xff) return `::ffff:${formatIPv4(a.slice(12))}`;
  const groups = Array.from({ length: 8 }, (_, i) => (a[2 * i]! << 8) | a[2 * i + 1]!);
  let bestStart = -1;
  let bestLength = 1;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLength) {
      bestStart = i;
      bestLength = j - i;
    }
    i = j;
  }
  let text = '';
  for (let i = 0; i < 8; i++) {
    if (i === bestStart) {
      text += '::';
      i += bestLength - 1;
      continue;
    }
    if (text && !text.endsWith(':')) text += ':';
    text += groups[i]!.toString(16);
  }
  return text;
}

export function parseIPv4(text: string): number[] | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p) || (p.length > 1 && p[0] === '0')) return null;
    const v = Number(p);
    if (v > 255) return null;
    out.push(v);
  }
  return out;
}

export function parseIPv6(text: string): number[] | null {
  const parseGroups = (s: string, dotted: boolean): number[] | null => {
    if (s === '') return [];
    const pieces = s.split(':');
    const groups: number[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]!;
      if (i === pieces.length - 1 && dotted && piece.includes('.')) {
        const v4 = parseIPv4(piece);
        if (!v4) return null;
        groups.push((v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) return null;
        groups.push(parseInt(piece, 16));
      }
    }
    return groups;
  };
  const gap = text.indexOf('::');
  let head: number[] | null;
  let tail: number[] = [];
  if (gap < 0) {
    head = parseGroups(text, true);
    if (!head || head.length !== 8) return null;
  } else {
    if (text.indexOf('::', gap + 1) >= 0) return null;
    head = parseGroups(text.slice(0, gap), false);
    const t = parseGroups(text.slice(gap + 2), true);
    if (!head || !t || head.length + t.length > 7) return null;
    tail = t;
  }
  const groups = new Array<number>(8).fill(0);
  head.forEach((g, i) => (groups[i] = g));
  tail.forEach((g, i) => (groups[8 - tail.length + i] = g));
  return groups.flatMap((g) => [g >> 8, g & 0xff]);
}

export function quoteString(bytes: number[]): string {
  let out = '"';
  for (const b of bytes) {
    if (b < 0x20 || b >= 0x7f) out += `\\${String(b).padStart(3, '0')}`;
    else out += (b === 0x22 || b === 0x5c ? '\\' : '') + String.fromCharCode(b);
  }
  return `${out}"`;
}

/** Parses "a" "b c" (quoted strings with \" \\ and \DDD escapes), or bare words, into byte strings. */
export function parseStrings(text: string): number[][] | string {
  const strings: number[][] = [];
  let i = 0;
  while (i < text.length) {
    while (text[i] === ' ' || text[i] === '\t') i++;
    if (i >= text.length) break;
    const current: number[] = [];
    if (text[i] === '"') {
      i++;
      for (;;) {
        if (i >= text.length) return 'a quoted string is not closed';
        const c = text[i]!;
        if (c === '"') {
          i++;
          break;
        }
        if (c === '\\') {
          i++;
          if (i >= text.length) return 'a backslash ends the text';
          if (isDigit(text[i]!)) {
            if (!isDigit(text[i + 1] ?? '') || !isDigit(text[i + 2] ?? '')) return '\\DDD escape needs three digits';
            const v = Number(text.slice(i, i + 3));
            if (v > 255) return '\\DDD escape above 255';
            current.push(v);
            i += 3;
          } else {
            current.push(text.charCodeAt(i++) & 0xff);
          }
          continue;
        }
        current.push(c.charCodeAt(0) & 0xff);
        i++;
      }
    } else {
      while (i < text.length && text[i] !== ' ' && text[i] !== '\t') current.push(text.charCodeAt(i++) & 0xff);
    }
    strings.push(current);
  }
  return strings;
}

export function rdataToString(d: RData): string {
  const abs = absoluteName;
  switch (d.kind) {
    case 'Opaque': return `\\# ${d.data.length}${d.data.length ? ` ${hex(d.data)}` : ''}`;
    case 'A': return formatIPv4(d.address);
    case 'AAAA': return formatIPv6(d.address);
    case 'Domain': return abs(d.name);
    case 'MX': return `${d.preference} ${abs(d.exchange)}`;
    case 'SOA': return `${abs(d.mname)} ${abs(d.rname)} ${d.serial} ${d.refresh} ${d.retry} ${d.expire} ${d.minimum}`;
    case 'TXT': return d.strings.map(quoteString).join(' ');
    case 'HINFO': return `${quoteString(d.cpu)} ${quoteString(d.os)}`;
    case 'MINFO': return `${abs(d.rmailbx)} ${abs(d.emailbx)}`;
    case 'WKS': {
      const ports: number[] = [];
      d.bitmap.slice(0, 8192).forEach((byte, i) => {
        for (let bit = 0; bit < 8; bit++) if (byte & (0x80 >> bit)) ports.push(i * 8 + bit);
      });
      return `${formatIPv4(d.address)} ${d.protocol}${ports.map((p) => ` ${p}`).join('')}`;
    }
    case 'SRV': return `${d.priority} ${d.weight} ${d.port} ${abs(d.target)}`;
    case 'NAPTR': return `${d.order} ${d.preference} ${quoteString(d.flags)} ${quoteString(d.services)} ${quoteString(d.regexp)} ${abs(d.replacement)}`;
    case 'OPT': return d.options.map((o) => `${ednsOptionName(o.code)}=${hex(o.data)}`).join(' ');
    case 'DS': return `${d.keyTag} ${d.algorithm} ${d.digestType} ${hex(d.digest)}`;
    case 'DNSKEY': return `${d.flags} ${d.protocol} ${d.algorithm} ${base64(d.publicKey)}`;
    case 'RRSIG': return `${typeToString(d.covered)} ${d.algorithm} ${d.labels} ${d.originalTtl} ${formatTime(d.expiration)} ${formatTime(d.inception)} ${d.keyTag} ${abs(d.signer)} ${base64(d.signature)}`;
    case 'NSEC': return `${abs(d.next)}${d.types.map((t) => ` ${typeToString(t)}`).join('')}`;
  }
}

export const recordToString = (rr: DnsRecord): string => `${absoluteName(rr.name)} ${rr.ttl} ${classToString(rr.rclass)} ${typeToString(rr.type)} ${rdataToString(rr.data)}`;

const FLAG_NAMES: [keyof Header, string][] = [['qr', 'qr'], ['aa', 'aa'], ['tc', 'tc'], ['rd', 'rd'], ['ra', 'ra'], ['z', 'z'], ['ad', 'ad'], ['cd', 'cd']];

/** The compact dump of Message::toString(). */
export function messageToString(m: Message): string {
  const flags = FLAG_NAMES.filter(([k]) => m.header[k]).map(([, n]) => ` ${n}`).join('');
  let text = `;; id ${m.header.id}, opcode ${opcodeToString(m.header.opcode)}, rcode ${rcodeToString(m.header.rcode)}, flags:${flags}\n;; QUESTION (${m.questions.length})\n`;
  for (const q of m.questions) text += `${absoluteName(q.name)} ${classToString(q.qclass)} ${typeToString(q.type)}\n`;
  for (const [title, list] of [['ANSWER', m.answers], ['AUTHORITY', m.authority], ['ADDITIONAL', m.additional]] as const) {
    text += `;; ${title} (${list.length})\n`;
    for (const rr of list) text += `${recordToString(rr)}\n`;
  }
  return text;
}

/** The layout of dig (Message::toDig()). */
export function messageToDig(m: Message): string {
  const status = rcodeToString(fullRcode(m));
  const flags = FLAG_NAMES.filter(([k]) => m.header[k]).map(([, n]) => ` ${n}`).join('');
  let text = `;; ->>HEADER<<- opcode: ${opcodeToString(m.header.opcode)}, status: ${status}, id: ${m.header.id}\n;; flags:${flags}; QUERY: ${m.questions.length}, ANSWER: ${m.answers.length}, AUTHORITY: ${m.authority.length}, ADDITIONAL: ${m.additional.length}\n`;
  const e = ednsOf(m);
  if (e) {
    text += `\n;; OPT PSEUDOSECTION:\n; EDNS: version: ${e.version}, flags:${e.dnssecOk ? ' do' : ''}; udp: ${e.udpSize}\n`;
    for (const o of e.options) text += `; ${rdataToString({ kind: 'OPT', options: [o] })}\n`;
  }
  if (m.questions.length) {
    text += '\n;; QUESTION SECTION:\n';
    for (const q of m.questions) text += `;${absoluteName(q.name)}\t\t${classToString(q.qclass)}\t${typeToString(q.type)}\n`;
  }
  for (const [title, list] of [['ANSWER', m.answers], ['AUTHORITY', m.authority], ['ADDITIONAL', m.additional]] as const) {
    let block = '';
    for (const rr of list) {
      if (rr.type === 41 && rr.data.kind === 'OPT') continue;
      block += `${absoluteName(rr.name)}\t${rr.ttl}\t${classToString(rr.rclass)}\t${typeToString(rr.type)}\t${rdataToString(rr.data)}\n`;
    }
    if (block) text += `\n;; ${title} SECTION:\n${block}`;
  }
  return text;
}

// ---- hex input --------------------------------------------------------------------------------

/** Reads hex text: bytes separated by any whitespace, commas or colons, optionally written 0x12 or \x12. */
export function parseHex(text: string): { bytes: number[]; error?: string } {
  const cleaned = text.replace(/0x|\\x/gi, ' ').replace(/[,:;\n\r\t]/g, ' ').trim();
  if (cleaned === '') return { bytes: [] };
  const bytes: number[] = [];
  const pieces = /\s/.test(cleaned) ? cleaned.split(/\s+/) : [cleaned];
  for (const piece of pieces) {
    if (!/^[0-9a-fA-F]+$/.test(piece)) return { bytes, error: `'${piece.slice(0, 12)}' is not hexadecimal` };
    if (/\s/.test(cleaned) && piece.length % 2 === 1 && piece.length !== 1) return { bytes, error: `'${piece}' has an odd number of digits` };
    const padded = piece.length % 2 === 1 ? `0${piece}` : piece;
    for (let i = 0; i < padded.length; i += 2) bytes.push(parseInt(padded.slice(i, i + 2), 16));
  }
  return { bytes };
}
