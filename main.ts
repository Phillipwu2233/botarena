// BotArena's entry program (Node 22, standard library only).
//
// It hands the app in exactly as the kit requires:
//   1. copies game/ (the static app: index.html and its ES modules, no build
//      step, no network) to the output directory;
//   2. renders the four screenshots itself, by running the app's own engine
//      and view code through the software rasterizer in tools/ -- the scenes
//      are the live duel mid-game, the replay at one order, the leaderboard
//      and the version comparison, the same scenes game/src/main.js stages
//      in a browser for ?shot= captures;
//   3. writes dossier.json with buildDossier from the vendored make.fun
//      library (vendor/makefun-game.ts, unchanged).
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';
import { renderScreenshots } from './tools/render-screenshots.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// 1. The app itself.
mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });

// 2. Fresh screenshots, rendered from the app's own code on every run, so
//    the two runs the grader makes write byte-identical files.
const shotsDir = join(out, 'screenshots');
rmSync(shotsDir, { recursive: true, force: true });
mkdirSync(shotsDir, { recursive: true });
for (const shot of renderScreenshots()) {
  writeFileSync(join(shotsDir, shot.name), shot.png);
}

// 3. The dossier, with the scorer's own caps (from the kit's main.ts): a
//    screenshot over 256 KiB, more than 4 screenshots, or an oversized game/
//    tree is refused here, locally, instead of at the gate.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: buildDossier refuses this entry: ${err.message}`);
  process.exitCode = 1;
}
