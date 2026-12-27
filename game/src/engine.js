// The BotArena duel engine: pure, deterministic, and free of any browser or
// Node API, so the same code runs the app in Chrome and the screenshot
// renderer in main.ts.
//
// The discipline (the sponsor's brief, word for word in effect):
//   - a duel has exactly 30 delivery orders; an order needs 1 to 5 capacity
//     units and pays at most 8 to 28 points (its price ceiling);
//   - each bot starts each playing ("leg") with 24 capacity units;
//   - on every order both bots see the size, the ceiling and their own
//     remaining capacity, and submit one hidden integer bid or pass;
//   - a bid is valid only if it is above the bot's cost (3 points per
//     capacity unit), not above the ceiling, and the bot has the capacity;
//   - the lowest valid bid wins; on equal bids a fixed seat priority decides
//     (here: Seat 1, the first seat of the leg, wins ties -- shown in the UI);
//   - the winner spends the capacity and earns its own bid minus its cost;
//   - every order sequence is played twice with the seats swapped; the
//     higher total score wins the duel, equal totals are a draw;
//   - an order with no valid bid goes to nobody.

import { createRng, deriveRng } from './rng.js';

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_SIZE = 1;
export const MAX_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;
/** The seat that wins an equal bid: seat index 0 ("Seat 1") of each leg. */
export const TIE_PRIORITY_SEAT = 0;

/** The 30 orders of a duel, drawn from the seed alone: same seed, same orders. */
export function generateOrders(seed) {
  const rng = createRng(seed);
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i += 1) {
    orders.push({
      size: MIN_SIZE + Math.floor(rng() * (MAX_SIZE - MIN_SIZE + 1)),
      ceiling: MIN_CEILING + Math.floor(rng() * (MAX_CEILING - MIN_CEILING + 1)),
    });
  }
  return orders;
}

/** The cost of an order to the bot that wins it: 3 points per capacity unit. */
export function orderCost(order) {
  return COST_PER_UNIT * order.size;
}

/**
 * Judge one returned bid. Returns { valid, reason } where reason is a short
 * lowercase phrase used in the replay explanations ("passed", "bid 9 is not
 * above cost 12", ...). A null or undefined return is a pass.
 */
export function judgeBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
  if (typeof bid !== 'number' || !Number.isFinite(bid)) return { valid: false, reason: 'returned no usable bid' };
  if (!Number.isInteger(bid)) return { valid: false, reason: `bid ${bid} is not an integer` };
  const cost = orderCost(order);
  if (bid <= cost) return { valid: false, reason: `bid ${bid} is not above cost ${cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid ${bid} is above the ceiling ${order.ceiling}` };
  if (capacityLeft < order.size) return { valid: false, reason: `only ${capacityLeft} capacity left for a size-${order.size} order` };
  return { valid: true, reason: 'valid' };
}

/** A stable key for a bot, used in seeds and in the duel log. */
export function botKey(bot) {
  return `${bot.id}@${bot.version || 'v1'}:${bot.name}`;
}

/**
 * Run one leg: `seatBots[0]` sits in Seat 1, `seatBots[1]` in Seat 2.
 * sideOfSeat maps seats back to the duel's sides ('A' and 'B'), so the log
 * always speaks of the two duelists, not of seats. Returns the leg's events
 * with running totals carried in from `carry` ({ A: score, B: score }).
 */
