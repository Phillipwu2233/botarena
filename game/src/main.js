// BotArena's browser controller: owns the canvas, the model and every input.
// The screens themselves live in views.js and draw through painter.js; this
// file only translates clicks, keys and time into model changes, then asks
// for a repaint.
//
// Opened with ?shot=arena|replay|board|compare&seed=N&step=K it stages that
// one scene instead of running interactively, paints it, and sets
// window.__shotReady -- the same staging the kit's starter uses, so the
// screenshots in the entry are captures of this app and nothing else.

import { createCanvasPainter } from './painter.js';
import { SCENE_WIDTH, SCENE_HEIGHT, drawApp } from './views.js';
import { createModel, recomputeArena, recomputeReplay, runBoard, runCompare, parseSeed } from './model.js';
import { BOT_STRATEGIES, BOT_VERSION_PARAMS, createBot, exportBotsJson, importBotsJson } from './bots.js';
import { exportDuelLogJson, importDuelLogJson } from './engine.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const ctx = canvas.getContext('2d');
const model = createModel();

const ui = {
  hits: [],
  openSelect: null,
  focusField: null,
  blinkOn: true,
  scroll: {},
  hit(id, x, y, w, h) {
    this.hits.push({ id, x, y, w, h });
  },
};

function stageShot(name) {
  const seed = params.get('seed');
  if (seed) {
    model.arena.seedText = seed;
    model.replay.seedText = seed;
    recomputeArena(model);
    model.replay.duel = model.arena.duel;
  }
  const stepParam = Number.parseInt(params.get('step') ?? '', 10);
  if (name === 'arena') {
    model.view = 'arena';
    model.arena.step = Number.isInteger(stepParam) ? stepParam : 18;
    ui.scroll['arena:log'] = Math.max(0, model.arena.step * 30 - 336);
  } else if (name === 'replay') {
    model.view = 'replay';
    model.replay.step = Number.isInteger(stepParam) ? stepParam : 23;
    ui.scroll['replay:log'] = Math.max(0, (model.replay.step + 1) * 30 - 152);
  } else if (name === 'board') {
    model.view = 'board';
  } else if (name === 'compare') {
    model.view = 'compare';
  }
}

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = SCENE_WIDTH * dpr;
  canvas.height = SCENE_HEIGHT * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function paint() {
  ui.hits = [];
  const painter = createCanvasPainter(ctx, SCENE_WIDTH, SCENE_HEIGHT);
  drawApp(painter, ui, model);
}

function download(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickFile(onText) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (file) file.text().then(onText);
  });
  input.click();
}

function strategyKeyAt(index) {
  return Object.keys(BOT_STRATEGIES)[index];
}

function setNotice(text) {
  model.notice = text;
  status.textContent = text;
}

