# BotArena — a replayable duel arena for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MasIndra1986/botarena-replayable-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MasIndra1986/botarena-replayable-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete browser app in which autonomous bot strategies compete
in **replayable duels**. Developers use it to watch a duel, replay a loss move
by move, and compare two versions of their own bot on identical tasks.

**Determinism is the product:** the same seed and the same two bots always
produce exactly the same duel log — in the browser, in Node, today or next
year. Every duel shows its seed and a short hash of its log, so a result can
be quoted, reopened and verified from the seed alone.

## Open the app

No build step, no network, no dependencies. Open **`game/index.html`** in
desktop Chrome (double-click it, or serve the folder with any static server):

```sh
# optional, if you prefer http:// over file://
python3 -m http.server 8080 --directory game
# then open http://localhost:8080
```

A shared link can open an exact state, e.g.
`game/index.html?screen=replay&seed=final-42&a=taktik&b=sprint&step=37`.

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**, played **twice with the seats
  swapped**. Each order needs **1–5 capacity units** and pays at most
  **8–28 points** (its price ceiling).
- Each bot starts every leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their
  own remaining capacity. Each submits one **hidden integer bid**, or passes.
- A bid is valid only if it is **above the bot's cost** (3 points per capacity
  unit), **not above the ceiling**, and the bot has enough capacity left.
- The **lowest valid bid wins**; on equal bids a **fixed seat priority**
  decides. The winner spends the capacity and earns its own bid minus cost.
- The higher total score over both legs wins the duel; equal totals draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play the duel order
   by order with both bids, the winner, capacity left and running score
   visible; play, pause, step forward and back, scrub, or click any order in
   the strip or log to jump to it. Keyboard: ←/→ step, space play/pause.
2. **Replay** — open any finished duel from its seed and step through every
   order; each order explains why it was won or lost (undercut, seat priority
   on a tie, only valid bid, trap order nobody could win). Seed and log hash
   are always on screen.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders, same seed set), with wins, draws, losses, league points (3 per
   win, 1 per draw), average score, and a head-to-head points matrix.
4. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same seeds; see the total difference, per-opponent
   bars, and the list of individual orders where the result changed.
5. **Developer page** — the bot interface, a no-code custom-bot builder
   (margin / reserve / endgame sliders), and JSON export + import of a full
   duel log. Imported logs are hash-checked: an edited log is refused.

## Built-in bots (all deterministic)

| Bot | Strategy |
| --- | --- |
| **Sprint** | Bids low to win volume: cost + 1 on small orders, a little more on big ones. |
| **Marge** | Bids for margin just under the ceiling; passes thin orders. |
| **Taktik** | Adapts price to remaining capacity and orders left; spends down late, keeps the seat-priority point. |
| **Zufall-fix** | Seeded pseudo-random bids across the profitable range. |
| **Sniper** | Passes almost everything; strikes only rich orders at cost + 2. |
| **Bankir** | Prices every unit: needs a target profit per capacity unit, easing late. |

## The bot interface

A bot is a JavaScript function or module that receives the visible state and
returns a bid or pass:

```js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  tagline: "What it tries to do.",
  color: "#38bdf8",
  bid(state) {
    const { order, capacity, ordersLeft, seat, rng } = state;
    // order: { index, size, ceiling, cost }
    // capacity: your remaining units (start: 24)
    // ordersLeft: orders left this leg, including this one
    // seat: 0 wins tied bids, 1 is the other seat
    // rng: deterministic () => [0, 1), private to this bot and order
    if (capacity < order.size) return null;       // pass
    if (order.ceiling <= order.cost) return null; // trap order
    return order.cost + 2; // valid: above cost, at or under the ceiling
  },
};
```

Bots never see the opponent's bid, capacity or score — bids are sealed, and
each bot sees its own remaining capacity, exactly as the discipline states.
`state.history` holds the revealed results of earlier orders in the leg.

### Add a bot

1. Add the object to `BOTS` in `game/engine.js` (or import it there).
2. Reload — it appears in every picker, the leaderboard and comparisons.
3. Keep it deterministic: use `state.rng`, never `Math.random()` or the
   clock, or replays will diverge. Each bot gets a private RNG stream keyed
   by seed + bot + leg + order, so editing one strategy never perturbs
   another bot's randomness.

## How determinism works

- Order sequences come from a seeded PRNG (xmur3 seed hash + mulberry32):
  `ordersForSeed(seed)` is a pure function.
- The engine (`game/engine.js`) is pure and dependency-free — no `Date`, no
  `Math.random`, no network — and runs identically in the browser and Node.
- The duel log is canonical JSON (sorted keys); its hash is FNV-1a 64-bit
  over that canonical form. The short hash (first 8 hex digits) is shown in
  the Arena and Replay; the full hash travels in the exported JSON and is
  verified on import.

## Repository layout

```
game/index.html   the app page (open this)
game/style.css    arena styling, no external assets
game/engine.js    deterministic duel engine + built-in bots (pure, testable)
game/app.js       the five screens, wired to the engine
screenshots/      4 captures: live duel, replay, leaderboard, comparison
tests/            engine tests (node --test tests/engine.test.mjs)
main.ts           Node 22 entrypoint: writes game/, screenshots/, dossier.json to /output
vendor/           the make.fun dossier library, vendored byte for byte
LICENSE           MIT
```

## Run the entry / tests

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes game/, screenshots/, dossier.json
node --test tests/engine.test.mjs                     # 11 engine tests, incl. determinism
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