function runLeg(legIndex, seatBots, sideOfSeat, orders, seed, carry) {
  const capacity = { A: START_CAPACITY, B: START_CAPACITY };
  const legScore = { A: 0, B: 0 };
  const totalScore = { A: carry.A, B: carry.B };
  const histories = { A: [], B: [] };
  // One seeded stream per side and leg: even a bot playing itself (a mirror
  // match) draws independently in the two seats, and the whole leg replays
  // identically from the seed.
  const streams = {
    A: deriveRng(seed, `bot:${botKey(seatBots[sideOfSeat.indexOf('A')])}:sideA:leg${legIndex}`),
    B: deriveRng(seed, `bot:${botKey(seatBots[sideOfSeat.indexOf('B')])}:sideB:leg${legIndex}`),
  };
  const events = [];

  orders.forEach((order, orderIndex) => {
    const cost = orderCost(order);
    const rawBids = { A: null, B: null };
    const judged = { A: null, B: null };
    for (const side of ['A', 'B']) {
      const seat = sideOfSeat.indexOf(side);
      const bot = seatBots[seat];
      const state = {
        orderIndex,
        ordersTotal: ORDER_COUNT,
        leg: legIndex,
        seat,
        size: order.size,
        ceiling: order.ceiling,
        cost,
        capacityLeft: capacity[side],
        score: legScore[side],
        opponentScore: legScore[side === 'A' ? 'B' : 'A'],
        ordersLeft: ORDER_COUNT - orderIndex,
        history: histories[side].slice(),
        rng: streams[side],
      };
      let returned;
      try {
        returned = bot.bid(state);
      } catch {
        returned = null;
        judged[side] = { valid: false, reason: 'threw an error and counts as a pass' };
      }
      rawBids[side] = typeof returned === 'number' ? returned : null;
      if (!judged[side]) judged[side] = judgeBid(returned, order, capacity[side]);
    }

    // The lowest valid bid wins; an equal bid goes to the priority seat.
    let winner = null;
    let tieBroken = false;
    const validSides = ['A', 'B'].filter((side) => judged[side].valid);
    if (validSides.length === 1) {
      winner = validSides[0];
    } else if (validSides.length === 2) {
      if (rawBids.A < rawBids.B) winner = 'A';
      else if (rawBids.B < rawBids.A) winner = 'B';
      else {
        winner = sideOfSeat[TIE_PRIORITY_SEAT];
        tieBroken = true;
      }
    }

    const points = { A: 0, B: 0 };
    if (winner) {
      capacity[winner] -= order.size;
      points[winner] = rawBids[winner] - cost;
      legScore[winner] += points[winner];
      totalScore[winner] += points[winner];
    }

    const event = {
      n: legIndex * ORDER_COUNT + orderIndex,
      leg: legIndex,
      orderIndex,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      seatOf: { A: sideOfSeat.indexOf('A'), B: sideOfSeat.indexOf('B') },
      bids: { A: rawBids.A, B: rawBids.B },
      valid: { A: judged.A.valid, B: judged.B.valid },
      reasons: { A: judged.A.reason, B: judged.B.reason },
      winner,
      tieBroken,
      points,
      capacityAfter: { A: capacity.A, B: capacity.B },
      legScoreAfter: { A: legScore.A, B: legScore.B },
      scoreAfter: { A: totalScore.A, B: totalScore.B },
      explanation: '',
    };
    event.explanation = explainEvent(event, seatBots, sideOfSeat);
    events.push(event);

    for (const side of ['A', 'B']) {
      histories[side].push({
        size: order.size,
        ceiling: order.ceiling,
        cost,
        myBid: rawBids[side],
        opponentBid: rawBids[side === 'A' ? 'B' : 'A'],
        winner: winner === null ? null : winner === side ? 'me' : 'opponent',
      });
    }
  });

  return { events, legScore, totalScore };
}

/** One plain-language sentence per order: why it was won, lost, or left. */
export function explainEvent(event, seatBots, sideOfSeat) {
  const nameOf = (side) => seatBots[sideOfSeat.indexOf(side)].name;
  const { A, B } = event.reasons;
  if (!event.winner) {
    return `No valid bid: ${nameOf('A')} ${A}; ${nameOf('B')} ${B}. The order goes to nobody.`;
  }
  const winner = event.winner;
  const loser = winner === 'A' ? 'B' : 'A';
  if (event.tieBroken) {
    return `Both bid ${event.bids[winner]}. Fixed seat priority gives the order to Seat ${event.seatOf[winner] + 1} (${nameOf(winner)}), who earns ${event.points[winner]}.`;
  }
  if (!event.valid[loser]) {
    return `${nameOf(winner)} bid ${event.bids[winner]} and takes the order for ${event.points[winner]} points; ${nameOf(loser)} ${event.reasons[loser]}.`;
  }
  return `${nameOf(winner)} bid ${event.bids[winner]} against ${event.bids[loser]}: the lowest valid bid wins, earning ${event.points[winner]} points.`;
}