const actions = {
  'arena:new': () => { recomputeArena(model); setNotice('New duel dealt from the seed.'); },
  'arena:play': () => { model.arena.playing = !model.arena.playing && model.arena.step < 60; },
  'arena:back': () => { model.arena.step = Math.max(0, model.arena.step - 1); model.arena.playing = false; },
  'arena:fwd': () => { model.arena.step = Math.min(60, model.arena.step + 1); model.arena.playing = false; },
  'replay:load': () => { recomputeReplay(model); setNotice('Replay loaded from the seed.'); },
  'replay:arena': () => {
    model.replay.duel = model.arena.duel;
    model.replay.step = Math.max(0, model.arena.step - 1);
    model.replay.sourceLabel = 'From the arena';
  },
  'replay:play': () => { model.replay.playing = !model.replay.playing && model.replay.step < 59; },
  'replay:start': () => { model.replay.step = 0; model.replay.playing = false; },
  'replay:back': () => { model.replay.step = Math.max(0, model.replay.step - 1); model.replay.playing = false; },
  'replay:fwd': () => { model.replay.step = Math.min(59, model.replay.step + 1); model.replay.playing = false; },
  'replay:end': () => { model.replay.step = 59; model.replay.playing = false; },
  'board:run': () => { runBoard(model); setNotice('League recomputed from the seed.'); },
  'dev:add': () => {
    const d = model.dev;
    const name = d.nameText.trim();
    if (!name) { d.message = 'Give the bot a name first.'; return; }
    const bot = createBot({ id: `custom-${model.customBots.length + 1}`, name, strategy: strategyKeyAt(d.strategyIndex), params: d.params });
    model.customBots.push(bot);
    model.bots.push(bot);
    d.message = `${name} added — find it in the Arena, Replay and Compare pickers.`;
    d.nameText = '';
  },
  'dev:exportlog': () => {
    download('botarena-duel-log.json', exportDuelLogJson(model.arena.duel));
    model.dev.ioMessage = 'Duel log of the current arena duel downloaded.';
  },
  'dev:importlog': () => pickFile((text) => {
    const { duel, errors } = importDuelLogJson(text);
    if (duel) {
      model.replay.duel = duel;
      model.replay.step = 0;
      model.replay.sourceLabel = 'Imported log';
      model.view = 'replay';
      model.dev.ioMessage = 'Log imported and opened in Replay.';
    } else {
      model.dev.ioMessage = errors.join(' ');
    }
    paint();
  }),
  'dev:exportbots': () => {
    const bots = model.customBots.length ? model.customBots : model.bots;
    download('botarena-bots.json', exportBotsJson(bots));
    model.dev.ioMessage = `Exported ${bots.length} bot definition(s).`;
  },
  'dev:importbots': () => pickFile((text) => {
    const { bots, errors } = importBotsJson(text);
    for (const bot of bots) {
      bot.id = `custom-${model.customBots.length + 1}`;
      model.customBots.push(bot);
      model.bots.push(bot);
    }
    model.dev.ioMessage = bots.length
      ? `Imported ${bots.length} bot(s). ${errors.join(' ')}`.trim()
      : errors.join(' ');
    paint();
  }),
};

function applySelect(id, index) {
  const [screen, field] = id.split(':');
  if (screen === 'arena') model.arena[field === 'a' ? 'aIndex' : 'bIndex'] = index;
  else if (screen === 'replay') model.replay[field === 'a' ? 'aIndex' : 'bIndex'] = index;
  else if (screen === 'compare') {
    if (field === 'x') model.compare.xIndex = index;
    else if (field === 'y') model.compare.yIndex = index;
    else model.compare.oppIndices[Number(field.slice(3))] = index;
    runCompare(model);
  } else if (screen === 'dev' && field === 'strategy') {
    model.dev.strategyIndex = index;
    // Reset the form to the newly picked strategy's default (v1) parameters.
    model.dev.params = { ...BOT_VERSION_PARAMS[strategyKeyAt(index)].v1 };
  }
}

function fieldValue(id) {
  if (id === 'arena:seed') return model.arena.seedText;
  if (id === 'replay:seed') return model.replay.seedText;
  if (id === 'board:seed') return model.board.seedText;
  if (id === 'dev:name') return model.dev.nameText;
  return '';
}

function setFieldValue(id, value) {
  if (id === 'arena:seed') model.arena.seedText = value;
  else if (id === 'replay:seed') model.replay.seedText = value;
  else if (id === 'board:seed') model.board.seedText = value;
  else if (id === 'dev:name') model.dev.nameText = value;
}

function dispatch(id, hit, point) {
  if (id.startsWith('tab:')) {
    model.view = id.slice(4);
    ui.openSelect = null;
    return;
  }
  if (id.includes('#') && !id.includes(':log') && !id.includes(':changed')) {
    const [selectId, indexText] = id.split('#');
    applySelect(selectId, Number(indexText));
    ui.openSelect = null;
    return;
  }
  if (id.startsWith('arena:log#')) {
    model.arena.step = Number(id.split('#')[1]) + 1;
    model.arena.playing = false;
    return;
  }
  if (id.startsWith('replay:log#')) {
    model.replay.step = Number(id.split('#')[1]);
    model.replay.playing = false;
    return;
  }
  if (id === 'replay:seek') {
    const fraction = Math.min(1, Math.max(0, (point.x - hit.x) / hit.w));
    model.replay.step = Math.min(59, Math.floor(fraction * 60));
    return;
  }
  if (id.startsWith('dev:param:')) {
    const key = id.slice('dev:param:'.length, -1);
    const delta = id.endsWith('+') ? 1 : -1;
    const rule = BOT_STRATEGIES[strategyKeyAt(model.dev.strategyIndex)].params[key];
    const next = (model.dev.params[key] ?? rule.min) + delta * rule.step;
    model.dev.params[key] = Math.min(rule.max, Math.max(rule.min, next));
    return;
  }
  if (id.endsWith(':seed') || id === 'dev:name') {
    ui.focusField = id;
    return;
  }
  if (actions[id]) actions[id]();
}

function scenePoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * SCENE_WIDTH,
    y: ((event.clientY - rect.top) / rect.height) * SCENE_HEIGHT,
  };
}

canvas.addEventListener('click', (event) => {
  const point = scenePoint(event);
  const hit = [...ui.hits].reverse().find((h) => point.x >= h.x && point.x <= h.x + h.w && point.y >= h.y && point.y <= h.y + h.h);
  if (!hit) {
    ui.openSelect = null;
    ui.focusField = null;
    paint();
    return;
  }
  const selectIds = ['arena:a', 'arena:b', 'replay:a', 'replay:b', 'compare:x', 'compare:y', 'compare:opp0', 'compare:opp1', 'compare:opp2', 'dev:strategy'];
  if (selectIds.includes(hit.id)) {
    ui.openSelect = ui.openSelect === hit.id ? null : hit.id;
  } else {
    dispatch(hit.id, hit, point);
    if (!hit.id.includes('#')) ui.openSelect = null;
  }
  paint();
});

canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  const listId = model.view === 'arena' ? 'arena:log' : model.view === 'replay' ? 'replay:log' : model.view === 'compare' ? 'compare:changed' : null;
  if (listId) {
    ui.scroll[listId] = Math.max(0, (ui.scroll[listId] || 0) + event.deltaY);
    paint();
  }
}, { passive: false });

window.addEventListener('keydown', (event) => {
  if (ui.focusField) {
    const id = ui.focusField;
    if (event.key === 'Enter' || event.key === 'Escape') {
      ui.focusField = null;
      if (id === 'arena:seed') actions['arena:new']();
      if (id === 'replay:seed') actions['replay:load']();
      if (id === 'board:seed') actions['board:run']();
    } else if (event.key === 'Backspace') {
      setFieldValue(id, fieldValue(id).slice(0, -1));
    } else if (event.key.length === 1 && /[0-9a-zA-Z ._-]/.test(event.key)) {
      setFieldValue(id, (fieldValue(id) + event.key).slice(0, 24));
    } else {
      return;
    }
    event.preventDefault();
    paint();
    return;
  }
  if (event.key === ' ' || event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    const fwd = event.key !== 'ArrowLeft';
    if (model.view === 'arena') {
      if (event.key === ' ') actions['arena:play']();
      else model.arena.step = Math.min(60, Math.max(0, model.arena.step + (fwd ? 1 : -1)));
    } else if (model.view === 'replay') {
      if (event.key === ' ') actions['replay:play']();
      else model.replay.step = Math.min(59, Math.max(0, model.replay.step + (fwd ? 1 : -1)));
    }
    paint();
  }
});

let lastAdvance = 0;
function frame(now) {
  requestAnimationFrame(frame);
  ui.blinkOn = Math.floor(now / 530) % 2 === 0;
  let dirty = false;
  if (model.arena.playing && now - lastAdvance > 850) {
    lastAdvance = now;
    model.arena.step = Math.min(60, model.arena.step + 1);
    if (model.arena.step >= 60) model.arena.playing = false;
    ui.scroll['arena:log'] = Math.max(0, model.arena.step * 30 - 336);
    dirty = true;
  }
  if (model.replay.playing && now - lastAdvance > 850) {
    lastAdvance = now;
    model.replay.step = Math.min(59, model.replay.step + 1);
    if (model.replay.step >= 59) model.replay.playing = false;
    ui.scroll['replay:log'] = Math.max(0, (model.replay.step + 1) * 30 - 152);
    dirty = true;
  }
  if (dirty) paint();
}

fitCanvas();
window.addEventListener('resize', () => { fitCanvas(); paint(); });

if (shot) {
  stageShot(shot);
  paint();
  requestAnimationFrame(() => {
    paint();
    window.__shotReady = true;
  });
} else {
  paint();
  requestAnimationFrame(frame);
}
