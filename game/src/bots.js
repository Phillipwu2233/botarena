// The bots of BotArena: five built-in strategies, each in two versions, plus a
// factory that turns a plain definition ({ name, strategy, params }) into a
// bot. A bot is an object with a bid(state) function:
//
//   bid(state) -> integer bid, or null to pass
//
// state is everything a bot may see on its turn:
//   { orderIndex, ordersTotal, leg, seat, size, ceiling, cost,
//     capacityLeft, score, opponentScore, ordersLeft, history, rng }
// where cost is 3 points per capacity unit of the order, ordersLeft counts the
// order now being bid on, history lists this leg's earlier orders with both
// bids revealed, and rng() is a seeded stream that belongs to this bot and
// this duel, so even a "random" bot is deterministic for a given seed.
//
// Bots never see the opponent's current bid: bids are sealed.

/** The five strategies, as parameterised factories. */
export const BOT_STRATEGIES = {
  sprint: {
    label: 'Sprint — bids the minimum to win volume',
    params: {
      markup: { min: 1, max: 6, step: 1, label: 'Markup over cost' },
      skipBigMargin: { min: 0, max: 12, step: 1, label: 'Pass on size-5 orders under this margin (0 = never)' },
    },
    make(p) {
      return (s) => {
        if (s.capacityLeft < s.size) return null;
        const margin = s.ceiling - s.cost;
        if (s.size >= 5 && p.skipBigMargin > 0 && margin < p.skipBigMargin) return null;
        const bid = s.cost + p.markup;
        return bid <= s.ceiling ? bid : null;
      };
    },
  },
  marge: {
    label: 'Marge — bids a share of the margin',
    params: {
      share: { min: 30, max: 95, step: 5, label: 'Share of the margin to bid (%)' },
      minMargin: { min: 1, max: 10, step: 1, label: 'Pass under this margin' },
    },
    make(p) {
      return (s) => {
        if (s.capacityLeft < s.size) return null;
        const margin = s.ceiling - s.cost;
        if (margin < p.minMargin) return null;
        const bid = s.cost + Math.max(1, Math.round((margin * p.share) / 100));
        return bid <= s.ceiling ? bid : null;
      };
    },
  },
  taktik: {
    label: 'Taktik — adapts to capacity pressure and order size',
    params: {
      smallBoost: { min: 0, max: 40, step: 5, label: 'Extra share for size-1 orders (%)' },
      bigCut: { min: 0, max: 40, step: 5, label: 'Share cut for size-5 orders (%)' },
    },
    make(p) {
      // Share of the margin bid, by order size, before the pressure adjustment.
      const shareBySize = [0, 55 + p.smallBoost, 50 + p.smallBoost / 2, 45, 38, 55 - p.bigCut];
      return (s) => {
        if (s.capacityLeft < s.size) return null;
        const margin = s.ceiling - s.cost;
        if (margin < 1) return null;
        // Capacity pressure: remaining capacity against what the orders still
        // to come would need at the average size of 3 units.
        const pressure = s.capacityLeft / Math.max(1, s.ordersLeft * 3);
        let share = shareBySize[s.size];
        if (pressure > 1.1) share += 15; // capacity to spare: win the order
        if (pressure < 0.6) share -= 15; // capacity scarce: keep it for better orders
        if (pressure < 0.6 && s.size >= 4 && share < 45) return null;
        const bid = s.cost + Math.min(margin, Math.max(1, Math.round((margin * share) / 100)));
        return bid <= s.ceiling ? bid : null;
      };
    },
  },
  zufall: {
    label: 'Zufall-fix — seeded pseudo-random bids',
    params: {
      passPercent: { min: 0, max: 60, step: 5, label: 'Chance to pass (%)' },
      skew: { min: 0, max: 2, step: 1, label: 'Skew toward low bids (0 none, 2 strong)' },
    },
    make(p) {
      return (s) => {
        if (s.capacityLeft < s.size) return null;
        const margin = s.ceiling - s.cost;
        if (margin < 1) return null;
        if (s.rng() * 100 < p.passPercent) return null;
        let draw = s.rng();
        for (let i = 0; i < p.skew; i += 1) draw *= s.rng();
        return s.cost + 1 + Math.floor(draw * margin);
      };
    },
  },
  frugal: {
    label: 'Frugal — only small orders or fat margins',
    params: {
      maxSize: { min: 1, max: 5, step: 1, label: 'Largest order size to bid on' },
      fatMargin: { min: 4, max: 16, step: 1, label: 'Margin that makes any size worth it' },
      share: { min: 20, max: 80, step: 5, label: 'Share of the margin to bid (%)' },
    },
    make(p) {
      return (s) => {
        if (s.capacityLeft < s.size) return null;
        const margin = s.ceiling - s.cost;
        if (margin < 1) return null;
        if (s.size > p.maxSize && margin < p.fatMargin) return null;
        const bid = s.cost + Math.max(1, Math.round((margin * p.share) / 100));
        return bid <= s.ceiling ? bid : null;
      };
    },
  },
};

