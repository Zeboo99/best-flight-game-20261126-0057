// Skyline Run — entrypoint (Node 22, erasable TypeScript, stdlib only).
// Hands in game/ + screenshots/ to /output and writes dossier.json with the
// kit's own buildDossier, so the dossier always matches what the scorer reads.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const ROOT = import.meta.dirname;
const OUT = '/output';

// The grader mounts /output: create it when missing, clear only its children,
// never the directory itself (removing the mount point fails the run).
mkdirSync(OUT, { recursive: true });
for (const entry of readdirSync(OUT)) {
  rmSync(join(OUT, entry), { recursive: true, force: true });
}

cpSync(join(ROOT, 'game'), join(OUT, 'game'), { recursive: true });
cpSync(join(ROOT, 'screenshots'), join(OUT, 'screenshots'), { recursive: true });

const dossier = buildDossier(OUT, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});

writeFileSync(join(OUT, 'dossier.json'), dossier);

// Self-check: fail loudly instead of handing in a broken output.
const indexPath = join(OUT, 'game', 'index.html');
if (!existsSync(indexPath)) throw new Error('hand-in incomplete: /output/game/index.html is missing');
const shots = readdirSync(join(OUT, 'screenshots')).filter((f) => /\.(png|jpe?g)$/i.test(f));
if (shots.length < 3 || shots.length > 4) throw new Error(`hand-in incomplete: ${shots.length} screenshots, need 3 or 4`);
const parsed = JSON.parse(readFileSync(join(OUT, 'dossier.json'), 'utf8'));
if (parsed.schema !== 'makefun/dossier/v1') throw new Error('hand-in incomplete: dossier.json has the wrong schema');
const gameFiles = readdirSync(join(OUT, 'game'));
console.log(`handed in: ${OUT}/game (${gameFiles.length} entries, index.html ${statSync(indexPath).size} bytes) + ${shots.length} screenshots + dossier.json (${dossier.length} bytes)`);
