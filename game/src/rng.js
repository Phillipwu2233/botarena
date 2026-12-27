// Seeded pseudo-random numbers for BotArena. Everything in the app that looks
// random -- the order sequence, the Zufall-fix bot -- draws from one of these
// generators, so a duel is fully decided by its seed and the two bots.

/**
 * Hash a seed (number or text) into a 32-bit integer. Text seeds go through
 * FNV-1a so that "arena-7" and other labels work as seeds too.
 */
export function hashSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed | 0;
  const text = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

/**
 * mulberry32: a tiny, fast, well-distributed generator. The same seed always
 * produces the same stream, in every browser and in Node.
 */
export function createRng(seed) {
  let a = hashSeed(seed) | 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Derive an independent stream for one part of a duel (orders, one bot, ...). */
export function deriveRng(seed, streamLabel) {
  return createRng(`${String(seed)}|${streamLabel}`);
}
