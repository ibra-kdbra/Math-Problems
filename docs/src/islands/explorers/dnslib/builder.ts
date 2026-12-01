/** From the explorer's form (text fields) to a Message, with the presentation-format syntax of each record type. */
import {
  DnsError,
  emptyHeader,
  layoutOf,
  parseClass,
  parseIPv4,
  parseIPv6,
  parseName,
  parseStrings,
  parseType,
  setEdns,
  type DnsRecord,
  type EdnsOption,
  type Message,
  type RData,
} from './dns';

export type Section = 'answer' | 'authority' | 'additional';

export interface RecordForm {
  key: number;
  section: Section;
  name: string;
  type: string;
  cls: string;
  ttl: string;
  rdata: string;
}

export interface OptionForm {
  key: number;
  code: string;
  hex: string;
}

export interface Form {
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
  hasQuestion: boolean;
  qname: string;
  qtype: string;
  qclass: string;
  records: RecordForm[];
  edns: boolean;
  udpSize: number;
  dnssecOk: boolean;
  version: number;
  options: OptionForm[];
  compress: boolean;
}

/** One line of help per type: what to write in the data field. */
export const RDATA_SYNTAX: Record<string, { example: string; help: string }> = {
  A: { example: '192.0.2.1', help: 'an IPv4 address, such as 192.0.2.1' },
  AAAA: { example: '2001:db8::1', help: 'an IPv6 address, such as 2001:db8::1' },
  NS: { example: 'ns1.example.org', help: 'a domain name' },
  CNAME: { example: 'www.example.org', help: 'a domain name' },
  PTR: { example: 'host.example.org', help: 'a domain name' },
  MX: { example: '10 mail.example.org', help: 'preference, then the mail exchange' },
  SOA: { example: 'ns1.example.org hostmaster.example.org 2026120101 7200 3600 1209600 300', help: 'mname rname serial refresh retry expire minimum' },
  TXT: { example: '"v=spf1 -all" "second string"', help: 'one or more character-strings in quotes' },
  HINFO: { example: '"x86-64" "Linux"', help: 'cpu and os, in quotes' },
  MINFO: { example: 'rmail.example.org errors.example.org', help: 'two domain names' },
  WKS: { example: '192.0.2.1 6 25 80', help: 'IPv4 address, protocol number, then port numbers' },
  SRV: { example: '10 5 5060 sip.example.org', help: 'priority weight port target (the target is never compressed)' },
  NAPTR: { example: '100 10 "S" "SIP+D2U" "" _sip._udp.example.org', help: 'order preference "flags" "services" "regexp" replacement' },
  DS: { example: '12345 8 2 49fd46e6c4b45c55d4ac', help: 'key tag, algorithm, digest type, digest in hex' },
  DNSKEY: { example: '257 3 8 AwEAAcUBn0vK', help: 'flags, protocol, algorithm, public key in base64' },
  RRSIG: { example: 'A 8 2 3600 20261201000000 20261101000000 12345 example.org AAECAwQF', help: 'covered type, algorithm, labels, original TTL, expiration, inception, key tag, signer, signature in base64' },
  NSEC: { example: 'next.example.org A MX RRSIG NSEC', help: 'the next name, then the types present' },
  NULL: { example: '\\# 4 deadbeef', help: 'opaque data: \\# length hex, or just hex bytes' },
};

export const FORM_TYPES = ['A', 'AAAA', 'NS', 'CNAME', 'PTR', 'MX', 'SOA', 'TXT', 'HINFO', 'MINFO', 'WKS', 'SRV', 'NAPTR', 'DS', 'DNSKEY', 'RRSIG', 'NSEC', 'NULL', 'ANY', 'AXFR'] as const;

const base64Digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64(text: string): number[] {
  const clean = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) throw new DnsError('base64 data must use A-Z a-z 0-9 + / and be padded with = to a multiple of 4 characters');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const chunk = clean.slice(i, i + 4);
    const v = [...chunk].map((c) => (c === '=' ? 0 : base64Digits.indexOf(c)));
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    out.push((n >> 16) & 0xff);
    if (chunk[2] !== '=') out.push((n >> 8) & 0xff);
    if (chunk[3] !== '=') out.push(n & 0xff);
  }
  return out;
}

function decodeHex(text: string): number[] {
  const clean = text.replace(/\s+/g, '');
  if (!/^([0-9a-fA-F]{2})*$/.test(clean)) throw new DnsError('hex data needs an even number of hex digits');
  return Array.from({ length: clean.length / 2 }, (_, i) => parseInt(clean.slice(i * 2, i * 2 + 2), 16));
}

