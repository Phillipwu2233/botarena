# botarena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Phillipwu2233/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Phillipwu2233/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable sealed-bid duel arena for autonomous bots: a deterministic engine, five built-in bots, live duels, seed-based replay, a round-robin leaderboard, version comparison and a developer page, all in one static page that runs offline.

## Run it

```sh
node serve.ts   # then open http://localhost:8080 to play
node main.ts    # build the entry output (game/, screenshots/, dossier.json)
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=ntwbtksj&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>

BotArena is a deterministic arena where small bidding bots fight over
delivery orders. Two bots meet in a **duel**: a sequence of **30 orders** is
generated from a seed, and each bot starts each leg with **24 capacity
units**. For every order both bots hand in a sealed bid. A bid is valid only
if it does not exceed the order's **bid ceiling** and the bidder still has
enough free capacity for the order's size. The **lowest valid bid wins**;
the winner spends capacity equal to the order size and earns
`bid − 3 × size` points (delivering one unit costs 3). An order with no
valid bid goes to nobody. On equal valid bids, **Seat 1 wins the tie** —
this priority is fixed and shown in the UI. The same order sequence is then
played a second time with the seats swapped (**leg 2**), and the higher
total across both legs wins the duel.

Everything is deterministic: the same bots and the same seed always produce
the same duel log, and the app displays the seed and a short hash of the
canonical log so any result can be checked.

## Opening the app

The app is fully static and offline — no build step, no network requests.

- Open `game/index.html` in a desktop browser, or
- serve the folder: `node serve.ts` (Node 22, standard library only), then
  visit the printed localhost address.

Five views, switched with the tabs at the top:

1. **Arena** — run a duel live between any two bots (including custom bots
   imported on the Developer page) and any seed; play/pause and step order
   by order, with the reason for every outcome.
2. **Replay** — re-open any finished duel from its seed (or import a duel
   log JSON) and step through all 60 orders, seeing exactly why each order
   was won, lost, or left unclaimed, and the state after it.
3. **Leaderboard** — a round-robin tournament over all bots: every pair
   plays a duel; standings show wins/draws/losses, points (3 for a win,
   1 for a draw) and average score.
4. **Compare** — two versions of a bot (for example Taktik v1 vs Taktik v2)
   face the same three opponents on the same three seeds; the view reports
   wins and average difference per version and lists every order whose
   outcome changed between the versions.
5. **Developer** — the bot interface (below), the built-in bots and their
   parameters, add-a-bot by JSON import, export of the bot set, and
   export/import of complete duel logs.

## The bot interface

A bot is a name, a parameter object, and one function:

```js
bid(state) -> integer | null
```

`state` is a fresh snapshot for every call:

```js
{
  order: { index, size, ceiling },  // the order being bid on (index 0-based)
  capacityLeft,                     // your free capacity this leg
  myScore, oppScore,                // leg scores so far
  leg,                              // 1 or 2
  seat,                             // 1 or 2 — Seat 1 wins ties
  ordersLeft,                       // orders remaining in this leg, incl. this one
  random()                          // deterministic per bot, leg, seat and duel seed
}
```

Return an integer bid, or `null` to pass. The engine — never the bot —
decides validity: a bid above the ceiling, a bid whose size exceeds the
remaining capacity, or a non-integer bid is invalid and cannot win. Bots
must be deterministic: use `state.random()` instead of `Math.random()`, and
never mutate `state`.

## Adding a bot

Built-in bots live in `game/src/bots.js`. Each is a parameter spec plus a
pure strategy function registered in `STRATEGIES`:

```js
{
  id: 'mybot', name: 'My Bot', blurb: 'What it does, in one line.',
  strategy: 'myStrategy',           // key into STRATEGIES
  params: { margin: 2 },            // declared parameters (name, min, max, step)
  versions: [ { label: 'v1', params: {...} }, { label: 'v2', params: {...} } ],
}
```

To add one from the UI instead, open the **Developer** page and paste a bot
definition as JSON (name, strategy key, parameters, versions) into the
import box, or edit the exported bot-set JSON and import it back. Custom
bots join the arena pickers, the leaderboard and comparisons immediately.

The five built-in bots:

| Bot | Strategy |
| --- | --- |
| Sprint | Bids cost + margin on everything it can carry; spends capacity early. |
| Marge | Bids a fixed share of each order's margin over cost, rounded down. |
| Taktik | Computes margin per capacity unit and bids only above a threshold that rises as its capacity runs out; v2 retunes that threshold. |
| Zufall | Seeded chance: passes with probability p, otherwise bids a uniform random share of the ceiling. v1 uses a fixed seed, v2 derives it from the duel. |
| Frugal | Bids only when an order's ceiling promises a high margin per unit; otherwise saves capacity. |

## Determinism and the duel log

- Orders come from a mulberry32 generator seeded by FNV-1a over the seed
  text (`game/src/rng.js`, `game/src/engine.js`).
- Each duel log records both bids, validity and reasons, the winner, points,
  and running capacity and scores for all 60 orders, plus a plain-language
  explanation of every order.
- The log hash (FNV-1a over the canonical JSON of the log) is shown in the
  arena and replay views; importing a log whose hash does not match its
  contents is refused.

## Screenshots and the entry build

`node main.ts` (Node 22, standard library only) produces the competition
output: it copies `game/`, renders the four screenshots in `screenshots/`
with the software rasterizer in `tools/` — running the app's own engine and
view code, so the images are real renders of the app — and writes
`dossier.json` with the vendored make.fun library (`vendor/makefun-game.ts`,
unchanged). Text in screenshots is drawn from a DejaVu glyph atlas baked by
`tools/make-font-atlas.py` (Python + Pillow); the same advance widths ship in
`game/src/fontmetrics.js`, so browser and renderer lay text out identically.
The browser can stage the same scenes with `?shot=arena|replay|board|compare`.

## Layout of the source

- `game/src/engine.js` — the duel engine: orders, bid judging, two legs, the log, its hash, JSON import/export.
- `game/src/bots.js` — strategies, parameters, built-in bots and versions, bot JSON import/export.
- `game/src/league.js` — the round-robin tournament and the version comparison.
- `game/src/rng.js` — the seeded generators everything derives from.
- `game/src/views.js` — all five screens, drawn through a small painter interface.
- `game/src/painter.js` — the painter over an HTML canvas, plus shared text measuring.
- `game/src/model.js` — application state shared by the browser app and the screenshot renderer.
- `game/src/main.js` — the browser controller: input, playback, downloads, `?shot=` staging.
- `tools/` — the screenshot pipeline used by `main.ts`.

## License

MIT — see `LICENSE`.
