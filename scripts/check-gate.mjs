// A local stand-in for the seven gate rows. The kit's grade-local refuses this competition
// because the sealed scorer stays on the server. This checks the same shape the rules publish:
// dashboard files and the no-network rule, board rows, rank order, watchlist coverage, farm steps,
// screenshot limits, and dossier bytes equal to buildDossier(dir, {text_max_bytes: 65536}).
//
//   node scripts/check-gate.mjs out
//   node scripts/check-gate.mjs out --snapshot /path/to/snapshot.json

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const out = process.argv[2];
if (!out) {
  process.stderr.write('usage: node scripts/check-gate.mjs <output-dir> [--snapshot file]\n');
  process.exit(2);
}
const snapFlag = process.argv.indexOf('--snapshot');
const snapPath = snapFlag >= 0 ? process.argv[snapFlag + 1] : '/input/snapshot.json';

const PLAIN = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const TEXT = new Set(['.html', '.css', '.js', '.json', '.mjs', '.svg', '.md', '.txt']);
const rows = [];

function fail(id, detail) {
  rows.push({ id, ok: false, detail });
}
function pass(id, detail) {
  rows.push({ id, ok: true, detail });
}

function walk(dir, prefix, acc) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      if (ent.name.startsWith('.')) {
        acc.dot = rel;
        return;
      }
      walk(join(dir, ent.name), rel, acc);
    } else if (ent.isFile()) {
      if (!PLAIN.test(ent.name)) acc.badName = rel;
      const size = statSync(join(dir, ent.name)).size;
      acc.files.push({ rel, size, abs: join(dir, ent.name) });
      acc.bytes += size;
    } else {
      acc.odd = rel;
    }
  }
}