function parseTimeField(text: string): number {
  if (/^\d+$/.test(text) && text.length !== 14) return Number(text);
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(text);
  if (!m) throw new DnsError('a time is written YYYYMMDDHHMMSS or as seconds since 1970');
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) / 1000;
  if (!(t >= 0 && t <= 0xffffffff)) throw new DnsError('time out of range');
  return t;
}

function integer(text: string | undefined, bits: number, what: string): number {
  if (text === undefined) throw new DnsError(`missing ${what}`);
  if (!/^\d+$/.test(text)) throw new DnsError(`${what} must be a whole number, not '${text}'`);
  const v = Number(text);
  if (v > 2 ** bits - 1) throw new DnsError(`${what} must be at most ${2 ** bits - 1}`);
  return v;
}

const nameCheck = (text: string | undefined, what: string): string => {
  if (text === undefined) throw new DnsError(`missing ${what}`);
  parseName(text);
  return text;
};

/** Parses the data field of a record of the given type and class. Throws DnsError with a readable message. */
export function parseRData(type: number, cls: number, text: string): RData {
  const trimmed = text.trim();
  const layout = layoutOf(type, cls);
  const strings = parseStrings(trimmed);
  if (typeof strings === 'string') throw new DnsError(strings);
  const words = strings.map((s) => String.fromCharCode(...s));
  const expect = (n: number, what: string) => {
    if (words.length < n) throw new DnsError(`missing ${what}`);
  };
  const noMore = (n: number) => {
    if (words.length > n) throw new DnsError(`unexpected '${words[n]}' after the last field`);
  };
  if (/^\\#/.test(trimmed) || layout === 'Opaque') {
    if (trimmed.startsWith('\\#')) {
      const length = integer(words[1], 16, 'length');
      const data = decodeHex(words.slice(2).join(''));
      if (data.length !== length) throw new DnsError(`the length ${length} does not match ${data.length} bytes of data`);
      return { kind: 'Opaque', data };
    }
    return { kind: 'Opaque', data: decodeHex(trimmed) };
  }
  switch (layout) {
    case 'A': {
      expect(1, 'an IPv4 address');
      noMore(1);
      const a = parseIPv4(words[0]!);
      if (!a) throw new DnsError(`'${words[0]}' is not an IPv4 address`);
      return { kind: 'A', address: a };
    }
    case 'AAAA': {
      expect(1, 'an IPv6 address');
      noMore(1);
      const a = parseIPv6(words[0]!);
      if (!a) throw new DnsError(`'${words[0]}' is not an IPv6 address`);
      return { kind: 'AAAA', address: a };
    }
    case 'Domain':
      expect(1, 'a domain name');
      noMore(1);
      return { kind: 'Domain', name: nameCheck(words[0], 'a domain name') };
    case 'MX':
      expect(2, 'the exchange');
      noMore(2);
      return { kind: 'MX', preference: integer(words[0], 16, 'preference'), exchange: nameCheck(words[1], 'the exchange') };
    case 'SOA':
      expect(7, 'the SOA fields (mname rname serial refresh retry expire minimum)');
      noMore(7);
      return {
        kind: 'SOA',
        mname: nameCheck(words[0], 'mname'),
        rname: nameCheck(words[1], 'rname'),
        serial: integer(words[2], 32, 'serial'),
        refresh: integer(words[3], 32, 'refresh'),
        retry: integer(words[4], 32, 'retry'),
        expire: integer(words[5], 32, 'expire'),
        minimum: integer(words[6], 32, 'minimum'),
      };
    case 'TXT':
      if (strings.length === 0) throw new DnsError('write at least one character-string');
      for (const s of strings) if (s.length > 255) throw new DnsError('character-string longer than 255 bytes');
      return { kind: 'TXT', strings };
    case 'HINFO':
      expect(2, 'the operating system');
      noMore(2);
      return { kind: 'HINFO', cpu: strings[0]!, os: strings[1]! };
    case 'MINFO':
      expect(2, 'the second name');
      noMore(2);
      return { kind: 'MINFO', rmailbx: nameCheck(words[0], 'rmailbx'), emailbx: nameCheck(words[1], 'emailbx') };
    case 'WKS': {
      expect(2, 'the protocol');
      const address = parseIPv4(words[0]!);
      if (!address) throw new DnsError(`'${words[0]}' is not an IPv4 address`);
      const bitmap: number[] = [];
      for (const w of words.slice(2)) {
        const port = integer(w, 16, 'port');
        while (bitmap.length <= port >> 3) bitmap.push(0);
        bitmap[port >> 3]! |= 0x80 >> (port & 7);
      }
      return { kind: 'WKS', address, protocol: integer(words[1], 8, 'protocol'), bitmap };
    }
    case 'SRV':
      expect(4, 'the target');
      noMore(4);
      return { kind: 'SRV', priority: integer(words[0], 16, 'priority'), weight: integer(words[1], 16, 'weight'), port: integer(words[2], 16, 'port'), target: nameCheck(words[3], 'the target') };
    case 'NAPTR':
      expect(6, 'the replacement');
      noMore(6);
      return { kind: 'NAPTR', order: integer(words[0], 16, 'order'), preference: integer(words[1], 16, 'preference'), flags: strings[2]!, services: strings[3]!, regexp: strings[4]!, replacement: nameCheck(words[5], 'the replacement') };
    case 'DS':
      expect(4, 'the digest');
      return { kind: 'DS', keyTag: integer(words[0], 16, 'key tag'), algorithm: integer(words[1], 8, 'algorithm'), digestType: integer(words[2], 8, 'digest type'), digest: decodeHex(words.slice(3).join('')) };
    case 'DNSKEY':
      expect(4, 'the public key');
      return { kind: 'DNSKEY', flags: integer(words[0], 16, 'flags'), protocol: integer(words[1], 8, 'protocol'), algorithm: integer(words[2], 8, 'algorithm'), publicKey: decodeBase64(words.slice(3).join('')) };
    case 'RRSIG': {
      expect(9, 'the signature');
      const covered = parseType(words[0]!);
      if (covered === null) throw new DnsError(`'${words[0]}' is not a record type`);
      return {
        kind: 'RRSIG',
        covered,
        algorithm: integer(words[1], 8, 'algorithm'),
        labels: integer(words[2], 8, 'labels'),
        originalTtl: integer(words[3], 32, 'original TTL'),
        expiration: parseTimeField(words[4]!),
        inception: parseTimeField(words[5]!),
        keyTag: integer(words[6], 16, 'key tag'),
        signer: nameCheck(words[7], 'the signer'),
        signature: decodeBase64(words.slice(8).join('')),
      };
    }
    case 'NSEC': {
      expect(1, 'the next name');
      const types = words.slice(1).map((w) => {
        const t = parseType(w);
        if (t === null) throw new DnsError(`'${w}' is not a record type`);
        return t;
      });
      return { kind: 'NSEC', next: nameCheck(words[0], 'the next name'), types };
    }
    case 'OPT':
      throw new DnsError('OPT records are made by the EDNS settings');
    default:
      throw new DnsError('unsupported record type');
  }
}

