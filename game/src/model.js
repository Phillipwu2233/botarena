// The shared app model: the state every screen draws from, and the functions
// that (re)compute its derived parts. The browser controller (main.js) and
// the Node screenshot renderer (tools/render-screenshots.js) both build the
// model through here, so a screenshot shows exactly what the app shows.

import { BUILTIN_BOTS, BOT_VERSION_PARAMS, allBotVersions } from './bots.js';
import { runDuel } from './engine.js';
import { compareVersions, runTournament } from './league.js';

export const DEFAULT_SEED = '2026';
export const COMPARE_SEEDS = [11, 222, 3333];

/** A seed field's text as a seed value: digits become a number, else text. */
export function parseSeed(text) {
  const trimmed = String(text).trim();
  return /^-?\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : trimmed || DEFAULT_SEED;
}

export function createModel() {
  const model = {
    view: 'arena',
    notice: '',
    builtinBots: BUILTIN_BOTS,
    bots: [...BUILTIN_BOTS],
    customBots: [],
    versions: allBotVersions(),
    arena: { aIndex: 0, bIndex: 1, seedText: DEFAULT_SEED, duel: null, step: 0, playing: false },
    replay: { aIndex: 0, bIndex: 1, seedText: DEFAULT_SEED, duel: null, step: 23, playing: false, sourceLabel: 'From seed' },
    board: { seedText: '7', tournament: null },
    compare: { xIndex: 4, yIndex: 5, oppIndices: [0, 1, 4], seeds: COMPARE_SEEDS, result: null },
    dev: { nameText: '', strategyIndex: 0, params: { ...BOT_VERSION_PARAMS.sprint.v1 }, message: '', ioMessage: '' },
  };
  model.arena.duel = runDuel(model.bots[0], model.bots[1], parseSeed(model.arena.seedText));
  model.replay.duel = model.arena.duel;
  model.board.tournament = runTournament(BUILTIN_BOTS, parseSeed(model.board.seedText));
  runCompare(model);
  return model;
}

export function recomputeArena(model) {
  const a = model.arena;
  a.duel = runDuel(model.bots[a.aIndex], model.bots[a.bIndex], parseSeed(a.seedText));
  a.step = 0;
  a.playing = false;
}

export function recomputeReplay(model) {
  const r = model.replay;
  r.duel = runDuel(model.bots[r.aIndex], model.bots[r.bIndex], parseSeed(r.seedText));
  r.step = 0;
  r.playing = false;
  r.sourceLabel = 'From seed';
}

export function runBoard(model) {
  model.board.tournament = runTournament(BUILTIN_BOTS, parseSeed(model.board.seedText));
}

export function runCompare(model) {
  const c = model.compare;
  const x = model.versions[c.xIndex].bot;
  const y = model.versions[c.yIndex].bot;
  const opponents = c.oppIndices.map((i) => model.bots[i]);
  c.result = compareVersions(x, y, opponents, c.seeds);
}
