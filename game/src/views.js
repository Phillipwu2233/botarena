// Every BotArena screen, drawn through the painter (game/src/painter.js).
// The drawing code is shared verbatim between the browser app (real canvas)
// and the Node screenshot renderer (software rasterizer): a screen is a pure
// function of the model, plus an immediate-mode `ui` object that collects
// clickable boxes while drawing. Buttons, selects and text fields register
// their rectangle with ui.hit(id, x, y, w, h); the browser controller answers
// clicks by id. In Node the ui object simply records nothing.

import {
  ORDER_COUNT, START_CAPACITY, TIE_PRIORITY_SEAT, shortHash,
} from './engine.js';
import { BOT_STRATEGIES } from './bots.js';

export const SCENE_WIDTH = 1280;
export const SCENE_HEIGHT = 800;

export const COLORS = {
  backdrop: '#11141b',
  panel: '#1b1f2a',
  panelLight: '#252b38',
  panelDark: '#161a23',
  border: '#39415a',
  text: '#eef1f5',
  muted: '#8b93a3',
  accent: '#4fc3f7',
  accentDark: '#1d4e66',
  green: '#57d977',
  red: '#e5534b',
  gold: '#f2c94c',
  seatA: '#4fc3f7',
  seatB: '#f2994a',
};

/** A ui object that ignores input: the Node renderer's side of the bargain. */
export function createPassiveUi() {
  return {
    openSelect: null,
    focusField: null,
    blinkOn: true,
    scroll: {},
    hit() {},
  };
}

