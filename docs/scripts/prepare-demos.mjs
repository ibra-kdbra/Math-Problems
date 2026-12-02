#!/usr/bin/env node
/**
 * Copies the browser demos declared in project manifests (`demo:` in project.yaml) into
 * docs/public/demos/<project-id>/, so that the built site serves them under /demos/<project-id>/.
 * Runs before `astro dev` and `astro build` (npm pre-scripts); the output directory is git-ignored.
 *
 * For every demo it
 *   - copies the demo root without tests, Markdown, manifests and anything listed in `exclude`
 *     (or only the paths listed in `include`);
 *   - removes references to third-party hosts from the HTML pages (the site makes no third-party
 *     requests) and says so;
 *   - writes poster.webp (at most 1600 px wide) and poster-sm.webp (640 px, for cards) from the manifest's `poster` image;
 *   - writes demos/index.json, a list of what was copied.
 *
 * A demo is only replaced when its sources changed, and replaced by renaming a finished copy, so a
 * build that runs at the same time never sees a half-written demo.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { parse } from 'yaml';

const docsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(docsDir, '..');
const outRoot = join(docsDir, 'public', 'demos');

const SKIP_DIRS = new Set(['.git', 'node_modules', 'build', 'dist', '.venv', 'venv', '.astro']);
/** Never copied into a demo, whatever the manifest says. */
const DEFAULT_EXCLUDE = ['test', 'tests', 'node_modules', '.git', '*.md', 'project.yaml', '*.test.js', '*.test.cjs', 'eslint.config.*', '*.pdf', '.*'];

const posix = (p) => p.split(sep).join('/');

/** Glob with `*` only, matched against the whole relative path or the file name. */
function matcher(pattern) {
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);
  return (relPath) => {
    if (pattern.includes('/')) return relPath === pattern || relPath.startsWith(`${pattern}/`);
    return relPath.split('/').some((part) => re.test(part));
  };
}

function findManifests(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) findManifests(join(dir, entry.name), found);
    } else if (entry.name === 'project.yaml') {
      found.push(join(dir, entry.name));
    }
  }
  return found;
}

function listFiles(dir, base = dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, files);
    else files.push(posix(relative(base, full)));
  }
  return files.sort();
}

function selectFiles(root, demo) {
  const excluded = [...DEFAULT_EXCLUDE, ...(demo.exclude ?? [])].map(matcher);
  const included = demo.include?.length ? demo.include.map((p) => p.replace(/\/$/, '')) : null;
  return listFiles(root).filter((file) => {
    if (excluded.some((isExcluded) => isExcluded(file))) return false;
    if (included && !included.some((p) => file === p || file.startsWith(`${p}/`))) return false;
    return true;
  });
}