export interface BuildResult {
  message?: Message;
  /** Problems, each naming the field they are about. */
  problems: { field: string; message: string }[];
}

function toU16(text: string, what: string, problems: BuildResult['problems'], field: string, parse: (t: string) => number | null): number {
  const v = parse(text);
  if (v === null) {
    problems.push({ field, message: `'${text}' is not a ${what}` });
    return 0;
  }
  return v;
}

export function buildMessage(form: Form): BuildResult {
  const problems: BuildResult['problems'] = [];
  const header = emptyHeader();
  Object.assign(header, { id: form.id & 0xffff, qr: form.qr, opcode: form.opcode, aa: form.aa, tc: form.tc, rd: form.rd, ra: form.ra, z: form.z, ad: form.ad, cd: form.cd, rcode: form.rcode & 0xf });
  const m: Message = { header, questions: [], answers: [], authority: [], additional: [] };
  if (form.hasQuestion) {
    try {
      parseName(form.qname);
    } catch (e) {
      problems.push({ field: 'question', message: (e as Error).message });
    }
    const type = toU16(form.qtype, 'record type', problems, 'question', parseType);
    const qclass = toU16(form.qclass, 'class', problems, 'question', parseClass);
    m.questions.push({ name: form.qname, type, qclass });
  }
  for (const r of form.records) {
    const field = `record-${r.key}`;
    try {
      parseName(r.name);
    } catch (e) {
      problems.push({ field, message: `name: ${(e as Error).message}` });
    }
    const type = toU16(r.type, 'record type', problems, field, parseType);
    const rclass = toU16(r.cls, 'class', problems, field, parseClass);
    const ttlOk = /^\d+$/.test(r.ttl) && Number(r.ttl) <= 0xffffffff;
    if (!ttlOk) problems.push({ field, message: `TTL must be a whole number up to 4294967295, not '${r.ttl}'` });
    let data: RData = { kind: 'Opaque', data: [] };
    try {
      data = parseRData(type, rclass, r.rdata);
    } catch (e) {
      problems.push({ field, message: `data: ${(e as Error).message}` });
    }
    const rr: DnsRecord = { name: r.name, type, rclass, ttl: ttlOk ? Number(r.ttl) : 0, data };
    (r.section === 'answer' ? m.answers : r.section === 'authority' ? m.authority : m.additional).push(rr);
  }
  if (form.edns) {
    const options: EdnsOption[] = [];
    for (const o of form.options) {
      const code = /^\d+$/.test(o.code) && Number(o.code) <= 0xffff ? Number(o.code) : null;
      if (code === null) problems.push({ field: `option-${o.key}`, message: 'the option code is a whole number up to 65535' });
      try {
        options.push({ code: code ?? 0, data: decodeHex(o.hex) });
      } catch (e) {
        problems.push({ field: `option-${o.key}`, message: (e as Error).message });
      }
    }
    setEdns(m, { udpSize: form.udpSize, extendedRcode: 0, version: form.version, dnssecOk: form.dnssecOk, reservedFlags: 0, options });
  }
  return { message: problems.length ? undefined : m, problems };
}