/** Shorten text with an ellipsis until it fits maxWidth at the current font. */
export function fitText(p, text, maxWidth) {
  const s = String(text);
  if (p.measure(s) <= maxWidth) return s;
  let out = s;
  while (out.length > 1 && p.measure(`${out}…`) > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

/** Greedy word wrap at the current font; returns the lines. */
export function wrapText(p, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (p.measure(next) <= maxWidth || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

export function panel(p, x, y, w, h, fill = COLORS.panel) {
  p.roundRect(x, y, w, h, 8, fill);
  p.strokeRoundRect(x, y, w, h, 8, COLORS.border, 1);
}

export function drawButton(p, ui, id, x, y, w, h, label, opts = {}) {
  const { primary = false, disabled = false, size = 15 } = opts;
  const fill = disabled ? COLORS.panelDark : primary ? COLORS.accentDark : COLORS.panelLight;
  p.roundRect(x, y, w, h, 6, fill);
  p.strokeRoundRect(x, y, w, h, 6, primary && !disabled ? COLORS.accent : COLORS.border, 1);
  p.setFont(size, primary);
  p.text(fitText(p, label, w - 12), x + w / 2, y + h / 2 + size * 0.36, disabled ? COLORS.muted : COLORS.text, 'center');
  if (!disabled) ui.hit(id, x, y, w, h);
}

export function drawSelect(p, ui, id, x, y, w, label, options) {
  const h = 40;
  p.roundRect(x, y, w, h, 6, COLORS.panelLight);
  p.strokeRoundRect(x, y, w, h, 6, COLORS.border, 1);
  p.setFont(15, false);
  p.text(fitText(p, label, w - 34), x + 12, y + h / 2 + 5, COLORS.text, 'left');
  p.setFont(13, true);
  p.text('v', x + w - 20, y + h / 2 + 5, COLORS.muted, 'center');
  ui.hit(id, x, y, w, h);
  if (ui.openSelect === id) {
    const rowH = 34;
    const listH = rowH * options.length + 8;
    p.roundRect(x, y + h + 4, w, listH, 6, COLORS.panelDark);
    p.strokeRoundRect(x, y + h + 4, w, listH, 6, COLORS.accent, 1);
    options.forEach((option, i) => {
      const oy = y + h + 8 + i * rowH;
      p.setFont(15, false);
      p.text(fitText(p, option, w - 20), x + 12, oy + 22, COLORS.text, 'left');
      ui.hit(`${id}#${i}`, x, oy, w, rowH);
    });
  }
}

export function drawTextField(p, ui, id, x, y, w, value, placeholder) {
  const h = 40;
  const focused = ui.focusField === id;
  p.roundRect(x, y, w, h, 6, COLORS.panelDark);
  p.strokeRoundRect(x, y, w, h, 6, focused ? COLORS.accent : COLORS.border, 1);
  p.setFont(16, false);
  const shown = value === '' ? placeholder : value;
  const cursor = focused && ui.blinkOn ? '|' : '';
  p.text(fitText(p, shown + cursor, w - 16), x + 10, y + h / 2 + 6, value === '' ? COLORS.muted : COLORS.text, 'left');
  ui.hit(id, x, y, w, h);
}

export function drawStepper(p, ui, id, x, y, label, value) {
  p.setFont(13, false);
  p.text(label, x, y + 14, COLORS.muted, 'left');
  drawButton(p, ui, `${id}-`, x, y + 20, 36, 32, '−', { size: 17 });
  p.setFont(17, true);
  p.text(String(value), x + 58, y + 42, COLORS.text, 'center');
  drawButton(p, ui, `${id}+`, x + 80, y + 20, 36, 32, '+', { size: 17 });
}

const TABS = [
  ['arena', 'Arena'],
  ['replay', 'Replay'],
  ['board', 'Leaderboard'],
  ['compare', 'Compare'],
  ['dev', 'Developer'],
];

export function drawHeader(p, ui, model) {
  p.fillRect(0, 0, SCENE_WIDTH, 58, COLORS.panelDark);
  p.fillRect(0, 57, SCENE_WIDTH, 1, COLORS.border);
  p.setFont(25, true);
  p.text('BOTARENA', 24, 39, COLORS.text, 'left');
  p.setFont(13, false);
  p.text('sealed-bid duels for autonomous bots', 198, 39, COLORS.muted, 'left');
  TABS.forEach(([view, label], i) => {
    const x = 612 + i * 128;
    const active = model.view === view;
    if (active) p.roundRect(x, 11, 120, 36, 6, COLORS.accentDark);
    drawButton(p, ui, `tab:${view}`, x, 11, 120, 36, label, { primary: active, size: 14 });
  });
}

export function drawFooter(p, model) {
  p.fillRect(0, 762, SCENE_WIDTH, 38, COLORS.panelDark);
  p.fillRect(0, 762, SCENE_WIDTH, 1, COLORS.border);
  p.setFont(13, false);
  const notice = model.notice || 'Lowest valid bid wins · cost is 3 per capacity unit · Seat 1 wins ties · every duel is two legs, seats swapped';
  p.text(fitText(p, notice, 1232), 24, 786, COLORS.muted, 'left');
}

/** A segmented capacity bar: `left` of `total` units remaining. */
export function drawCapacityBar(p, x, y, w, left, total, color) {
  const segW = w / total;
  for (let i = 0; i < total; i += 1) {
    const sx = x + i * segW;
    p.fillRect(sx + 1, y, segW - 2, 14, i < left ? color : COLORS.panelDark);
  }
  p.strokeRect(x, y, w, 14, COLORS.border, 1);
}

/** The identity strip: duel name, seed and log hash, big enough to read in a screenshot. */
export function drawIdentity(p, duel, x, y, w) {
  panel(p, x, y, w, 92);
  p.setFont(12, true);
  p.text('SEED', x + 16, y + 24, COLORS.muted, 'left');
  p.setFont(46, true);
  p.text(String(duel.seed), x + 16, y + 74, COLORS.gold, 'left');
  const hashX = x + 196;
  p.setFont(12, true);
  p.text('DUEL LOG HASH', hashX, y + 24, COLORS.muted, 'left');
  p.setFont(38, true);
  p.text(shortHash(duel), hashX, y + 74, COLORS.accent, 'left');
}

/** One event as a compact log row; returns nothing, draws at (x, y) with height 30. */
export function drawEventRow(p, e, names, x, y, w, selected) {
  if (selected) p.fillRect(x, y, w, 30, COLORS.accentDark);
  p.setFont(13, false);
  const bidText = (side) => (e.bids[side] === null ? 'pass' : String(e.bids[side]));
  const outcome = !e.winner ? 'nobody' : `${names[e.winner]} +${e.points[e.winner]}`;
  p.text(`L${e.leg + 1} #${e.orderIndex + 1}`, x + 8, y + 20, COLORS.muted, 'left');
  p.text(`size ${e.size} · cap ${e.ceiling}`, x + 92, y + 20, COLORS.text, 'left');
  p.text(`${names.A} ${bidText('A')}`, x + 218, y + 20, e.valid.A ? COLORS.seatA : COLORS.red, 'left');
  p.text(`${names.B} ${bidText('B')}`, x + 330, y + 20, e.valid.B ? COLORS.seatB : COLORS.red, 'left');
  p.text(outcome, x + w - 8, y + 20, e.winner ? COLORS.green : COLORS.muted, 'right');
}

/** A scrollable event list; ui.scroll[id] is the pixel offset. Returns the visible row range. */
export function drawEventList(p, ui, id, events, names, x, y, w, h, selectedN) {
  panel(p, x, y, w, h);
  const rowH = 30;
  const offset = Math.min(ui.scroll[id] || 0, Math.max(0, events.length * rowH - (h - 16)));
  p.clip(x + 2, y + 8, w - 4, h - 16);
  events.forEach((e, i) => {
    const ry = y + 8 + i * rowH - offset;
    if (ry + rowH < y || ry > y + h) return;
    drawEventRow(p, e, names, x + 6, ry, w - 12, e.n === selectedN);
    ui.hit(`${id}#${e.n}`, x + 6, ry, w - 12, rowH);
  });
  p.unclip();
  if (events.length * rowH > h - 16) {
    const trackH = h - 16;
    const thumbH = Math.max(28, (trackH * trackH) / (events.length * rowH));
    const maxOff = events.length * rowH - trackH;
    const thumbY = y + 8 + (maxOff ? (offset / maxOff) * (trackH - thumbH) : 0);
    p.fillRect(x + w - 5, thumbY, 3, thumbH, COLORS.muted);
  }
}

/** The detail card for one event: bids, validity, outcome, explanation. */
export function drawEventDetail(p, e, names, x, y, w, h) {
  panel(p, x, y, w, h, COLORS.panelLight);
  p.setFont(19, true);
  p.text(`Leg ${e.leg + 1} · Order ${e.orderIndex + 1} of ${ORDER_COUNT}`, x + 18, y + 32, COLORS.text, 'left');
  p.setFont(15, false);
  p.text(`size ${e.size} units · ceiling ${e.ceiling} · cost ${e.cost} (3 × ${e.size})`, x + 18, y + 58, COLORS.muted, 'left');
  for (const [i, side] of ['A', 'B'].entries()) {
    const bx = x + 18 + i * ((w - 54) / 2 + 18);
    const bw = (w - 54) / 2;
    const color = side === 'A' ? COLORS.seatA : COLORS.seatB;
    p.roundRect(bx, y + 74, bw, 96, 6, COLORS.panelDark);
    p.setFont(15, true);
    p.text(`${names[side]} — Seat ${e.seatOf[side] + 1}`, bx + 12, y + 98, color, 'left');
    p.setFont(30, true);
    const bidLabel = e.bids[side] === null ? 'pass' : `bid ${e.bids[side]}`;
    p.text(bidLabel, bx + 12, y + 136, COLORS.text, 'left');
    p.setFont(13, false);
    const verdict = e.bids[side] === null
      ? 'passed — no bid placed'
      : e.valid[side]
        ? (e.winner === side ? `valid — wins, earns ${e.points[side]}` : 'valid')
        : `invalid: ${e.reasons[side]}`;
    const verdictColor = e.bids[side] === null ? COLORS.muted : e.valid[side] ? COLORS.green : COLORS.red;
    p.text(fitText(p, verdict, bw - 24), bx + 12, y + 160, verdictColor, 'left');
  }
  p.setFont(16, false);
  const lines = wrapText(p, e.explanation, w - 36).slice(0, 3);
  lines.forEach((line, i) => p.text(line, x + 18, y + 202 + i * 22, COLORS.text, 'left'));
  p.setFont(13, false);
  p.text(
    fitText(p, `After this order — capacity ${names.A} ${e.capacityAfter.A}/${START_CAPACITY} · ${names.B} ${e.capacityAfter.B}/${START_CAPACITY} · leg score ${e.legScoreAfter.A} : ${e.legScoreAfter.B} · duel total ${e.scoreAfter.A} : ${e.scoreAfter.B}`, w - 36),
    x + 18, y + h - 14, COLORS.muted, 'left',
  );
}

// ---------------------------------------------------------------------------
// Screens. Each takes the shared model; the browser controller (game/src/
// main.js) owns the model and answers the ui.hit ids the widgets register.
// ---------------------------------------------------------------------------

function botLabel(bot) {
  return bot.version ? `${bot.name} ${bot.version}` : bot.name;
}

function namesOf(duel) {
  return { A: duel.botA.name, B: duel.botB.name };
}

function legLine(duel, step) {
  const leg = step <= ORDER_COUNT ? 0 : 1;
  const seat1 = leg === 0 ? duel.botA.name : duel.botB.name;
  const seat2 = leg === 0 ? duel.botB.name : duel.botA.name;
  return `Leg ${leg + 1} of 2 — ${seat1} in Seat 1, ${seat2} in Seat 2 · Seat ${TIE_PRIORITY_SEAT + 1} wins ties`;
}

function resultLine(duel) {
  if (duel.winner === 'draw') return `Draw, ${duel.totals.A} : ${duel.totals.B}`;
  const winner = duel.winner === 'A' ? duel.botA.name : duel.botB.name;
  return `${winner} wins the duel ${Math.max(duel.totals.A, duel.totals.B)} : ${Math.min(duel.totals.A, duel.totals.B)}`;
}

export function drawArena(p, ui, model) {
  const a = model.arena;
  const duel = a.duel;
  const botNames = model.bots.map((b) => b.name);
  p.setFont(13, false);
  p.text('Bot A', 24, 70, COLORS.muted, 'left');
  p.text('Bot B', 306, 70, COLORS.muted, 'left');
  p.text('Seed', 568, 70, COLORS.muted, 'left');
  drawSelect(p, ui, 'arena:a', 24, 76, 250, botNames[a.aIndex], botNames);
  p.setFont(16, true);
  p.text('vs', 290, 102, COLORS.muted, 'center');
  drawSelect(p, ui, 'arena:b', 306, 76, 250, botNames[a.bIndex], botNames);
  drawTextField(p, ui, 'arena:seed', 568, 76, 120, a.seedText, 'seed');
  drawButton(p, ui, 'arena:new', 700, 76, 110, 40, 'New duel', { primary: true });
  drawButton(p, ui, 'arena:back', 822, 76, 46, 40, '<', { size: 18 });
  drawButton(p, ui, 'arena:play', 876, 76, 96, 40, a.playing ? 'Pause' : 'Play', {});
  drawButton(p, ui, 'arena:fwd', 980, 76, 46, 40, '>', { size: 18 });
  p.setFont(15, false);
  p.text(`Order ${a.step} of ${ORDER_COUNT * 2}`, 1256, 102, COLORS.text, 'right');

  panel(p, 24, 128, 700, 92);
  p.setFont(23, true);
  p.text(`${botLabel(duel.botA)}  vs  ${botLabel(duel.botB)}`, 40, 164, COLORS.text, 'left');
  p.setFont(14, false);
  p.text(legLine(duel, Math.max(1, a.step)), 40, 190, COLORS.muted, 'left');
  p.setFont(14, true);
  const totals = a.step === 0
    ? 'Nothing played yet — step or press Play.'
    : a.step >= ORDER_COUNT * 2
      ? resultLine(duel)
      : `Running total — ${duel.botA.name} ${duel.events[a.step - 1].scoreAfter.A} : ${duel.events[a.step - 1].scoreAfter.B} ${duel.botB.name}`;
  p.text(totals, 40, 212, a.step >= ORDER_COUNT * 2 ? COLORS.gold : COLORS.text, 'left');
  drawIdentity(p, duel, 740, 128, 516);

  const names = namesOf(duel);
  if (a.step === 0) {
    panel(p, 24, 236, 560, 300, COLORS.panelLight);
    const first = duel.orders[0];
    p.setFont(19, true);
    p.text('Ready when you are', 42, 268, COLORS.text, 'left');
    p.setFont(15, false);
    p.text(`First order: size ${first.size} units · ceiling ${first.ceiling} · cost ${first.size * 3}.`, 42, 300, COLORS.muted, 'left');
    p.text('Step forward to reveal the sealed bids order by order,', 42, 330, COLORS.text, 'left');
    p.text('or press Play and watch the duel run.', 42, 354, COLORS.text, 'left');
  } else {
    drawEventDetail(p, duel.events[a.step - 1], names, 24, 236, 560, 300);
  }

  // Bot status cards.
  for (const [i, side] of ['A', 'B'].entries()) {
    const x = 24 + i * 288;
    const bot = side === 'A' ? duel.botA : duel.botB;
    const color = side === 'A' ? COLORS.seatA : COLORS.seatB;
    const at = a.step === 0
      ? { capacity: START_CAPACITY, legScore: 0, total: 0 }
      : {
        capacity: duel.events[a.step - 1].capacityAfter[side],
        legScore: duel.events[a.step - 1].legScoreAfter[side],
        total: duel.events[a.step - 1].scoreAfter[side],
      };
    panel(p, x, 548, 272, 96);
    p.setFont(16, true);
    p.text(`${bot.name} ${bot.version}`, x + 14, 574, color, 'left');
    drawCapacityBar(p, x + 14, 586, 244, at.capacity, START_CAPACITY, color);
    p.setFont(13, false);
    p.text(fitText(p, `capacity ${at.capacity}/${START_CAPACITY} · leg ${at.legScore} · total ${at.total}`, 244), x + 14, 622, COLORS.text, 'left');
    p.setFont(12, false);
    p.text(fitText(p, model.bots.find((b) => b.name === bot.name && (b.version || 'v1') === bot.version)?.blurb || '', 244), x + 14, 640, COLORS.muted, 'left');
  }

  // Progress: one tick per order, gold for leg 1, blue for leg 2.
  const px = 600;
  const pw = 656;
  p.setFont(13, false);
  p.text('Duel progress — 60 orders over two legs', px, 254, COLORS.muted, 'left');
  const tickW = pw / (ORDER_COUNT * 2);
  for (let i = 0; i < ORDER_COUNT * 2; i += 1) {
    const done = i < a.step;
    p.fillRect(px + i * tickW + 0.5, 264, tickW - 1, 12, done ? (i < ORDER_COUNT ? COLORS.gold : COLORS.accent) : COLORS.panelDark);
  }
  drawEventList(p, ui, 'arena:log', duel.events.slice(0, a.step), names, px, 292, pw, 352, a.step - 1);
}

export function drawReplay(p, ui, model) {
  const r = model.replay;
  const duel = r.duel;
  const botNames = model.bots.map((b) => b.name);
  p.setFont(13, false);
  p.text('Bot A', 24, 70, COLORS.muted, 'left');
  p.text('Bot B', 306, 70, COLORS.muted, 'left');
  p.text('Seed', 568, 70, COLORS.muted, 'left');
  drawSelect(p, ui, 'replay:a', 24, 76, 250, botNames[r.aIndex], botNames);
  p.setFont(16, true);
  p.text('vs', 290, 102, COLORS.muted, 'center');
  drawSelect(p, ui, 'replay:b', 306, 76, 250, botNames[r.bIndex], botNames);
  drawTextField(p, ui, 'replay:seed', 568, 76, 120, r.seedText, 'seed');
  drawButton(p, ui, 'replay:load', 700, 76, 130, 40, 'Load duel', { primary: true });
  drawButton(p, ui, 'replay:arena', 842, 76, 170, 40, 'Open arena duel', {});
  p.setFont(13, false);
  p.text(r.sourceLabel || '', 1256, 102, COLORS.muted, 'right');

  panel(p, 24, 128, 700, 92);
  p.setFont(23, true);
  p.text(`Replay — ${botLabel(duel.botA)} vs ${botLabel(duel.botB)}`, 40, 164, COLORS.text, 'left');
  p.setFont(14, false);
  p.text(resultLine(duel), 40, 190, COLORS.gold, 'left');
  p.setFont(14, false);
  p.text('Step through every order and read why it was won or lost.', 40, 212, COLORS.muted, 'left');
  drawIdentity(p, duel, 740, 128, 516);

  const names = namesOf(duel);
  const event = duel.events[r.step];
  drawEventDetail(p, event, names, 24, 236, 1232, 268);

  drawButton(p, ui, 'replay:start', 24, 520, 52, 40, '|<', { size: 16 });
  drawButton(p, ui, 'replay:back', 84, 520, 52, 40, '<', { size: 18 });
  drawButton(p, ui, 'replay:play', 144, 520, 96, 40, r.playing ? 'Pause' : 'Play', {});
  drawButton(p, ui, 'replay:fwd', 248, 520, 52, 40, '>', { size: 18 });
  drawButton(p, ui, 'replay:end', 308, 520, 52, 40, '>|', { size: 16 });
  p.setFont(16, true);
  p.text(`Order ${r.step + 1} of ${ORDER_COUNT * 2}`, 384, 546, COLORS.text, 'left');
  // Clickable progress track.
  const tx = 560;
  const tw = 696;
  p.fillRect(tx, 534, tw, 12, COLORS.panelDark);
  p.fillRect(tx, 534, (tw * (r.step + 1)) / (ORDER_COUNT * 2), 12, COLORS.accent);
  ui.hit('replay:seek', tx, 528, tw, 24);

  drawEventList(p, ui, 'replay:log', duel.events, names, 24, 576, 1232, 168, r.step);
}

export function drawBoard(p, ui, model) {
  const b = model.board;
  p.setFont(13, false);
  p.text('Tournament seed (one seed for every pair)', 24, 70, COLORS.muted, 'left');
  drawTextField(p, ui, 'board:seed', 24, 76, 140, b.seedText, 'seed');
  drawButton(p, ui, 'board:run', 176, 76, 120, 40, 'Run league', { primary: true });
  p.setFont(14, false);
  p.text('Every pair plays one duel. A duel is two legs with the seats swapped, so no bot gains from its seat.', 320, 102, COLORS.muted, 'left');

  const t = b.tournament;
  const x = 24;
  const y = 140;
  const w = 1232;
  panel(p, x, y, w, 66 + t.table.length * 48);
  const cols = [44, 92, 470, 540, 610, 680, 790, 940, 1090];
  const heads = ['#', 'Bot', 'P', 'W', 'D', 'L', 'League points', 'Average score', 'Total score'];
  p.setFont(13, true);
  heads.forEach((head, i) => p.text(head, x + cols[i], y + 28, COLORS.muted, i < 2 ? 'left' : 'center'));
  p.line(x + 16, y + 40, x + w - 16, y + 40, COLORS.border, 1);
  t.table.forEach((row, i) => {
    const ry = y + 66 + i * 48;
    if (i === 0) p.fillRect(x + 6, ry - 30, w - 12, 42, COLORS.panelLight);
    p.setFont(17, i === 0);
    const values = [String(i + 1), `${row.bot.name} ${row.bot.version}`, String(row.played), String(row.wins), String(row.draws), String(row.losses), String(row.points), row.averageScore.toFixed(1), String(row.totalScore)];
    values.forEach((value, ci) => {
      p.text(value, x + cols[ci], ry, ci === 1 ? COLORS.text : ci === 6 ? COLORS.gold : COLORS.text, ci < 2 ? 'left' : 'center');
    });
  });

  const by = y + 66 + t.table.length * 48 + 24;
  panel(p, x, by, w, 150);
  p.setFont(17, true);
  p.text('How the league works', x + 18, by + 32, COLORS.text, 'left');
  p.setFont(14, false);
  const lines = [
    'Each duel: 30 seeded orders, played twice with seats swapped. Lowest valid bid wins an order; the winner earns its bid minus cost (3 per unit).',
    'League points: 3 for a duel win, 1 for a draw. Average score is the bot\u2019s duel total averaged over its four duels.',
    'The table is computed live by the engine from the seed above — change the seed and run it again to see the standings move.',
  ];
  lines.forEach((line, i) => p.text(fitText(p, line, w - 36), x + 18, by + 62 + i * 24, COLORS.muted, 'left'));
  p.setFont(13, false);
  p.text('Bot interface:  bid(state) -> integer | null      Duel logs:  exportDuelLogJson(duel) · importDuelLogJson(text)      See the Developer page.', x + 18, by + 132, COLORS.accent, 'left');
}

export function drawCompare(p, ui, model) {
  const c = model.compare;
  const versionLabels = model.versions.map((v) => v.label);
  p.setFont(13, false);
  p.text('Version X', 24, 70, COLORS.muted, 'left');
  p.text('Version Y', 336, 70, COLORS.muted, 'left');
  p.text('Opponents — the same three for both versions', 24, 134, COLORS.muted, 'left');
  drawSelect(p, ui, 'compare:x', 24, 76, 300, versionLabels[c.xIndex], versionLabels);
  drawSelect(p, ui, 'compare:y', 336, 76, 300, versionLabels[c.yIndex], versionLabels);
  p.setFont(14, false);
  p.text(`Seeds: ${c.seeds.join(' · ')} — identical for X and Y`, 664, 102, COLORS.muted, 'left');
  const botNames = model.bots.map((b) => b.name);
  c.oppIndices.forEach((oppIndex, i) => {
    drawSelect(p, ui, `compare:opp${i}`, 24 + i * 312, 140, 300, botNames[oppIndex], botNames);
  });

  const r = c.result;
  const xLabel = versionLabels[c.xIndex];
  const yLabel = versionLabels[c.yIndex];
  panel(p, 24, 196, 1232, 64);
  p.setFont(17, true);
  if (r) {
    p.text(
      `${xLabel} won ${r.summary.xDuelsWon} of ${r.summary.duels} duels · ${yLabel} won ${r.summary.yDuelsWon} · average difference (Y − X): ${r.summary.averageDiff >= 0 ? '+' : ''}${r.summary.averageDiff.toFixed(1)} points per duel`,
      42, 236, COLORS.text, 'left',
    );
  } else {
    p.text('Running…', 42, 236, COLORS.text, 'left');
  }

  // Per-duel rows.
  const tx = 24;
  const ty = 276;
  panel(p, tx, ty, 560, 300);
  p.setFont(13, true);
  p.text('Opponent', tx + 16, ty + 26, COLORS.muted, 'left');
  p.text('Seed', tx + 200, ty + 26, COLORS.muted, 'center');
  p.text('X total', tx + 300, ty + 26, COLORS.muted, 'center');
  p.text('Y total', tx + 400, ty + 26, COLORS.muted, 'center');
  p.text('Diff', tx + 500, ty + 26, COLORS.muted, 'center');
  if (r) {
    r.rows.forEach((row, i) => {
      const ry = ty + 58 + i * 27;
      p.setFont(14, false);
      p.text(row.opponent.name, tx + 16, ry, COLORS.text, 'left');
      p.text(String(row.seed), tx + 200, ry, COLORS.text, 'center');
      p.text(String(row.xTotal), tx + 300, ry, COLORS.text, 'center');
      p.text(String(row.yTotal), tx + 400, ry, COLORS.text, 'center');
      p.text(`${row.diff >= 0 ? '+' : ''}${row.diff}`, tx + 500, ry, row.diff > 0 ? COLORS.green : row.diff < 0 ? COLORS.red : COLORS.muted, 'center');
    });
  }

  // Orders whose outcome changed between the two versions.
  const lx = 600;
  panel(p, lx, ty, 656, 300);
  p.setFont(15, true);
  p.text(`Orders where the result changed (${r ? r.changed.length : 0})`, lx + 16, ty + 28, COLORS.text, 'left');
  p.setFont(12, false);
  p.text('Same opponent, same seed — only the version differs.', lx + 16, ty + 48, COLORS.muted, 'left');
  if (r) {
    const list = r.changed;
    const rowH = 24;
    const visible = Math.floor((300 - 66) / rowH);
    const offset = Math.min(ui.scroll['compare:changed'] || 0, Math.max(0, list.length * rowH - visible * rowH));
    p.clip(lx + 4, ty + 58, 648, 300 - 66);
    list.forEach((ch, i) => {
      const ry = ty + 58 + i * rowH - offset;
      if (ry < ty + 40 || ry > ty + 300) return;
      p.setFont(12.5, false);
      const line = `vs ${ch.opponent.name} · seed ${ch.seed} · L${ch.leg + 1} #${ch.orderIndex + 1} (size ${ch.size}, cap ${ch.ceiling}): X ${ch.xText} → Y ${ch.yText}`;
      p.text(fitText(p, line, 640), lx + 16, ry + 16, COLORS.text, 'left');
    });
    p.unclip();
  }

  panel(p, 24, 592, 1232, 150);
  p.setFont(17, true);
  p.text('Reading the comparison', 42, 624, COLORS.text, 'left');
  p.setFont(14, false);
  const lines = [
    'Both versions sit in the same seat (side A) against the same opponents on the same seeds, so every difference above is the version, not the draw.',
    'A changed order is one where the winner — or the points the version earned on it — differs between the two runs.',
    'Developer: a bot is bid(state) -> integer | null. Versions are parameter sets of one strategy; see game/src/bots.js and the Developer page.',
  ];
  lines.forEach((line, i) => p.text(fitText(p, line, 1196), 42, 654 + i * 24, COLORS.muted, 'left'));
}

export function drawDev(p, ui, model) {
  const d = model.dev;
  panel(p, 24, 76, 600, 668);
  p.setFont(19, true);
  p.text('The bot interface', 42, 110, COLORS.text, 'left');
  p.setFont(14, false);
  const code = [
    'A bot is an object with one function:',
    '',
    '  bid(state) -> integer bid | null      // null passes',
    '',
    'state = {',
    '  orderIndex, ordersTotal, leg, seat,',
    '  size, ceiling, cost,       // the order now open',
    '  capacityLeft,              // your units left this leg',
    '  score, opponentScore,      // this leg so far',
    '  ordersLeft,                // including this order',
    '  history,                   // earlier orders, bids revealed',
    '  rng                        // your seeded stream',
    '}',
    '',
    'A bid counts only if it is an integer above cost,',
    'at most the ceiling, and you hold the capacity.',
    'Bids are sealed: you never see the current opposing bid.',
  ];
  code.forEach((line, i) => p.text(line, 42, 142 + i * 23, line.startsWith('  bid') ? COLORS.gold : COLORS.text, 'left'));
  p.setFont(17, true);
  p.text('Add a bot in code', 42, 142 + code.length * 23 + 16, COLORS.text, 'left');
  p.setFont(14, false);
  const steps = [
    '1. In game/src/bots.js, add a strategy to BOT_STRATEGIES',
    '    (a make(params) factory returning a bid function), or',
    '    reuse one with new parameters.',
    '2. Register a version in BOT_VERSION_PARAMS.',
    '3. The bot appears in every picker, the league and here.',
  ];
  steps.forEach((line, i) => p.text(line, 42, 142 + code.length * 23 + 46 + i * 23, COLORS.muted, 'left'));

  panel(p, 648, 76, 608, 330);
  p.setFont(19, true);
  p.text('Add a bot here', 666, 110, COLORS.text, 'left');
  p.setFont(13, false);
  p.text('Name', 666, 140, COLORS.muted, 'left');
  drawTextField(p, ui, 'dev:name', 666, 146, 240, d.nameText, 'e.g. Sparrow');
  p.text('Strategy', 922, 140, COLORS.muted, 'left');
  const strategyKeys = Object.keys(BOT_STRATEGIES);
  const strategyLabels = strategyKeys.map((k) => BOT_STRATEGIES[k].label);
  drawSelect(p, ui, 'dev:strategy', 922, 146, 316, strategyLabels[d.strategyIndex], strategyLabels);
  const spec = BOT_STRATEGIES[strategyKeys[d.strategyIndex]];
  Object.entries(spec.params).forEach(([key, rule], i) => {
    drawStepper(p, ui, `dev:param:${key}`, 666 + i * 196, 210, rule.label.length > 26 ? `${rule.label.slice(0, 26)}…` : rule.label, d.params[key]);
  });
  drawButton(p, ui, 'dev:add', 666, 300, 160, 40, 'Add bot', { primary: true });
  p.setFont(14, false);
  p.text(fitText(p, d.message || 'Custom bots join the Arena, Replay and Compare pickers.', 400), 842, 326, COLORS.muted, 'left');
  p.setFont(13, false);
  p.text(`${model.customBots.length} custom bot(s) added this session.`, 666, 372, COLORS.muted, 'left');

  panel(p, 648, 422, 608, 322);
  p.setFont(19, true);
  p.text('Duel logs and bot definitions as JSON', 666, 456, COLORS.text, 'left');
  p.setFont(14, false);
  const io = [
    'exportDuelLogJson(duel) writes the full record of a duel:',
    'seed, both bots, all 60 orders with both bids, and the',
    'log hash. importDuelLogJson(text) reads it back, checks',
    'the hash, and opens it in Replay — a changed log is refused.',
    '',
    'exportBotsJson(bots) / importBotsJson(text) do the same',
    'for bot definitions ({ name, strategy, params }).',
  ];
  io.forEach((line, i) => p.text(line, 666, 488 + i * 23, COLORS.muted, 'left'));
  drawButton(p, ui, 'dev:exportlog', 666, 664, 170, 40, 'Export duel log', {});
  drawButton(p, ui, 'dev:importlog', 848, 664, 170, 40, 'Import duel log', {});
  drawButton(p, ui, 'dev:exportbots', 1030, 664, 100, 40, 'Bots out', {});
  drawButton(p, ui, 'dev:importbots', 1142, 664, 100, 40, 'Bots in', {});
  p.setFont(13, false);
  p.text(fitText(p, d.ioMessage || '', 560), 666, 730, COLORS.accent, 'left');
}

/** Draw the whole app: background, header, the current screen, footer. */
export function drawApp(p, ui, model) {
  p.fillRect(0, 0, SCENE_WIDTH, SCENE_HEIGHT, COLORS.backdrop);
  drawHeader(p, ui, model);
  if (model.view === 'arena') drawArena(p, ui, model);
  else if (model.view === 'replay') drawReplay(p, ui, model);
  else if (model.view === 'board') drawBoard(p, ui, model);
  else if (model.view === 'compare') drawCompare(p, ui, model);
  else drawDev(p, ui, model);
  drawFooter(p, model);
}