/** Drops <link>/<script> tags that point at another host; returns the new HTML and what was removed. */
function stripThirdParty(html) {
  const removed = [];
  const pattern = /<(link|script)\b[^>]*?\b(?:href|src)=["'](https?:)?\/\/[^"']+["'][^>]*>(?:\s*<\/script>)?/gi;
  // Repeat until nothing changes, so that removing one tag cannot join the pieces of another.
  let out = html;
  for (let previous = ''; previous !== out; ) {
    previous = out;
    out = out.replace(pattern, (tag) => {
      removed.push(tag.match(/(?:href|src)=["']([^"']+)/i)?.[1] ?? tag);
      return '';
    });
  }
  return { html: out, removed };
}

/**
 * poster.webp (at most 1600 px wide, for the demo frame and the page hero), poster-sm.webp (640 px, for cards)
 * and, when the project has a `<poster>-narrow` image next to its poster, poster-narrow.webp (for the
 * phone-shaped frame; see capture-posters.mjs). A `<poster>-card` image, when present, is the picture
 * of the running program alone (no page around it): poster-card.webp, which the page hero, the project
 * cards and the gallery prefer, because they crop to 16:10.
 */
async function writePoster(source, target) {
  const narrow = source.replace(/(\.[a-z]+)$/, '-narrow$1');
  if (existsSync(narrow)) await sharp(narrow).resize({ width: 800, withoutEnlargement: true }).webp({ quality: 80 }).toFile(target.replace(/poster\.webp$/, 'poster-narrow.webp'));
  const card = source.replace(/(\.[a-z]+)$/, '-card$1');
  if (existsSync(card)) await sharp(card).resize({ width: 1280, withoutEnlargement: true }).webp({ quality: 80 }).toFile(target.replace(/poster\.webp$/, 'poster-card.webp'));
  await sharp(source).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82 }).toFile(target);
  await sharp(source).resize({ width: 640, withoutEnlargement: true }).webp({ quality: 78 }).toFile(target.replace(/poster\.webp$/, 'poster-sm.webp'));
}

const manifests = findManifests(repoRoot)
  .sort()
  .map((file) => ({ file, data: parse(readFileSync(file, 'utf8')) }))
  .filter(({ data }) => data?.demo);

mkdirSync(outRoot, { recursive: true });
const index = [];
let copied = 0;

for (const { file, data } of manifests) {
  const id = String(data.id);
  const projectDir = dirname(file);
  const demo = data.demo;
  const root = resolve(projectDir, demo.root ?? '.');
  if (!existsSync(join(root, demo.entry))) {
    throw new Error(`${relative(repoRoot, file)}: demo entry '${demo.entry}' not found in ${relative(repoRoot, root)}`);
  }
  const files = selectFiles(root, demo);
  if (!files.includes(demo.entry)) {
    throw new Error(`${relative(repoRoot, file)}: demo entry '${demo.entry}' is excluded from the copy`);
  }
  const poster = demo.poster ? join(projectDir, demo.poster) : null;
  if (poster && !existsSync(poster)) throw new Error(`${relative(repoRoot, file)}: demo poster '${demo.poster}' not found`);

  const hash = createHash('sha1');
  for (const f of files) {
    const st = statSync(join(root, f));
    hash.update(`${f}:${st.size}:${st.mtimeMs}\n`);
  }
  if (poster) hash.update(`poster:${statSync(poster).mtimeMs}`);
  if (poster && existsSync(poster.replace(/(\.[a-z]+)$/, '-narrow$1'))) hash.update(`narrow:${statSync(poster.replace(/(\.[a-z]+)$/, '-narrow$1')).mtimeMs}`);
  if (poster && existsSync(poster.replace(/(\.[a-z]+)$/, '-card$1'))) hash.update(`card:${statSync(poster.replace(/(\.[a-z]+)$/, '-card$1')).mtimeMs}`);
  hash.update(JSON.stringify(demo));
  hash.update('prepare-v4'); // bump when this script changes what it writes
  const digest = hash.digest('hex').slice(0, 16);

  const target = join(outRoot, id);
  const stamp = join(target, '.demo-hash');
  const bytes = files.reduce((sum, f) => sum + statSync(join(root, f)).size, 0);
  index.push({ id, entry: demo.entry, files: files.length, bytes, poster: poster ? 'poster.webp' : null });
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === digest) continue;

  const staging = `${target}.tmp-${process.pid}`;
  rmSync(staging, { recursive: true, force: true });
  for (const f of files) {
    const to = join(staging, f);
    mkdirSync(dirname(to), { recursive: true });
    if (/\.html?$/i.test(f)) {
      const { html, removed } = stripThirdParty(readFileSync(join(root, f), 'utf8'));
      for (const url of removed) console.warn(`[demos] ${id}/${f}: removed third-party reference ${url}`);
      writeFileSync(to, html);
    } else {
      copyFileSync(join(root, f), to);
    }
  }
  if (poster) await writePoster(poster, join(staging, 'poster.webp'));
  writeFileSync(join(staging, '.demo-hash'), digest);
  rmSync(target, { recursive: true, force: true });
  renameSync(staging, target);
  copied++;
}

// Demos that no manifest declares any more.
const declared = new Set(index.map((d) => d.id));
for (const entry of readdirSync(outRoot, { withFileTypes: true })) {
  if (entry.isDirectory() && !declared.has(entry.name) && !entry.name.includes('.tmp-')) {
    rmSync(join(outRoot, entry.name), { recursive: true, force: true });
  }
}
writeFileSync(join(outRoot, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
const kb = Math.round(index.reduce((s, d) => s + d.bytes, 0) / 1024);
console.log(`[demos] ${index.length} demos (${kb} kB), ${copied} refreshed -> public/demos/`);