/**
 * Run a whole duel: the seeded order sequence twice, seats swapped for the
 * second leg. Returns everything the screens need, including the flat event
 * list (60 events) with running totals, and the duel-log hash.
 */
export function runDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const leg0 = runLeg(0, [botA, botB], ['A', 'B'], orders, seed, { A: 0, B: 0 });
  const leg1 = runLeg(1, [botB, botA], ['B', 'A'], orders, seed, { A: leg0.totalScore.A, B: leg0.totalScore.B });
  const totals = { A: leg1.totalScore.A, B: leg1.totalScore.B };
  const duel = {
    seed,
    botA: { id: botA.id, name: botA.name, version: botA.version || 'v1', strategy: botA.strategy },
    botB: { id: botB.id, name: botB.name, version: botB.version || 'v1', strategy: botB.strategy },
    orders,
    events: [...leg0.events, ...leg1.events],
    legScores: [{ A: leg0.legScore.A, B: leg0.legScore.B }, { A: leg1.legScore.A, B: leg1.legScore.B }],
    totals,
    winner: totals.A > totals.B ? 'A' : totals.B > totals.A ? 'B' : 'draw',
    hash: '',
  };
  duel.hash = duelLogHash(duel);
  return duel;
}

/** The canonical form of a duel log: exactly the fields the hash covers. */
export function canonicalDuelLog(duel) {
  return {
    kind: 'botarena-duel-log',
    version: 1,
    seed: duel.seed,
    a: `${duel.botA.id}@${duel.botA.version}:${duel.botA.name}`,
    b: `${duel.botB.id}@${duel.botB.version}:${duel.botB.name}`,
    orders: duel.orders.map((o) => [o.size, o.ceiling]),
    events: duel.events.map((e) => [
      e.leg, e.orderIndex, e.bids.A, e.bids.B, e.winner, e.points.A, e.points.B,
    ]),
    totals: [duel.totals.A, duel.totals.B],
  };
}

/** Two FNV-1a passes over the canonical log, as 16 hex characters. */
export function duelLogHash(duel) {
  const text = JSON.stringify(canonicalDuelLog(duel));
  const pass = (init) => {
    let h = init >>> 0;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  return pass(0x811c9dc5) + pass(0x01000193);
}

/** The hash as shown in the UI: the first 12 of its 16 hex characters. */
export function shortHash(duel) {
  return duel.hash.slice(0, 12);
}

/** A duel log as downloadable JSON: the full record of one duel. */
export function exportDuelLogJson(duel) {
  return JSON.stringify({
    ...canonicalDuelLog(duel),
    bots: { a: duel.botA, b: duel.botB },
    events: duel.events,
    legScores: duel.legScores,
    winner: duel.winner,
    hash: duel.hash,
  }, null, 2);
}

/**
 * Parse an exported duel log back into a duel-shaped object for the replay
 * screen. The hash is recomputed from the canonical fields; a log whose
 * contents were edited after export fails the check and is refused.
 * Returns { duel, errors }.
 */
export function importDuelLogJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { duel: null, errors: [`Not valid JSON: ${err.message}`] };
  }
  if (!parsed || parsed.kind !== 'botarena-duel-log' || !Array.isArray(parsed.events) || !parsed.bots) {
    return { duel: null, errors: ['This is not a BotArena duel log (kind "botarena-duel-log").'] };
  }
  const duel = {
    seed: parsed.seed,
    botA: parsed.bots.a,
    botB: parsed.bots.b,
    orders: parsed.orders.map((o) => (Array.isArray(o) ? { size: o[0], ceiling: o[1] } : o)),
    events: parsed.events,
    legScores: parsed.legScores,
    totals: { A: parsed.totals[0], B: parsed.totals[1] },
    winner: parsed.winner,
    hash: parsed.hash,
    imported: true,
  };
  if (duelLogHash(duel) !== parsed.hash) {
    return { duel: null, errors: ['Hash mismatch: the log was changed after it was exported.'] };
  }
  return { duel, errors: [] };
}
