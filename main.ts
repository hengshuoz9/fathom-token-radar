// Fathom, a token-radar-01 entry. Node 22, standard library only.
//
// Reads the sealed snapshot at /input/snapshot.json (or --input), writes the ranked board to
// /output/board.json, writes data.js beside the page, copies dashboard/ and screenshots/ into
// /output (screenshots/screenshots.b64.json is decoded to .png files), and writes /output/dossier.json with buildDossier from vendor/makefun-board.ts.
// Two runs write the same bytes: no clock, no random, no network.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o755 });
  chmodSync(path, 0o755);
}

function emit(path: string, data: string | Uint8Array): void {
  writeFileSync(path, data);
  chmodSync(path, 0o644);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`fathom: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`fathom: the board fails the gate: ${issue}\n`);
  process.exit(1);
}

ensureDir(out);
emit(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
emit(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  ensureDir(to);
  const names = readdirSync(from).filter((name) => !name.startsWith('.')).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const copied: string[] = [];
  for (const name of names) {
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    if (name === 'screenshots.b64.json') {
      // The screenshots ship as base64 text in this one file so the repository is plain text; they are the PNG renders of dashboard/.
      const shots = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
      for (const png of Object.keys(shots).sort()) {
        emit(join(to, png), Buffer.from(shots[png]!, 'base64'));
        copied.push(png);
      }
      continue;
    }
    const dest = join(to, name);
    copyFileSync(path, dest);
    chmodSync(dest, 0o644);
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`fathom: screenshots/ holds ${shots.length} images; hand in 3 or 4\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`fathom: screenshots/${name} is not a dossier file name\n`);
    process.exit(1);
  }
}

emit(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES }));

process.stdout.write(
  `fathom: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ` +
    `(${radar.counts.early} early, ${radar.counts.moved_by_10} moved at least 10 places from a TVL sort)\n`,
);
