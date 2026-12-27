// The leaderboard tournament and the version comparison: both are thin,
// deterministic folds over runDuel from the engine.

import { runDuel } from './engine.js';

/**
 * A round-robin of the given bots on one seed: every unordered pair plays one
 * duel (a duel already contains both seat orders, one leg each). League
 * points: 3 for a duel win, 1 for a draw. Returns the table sorted by
 * points, then by average score, then by name.
 */
export function runTournament(bots, seed) {
  const rows = new Map(bots.map((bot) => [bot, {
    bot, played: 0, wins: 0, draws: 0, losses: 0, points: 0, totalScore: 0, averageScore: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i += 1) {
    for (let j = i + 1; j < bots.length; j += 1) {
      const duel = runDuel(bots[i], bots[j], seed);
      duels.push(duel);
      const rowA = rows.get(bots[i]);
      const rowB = rows.get(bots[j]);
      rowA.played += 1;
      rowB.played += 1;
      rowA.totalScore += duel.totals.A;
      rowB.totalScore += duel.totals.B;
      if (duel.winner === 'A') { rowA.wins += 1; rowA.points += 3; rowB.losses += 1; }
      else if (duel.winner === 'B') { rowB.wins += 1; rowB.points += 3; rowA.losses += 1; }
      else { rowA.draws += 1; rowB.draws += 1; rowA.points += 1; rowB.points += 1; }
    }
  }
  const table = [...rows.values()];
  for (const row of table) row.averageScore = row.played ? row.totalScore / row.played : 0;
  table.sort((x, y) => (y.points - x.points) || (y.averageScore - x.averageScore) || x.bot.name.localeCompare(y.bot.name));
  return { seed, table, duels };
}

/** How one order ended for the bot under test: 'self', 'opponent', or 'none'. */
function outcomeForSelf(event, selfSide) {
  if (!event.winner) return 'none';
  return event.winner === selfSide ? 'self' : 'opponent';
}

function outcomeText(kind, points) {
  if (kind === 'self') return `won the order, +${points}`;
  if (kind === 'opponent') return 'opponent took the order';
  return 'order went to nobody';
}

/**
 * Compare bot version X against bot version Y fairly: both face the same
 * opponents on the same seeds, always seated as side A of their own duel.
 * Returns one row per (opponent, seed) duel pair, the list of orders whose
 * outcome changed between the two versions' duels, and the totals.
 */
export function compareVersions(botX, botY, opponents, seeds) {
  const rows = [];
  const changed = [];
  let xDuelsWon = 0;
  let yDuelsWon = 0;
  let drawn = 0;
  let diffTotal = 0;

  for (const opponent of opponents) {
    for (const seed of seeds) {
      const duelX = runDuel(botX, opponent, seed);
      const duelY = runDuel(botY, opponent, seed);
      const xTotal = duelX.totals.A;
      const yTotal = duelY.totals.A;
      rows.push({ opponent, seed, xTotal, yTotal, diff: yTotal - xTotal });
      diffTotal += yTotal - xTotal;
      if (xTotal > duelX.totals.B) xDuelsWon += 1;
      if (yTotal > duelY.totals.B) yDuelsWon += 1;
      if (xTotal === duelX.totals.B && yTotal === duelY.totals.B) drawn += 1;

      duelX.events.forEach((eventX, index) => {
        const eventY = duelY.events[index];
        const kindX = outcomeForSelf(eventX, 'A');
        const kindY = outcomeForSelf(eventY, 'A');
        if (kindX !== kindY || eventX.points.A !== eventY.points.A) {
          changed.push({
            opponent,
            seed,
            leg: eventX.leg,
            orderIndex: eventX.orderIndex,
            size: eventX.size,
            ceiling: eventX.ceiling,
            xText: outcomeText(kindX, eventX.points.A),
            yText: outcomeText(kindY, eventY.points.A),
          });
        }
      });
    }
  }

  return {
    rows,
    changed,
    summary: {
      duels: rows.length,
      xDuelsWon,
      yDuelsWon,
      drawn,
      averageDiff: rows.length ? diffTotal / rows.length : 0,
    },
  };
}