/** Default (v1) and tuned (v2) parameters for every built-in bot. */
export const BOT_VERSION_PARAMS = {
  sprint: { v1: { markup: 1, skipBigMargin: 0 }, v2: { markup: 1, skipBigMargin: 6 } },
  marge: { v1: { share: 65, minMargin: 2 }, v2: { share: 50, minMargin: 1 } },
  taktik: { v1: { smallBoost: 20, bigCut: 25 }, v2: { smallBoost: 35, bigCut: 17 } },
  zufall: { v1: { passPercent: 15, skew: 0 }, v2: { passPercent: 5, skew: 2 } },
  frugal: { v1: { maxSize: 2, fatMargin: 8, share: 40 }, v2: { maxSize: 3, fatMargin: 7, share: 45 } },
};

const BOT_BLURBS = {
  sprint: 'Bids cost + 1 on everything it can carry. Wins volume, keeps almost no margin.',
  marge: 'Bids a fixed share of each order\u2019s margin and passes on thin orders.',
  taktik: 'Reads capacity pressure and order size, then shades its bid up or down.',
  zufall: 'Draws its bids from the duel\u2019s seeded stream: unpredictable, still repeatable.',
  frugal: 'Sits out most orders; strikes only on small sizes or fat margins.',
};

const BOT_NAMES = { sprint: 'Sprint', marge: 'Marge', taktik: 'Taktik', zufall: 'Zufall-fix', frugal: 'Frugal' };

/** Fill in defaults and clamp every parameter of a strategy to its declared range. */
export function normalizeParams(strategy, params) {
  const spec = BOT_STRATEGIES[strategy];
  if (!spec) return null;
  const out = {};
  for (const [key, rule] of Object.entries(spec.params)) {
    const raw = params && typeof params[key] === 'number' ? params[key] : rule.min;
    out[key] = Math.min(rule.max, Math.max(rule.min, Math.round(raw / rule.step) * rule.step));
  }
  return out;
}

/**
 * Turn a definition { name, strategy, params, version? } into a bot object
 * with a bid(state) function. Returns null when the strategy is unknown.
 */
export function createBot(definition) {
  const strategy = BOT_STRATEGIES[definition.strategy];
  if (!strategy) return null;
  const params = normalizeParams(definition.strategy, definition.params);
  const bidFn = strategy.make(params);
  return {
    id: definition.id || definition.strategy,
    name: definition.name || BOT_NAMES[definition.strategy] || definition.strategy,
    strategy: definition.strategy,
    params,
    version: definition.version || '',
    blurb: definition.blurb || BOT_BLURBS[definition.strategy] || '',
    bid: (state) => bidFn(state),
  };
}

/** One built-in bot at one version ('v1' or 'v2'), as a fresh bot object. */
export function builtinBot(botId, version = 'v1') {
  const versions = BOT_VERSION_PARAMS[botId];
  if (!versions) return null;
  return createBot({
    id: botId,
    name: BOT_NAMES[botId],
    strategy: botId,
    params: versions[version] || versions.v1,
    version,
  });
}

/** The five built-in bots at their default version, in league order. */
export const BUILTIN_BOTS = Object.keys(BOT_VERSION_PARAMS).map((id) => builtinBot(id, 'v1'));

/** Every selectable version of every built-in bot, for the comparison screen. */
export function allBotVersions() {
  const out = [];
  for (const id of Object.keys(BOT_VERSION_PARAMS)) {
    for (const version of ['v1', 'v2']) {
      const bot = builtinBot(id, version);
      out.push({ key: `${id}@${version}`, label: `${bot.name} ${version}`, bot });
    }
  }
  return out;
}

/** Serialize bot definitions (not functions) for export. */
export function exportBotsJson(bots) {
  const defs = bots.map((b) => ({ name: b.name, strategy: b.strategy, params: b.params }));
  return JSON.stringify({ kind: 'botarena-bots', version: 1, bots: defs }, null, 2);
}

/**
 * Parse an exported bots JSON back into bot objects. Returns { bots, errors }:
 * every entry that names a known strategy becomes a bot; the rest are
 * reported in errors, one line each.
 */
export function importBotsJson(text) {
  const errors = [];
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { bots: [], errors: [`Not valid JSON: ${err.message}`] };
  }
  const list = Array.isArray(parsed) ? parsed : parsed.bots;
  if (!Array.isArray(list)) return { bots: [], errors: ['Expected a "bots" array.'] };
  const bots = [];
  list.forEach((def, index) => {
    if (!def || typeof def.name !== 'string' || !BOT_STRATEGIES[def.strategy]) {
      errors.push(`Entry ${index + 1}: needs a name and a known strategy.`);
      return;
    }
    bots.push(createBot({ id: `custom-${index + 1}`, name: def.name.slice(0, 24), strategy: def.strategy, params: def.params || {} }));
  });
  return { bots, errors };
}