let keyCounter = 1;
export const nextKey = () => keyCounter++;

export const blankRecord = (section: Section = 'answer', name = 'example.org', type = 'A'): RecordForm => ({ key: nextKey(), section, name, type, cls: 'IN', ttl: '300', rdata: RDATA_SYNTAX[type]?.example ?? '' });

export function baseForm(): Form {
  return { id: 0x1a2b, qr: false, opcode: 0, aa: false, tc: false, rd: true, ra: false, z: false, ad: false, cd: false, rcode: 0, hasQuestion: true, qname: 'www.example.org', qtype: 'A', qclass: 'IN', records: [], edns: false, udpSize: 1232, dnssecOk: false, version: 0, options: [], compress: true };
}

export interface FormPreset {
  id: string;
  label: string;
  note: string;
  make: () => Form;
}

export const PRESETS: FormPreset[] = [
  {
    id: 'query',
    label: 'Query with EDNS',
    note: 'A plain A query, with an OPT record advertising 1232 bytes and the DO bit.',
    make: () => ({ ...baseForm(), edns: true, dnssecOk: true, options: [{ key: nextKey(), code: '10', hex: '0102030405060708' }] }),
  },
  {
    id: 'answer',
    label: 'Answer with compression',
    note: 'Every repeated name becomes a two-byte pointer: the owner names of the records point back to the question.',
    make: () => ({
      ...baseForm(),
      id: 0x1a2b,
      qr: true,
      ra: true,
      aa: true,
      records: [
        { ...blankRecord('answer', 'www.example.org', 'CNAME'), rdata: 'web.example.org', ttl: '300' },
        { ...blankRecord('answer', 'web.example.org', 'A'), rdata: '192.0.2.10' },
        { ...blankRecord('authority', 'example.org', 'NS'), rdata: 'ns1.example.org', ttl: '86400' },
        { ...blankRecord('additional', 'ns1.example.org', 'AAAA'), rdata: '2001:db8::53', ttl: '86400' },
      ],
    }),
  },
  {
    id: 'mx',
    label: 'Mail exchangers',
    note: 'MX targets are compressed against names already written; SRV targets are not.',
    make: () => ({
      ...baseForm(),
      qname: 'example.org',
      qtype: 'MX',
      qr: true,
      ra: true,
      records: [
        { ...blankRecord('answer', 'example.org', 'MX'), rdata: '10 mail.example.org' },
        { ...blankRecord('answer', 'example.org', 'MX'), rdata: '20 backup.mail.example.org' },
        { ...blankRecord('additional', 'mail.example.org', 'A'), rdata: '192.0.2.25' },
        { ...blankRecord('additional', '_sip._udp.example.org', 'SRV'), rdata: '10 5 5060 mail.example.org' },
      ],
    }),
  },
  {
    id: 'nxdomain',
    label: 'NXDOMAIN with SOA',
    note: 'rcode 3 in the header, and the zone’s SOA in the authority section.',
    make: () => ({
      ...baseForm(),
      qname: 'nxdomain.example.org',
      qr: true,
      ra: true,
      aa: true,
      rcode: 3,
      records: [{ ...blankRecord('authority', 'example.org', 'SOA'), rdata: 'ns1.example.org hostmaster.example.org 2026120101 7200 3600 1209600 300', ttl: '300' }],
    }),
  },
  {
    id: 'txt',
    label: 'TXT strings',
    note: 'Character-strings are a length byte and up to 255 bytes each.',
    make: () => ({
      ...baseForm(),
      qname: 'example.org',
      qtype: 'TXT',
      qr: true,
      records: [{ ...blankRecord('answer', 'example.org', 'TXT'), rdata: '"v=spf1 include:_spf.example.org -all" "hello world"' }],
    }),
  },
];