function networkHit(file, text) {
  const ext = extname(file);
  if (ext === '.css' && /https?:\/\//.test(text)) return 'css url';
  if (ext === '.html') {
    const attrs = text.match(/\s(?:href|src|action|poster|data)\s*=\s*["'][^"']*https?:\/\//gi);
    if (attrs) return 'html attribute';
    const style = text.match(/<style[\s\S]*?<\/style>/gi) || [];
    if (style.some((block) => /https?:\/\//.test(block))) return 'style body';
  }
  if (ext === '.js' || ext === '.mjs') {
    const specs = text.match(/(?:import|export)\s[^;]*?from\s*['"][^'"]+['"]|import\s*\(\s*['"][^'"]+['"]\s*\)|require\s*\(\s*['"][^'"]+['"]\s*\)/g) || [];
    if (specs.some((spec) => /https?:\/\//.test(spec))) return 'js import';
  }
  return null;
}

const dashRoot = join(out, 'dashboard');
const dash = { files: [], bytes: 0 };
try {
  walk(dashRoot, '', dash);
} catch {
  fail('dashboard_files', 'dashboard/ is missing');
}
if (!rows.some((r) => r.id === 'dashboard_files' && !r.ok)) {
  const names = new Set(dash.files.map((f) => f.rel));
  const hasHtml = dash.files.some((f) => f.rel === 'index.html' || f.rel.endsWith('/index.html'));
  const hasCss = dash.files.some((f) => f.rel.endsWith('.css'));
  const hasJs = dash.files.some((f) => f.rel.endsWith('.js'));
  let hit = null;
  let hitFile = null;
  if (!dash.dot && !dash.badName && !dash.odd && hasHtml && hasCss && hasJs && dash.files.length <= 400 && dash.bytes <= 4_194_304) {
    for (const file of dash.files) {
      if (!TEXT.has(extname(file.rel))) continue;
      const found = networkHit(file.rel, readFileSync(file.abs, 'utf8'));
      if (found) {
        hit = found;
        hitFile = file.rel;
        break;
      }
    }
  }
  if (dash.dot) fail('dashboard_files', `dot-directory ${dash.dot}`);
  else if (dash.badName) fail('dashboard_files', `bad name ${dash.badName}`);
  else if (dash.odd) fail('dashboard_files', `not a regular file ${dash.odd}`);
  else if (!hasHtml || !hasCss || !hasJs) fail('dashboard_files', `index.html ${hasHtml}, css ${hasCss}, js ${hasJs}`);
  else if (dash.files.length > 400 || dash.bytes > 4_194_304) fail('dashboard_files', `${dash.files.length} files, ${dash.bytes} bytes`);
  else if (hit) fail('dashboard_files', `${hitFile}: ${hit}`);
  else pass('dashboard_files', `${dash.files.length} files, ${dash.bytes} bytes, no network specifier`);
  void names;
}

let board;
try {
  board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
} catch {
  board = null;
}
const list = Array.isArray(board) ? board : board && Array.isArray(board.rows) ? board.rows : null;
let snapshot = null;
try {
  snapshot = JSON.parse(readFileSync(snapPath, 'utf8'));
} catch {
  snapshot = null;
}
const known = new Set(snapshot && Array.isArray(snapshot.protocols) ? snapshot.protocols.map((p) => p.slug) : []);

if (!list) fail('board_file', 'board.json has no rows array');
else if (list.length < 100 || list.length > 4000) fail('board_file', `${list.length} rows`);
else {
  const slugs = new Set();
  let bad = null;
  const values = [];
  for (const row of list) {
    if (!row || typeof row.slug !== 'string' || /\s/.test(row.slug) || row.slug.length < 1 || row.slug.length > 128) bad = 'slug';
    else if (slugs.has(row.slug)) bad = `duplicate ${row.slug}`;
    else if (known.size && !known.has(row.slug)) bad = `unknown slug ${row.slug}`;
    else if (typeof row.name !== 'string' || row.name.length === 0) bad = `empty name ${row.slug}`;
    else if (!Number.isSafeInteger(row.rank) || row.rank <= 0) bad = `rank ${row.slug}`;
    else if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) bad = `value ${row.slug}`;
    else if (!Array.isArray(row.farm_steps)) bad = `steps ${row.slug}`;
    if (bad) break;
    slugs.add(row.slug);
    values.push(row.implied_value_usd);
  }
  const same = values.length >= 2 && values.every((v) => v === values[0]);
  if (bad) fail('board_file', bad);
  else if (same) fail('board_file', 'every implied value is the same');
  else pass('board_file', `${list.length} rows`);

  const ordered = list.slice().sort((a, b) => a.rank - b.rank);
  let orderBad = null;
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i].rank !== i + 1) orderBad = `rank ${i + 1} is ${ordered[i].rank}`;
    else if (i > 0 && ordered[i].implied_value_usd > ordered[i - 1].implied_value_usd) orderBad = `rank ${ordered[i].rank} rises in value`;
    if (orderBad) break;
  }
  if (!bad && !same && orderBad) fail('sorted_by_value', orderBad);
  else if (!bad && !same) pass('sorted_by_value', `ranks 1..${list.length}, values non-increasing`);

  if (snapshot && Array.isArray(snapshot.watchlist)) {
    const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
    if (missing.length) fail('coverage', `missing ${missing.slice(0, 8).join(', ')}`);
    else pass('coverage', `${snapshot.watchlist.length} / ${snapshot.watchlist.length} watchlist slugs`);
  } else fail('coverage', `could not read watchlist at ${snapPath}`);

  let stepBad = null;
  for (const row of list) {
    const steps = row.farm_steps || [];
    if (steps.length < 3 || steps.length > 12) stepBad = `${row.slug} has ${steps.length} steps`;
    else {
      for (const step of steps) {
        const n = String(step).trim().length;
        if (n < 20 || n > 600) stepBad = `${row.slug} step length ${n}`;
      }
    }
    if (stepBad) break;
  }
  if (stepBad) fail('farm_steps', stepBad);
  else pass('farm_steps', `${list.length} plans, 3 to 12 steps each`);
}

function pngSize(buf) {
  if (buf.length < 24 || buf[0] !== 0x89 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 8 < buf.length) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc2) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  return null;
}

let shotNames = [];
try {
  shotNames = readdirSync(join(out, 'screenshots')).filter((name) => !name.startsWith('.') && statSync(join(out, 'screenshots', name)).isFile()).sort();
} catch {
  shotNames = [];
}
if (shotNames.length < 3 || shotNames.length > 4) fail('screenshots', `${shotNames.length} files`);
else {
  let shotBad = null;
  const dims = [];
  for (const name of shotNames) {
    if (!PLAIN.test(name)) shotBad = `name ${name}`;
    const buf = readFileSync(join(out, 'screenshots', name));
    if (buf.length > 524_288) shotBad = `${name} is ${buf.length} bytes`;
    const size = pngSize(buf) || jpegSize(buf);
    if (!size) shotBad = `${name} is not a whole PNG or JPEG`;
    else {
      const long = Math.max(size.w, size.h);
      const short = Math.min(size.w, size.h);
      if (long > 1440 || short < 800) shotBad = `${name} is ${size.w}x${size.h}`;
      dims.push(`${name} ${size.w}x${size.h} ${buf.length}`);
    }
    if (shotBad) break;
  }
  if (shotBad) fail('screenshots', shotBad);
  else pass('screenshots', dims.join('; '));
}

const dossierUrl = pathToFileURL(join(process.cwd(), 'vendor/makefun-board.ts')).href;
const { buildDossier } = await import(dossierUrl);
let actual;
try {
  actual = readFileSync(join(out, 'dossier.json'));
} catch {
  actual = null;
}
if (!actual) fail('dossier_matches', 'dossier.json is missing');
else {
  try {
    const expected = Buffer.from(buildDossier(out, { text_max_bytes: 65536 }));
    if (actual.length > 1_572_864) fail('dossier_matches', `${actual.length} bytes exceeds 1.5 MiB`);
    else if (!actual.equals(expected)) fail('dossier_matches', `bytes differ: file ${actual.length}, buildDossier ${expected.length}`);
    else pass('dossier_matches', `${actual.length} bytes match buildDossier`);
  } catch (err) {
    fail('dossier_matches', err instanceof Error ? err.message : String(err));
  }
}

let failed = 0;
for (const row of rows) {
  process.stdout.write(`${row.ok ? 'pass' : 'FAIL'}  ${row.id}  ${row.detail}\n`);
  if (!row.ok) failed += 1;
}
process.exit(failed === 0 ? 0 : 1);
