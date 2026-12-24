# BotArena — Sealed Bids, Seed-Replayable Duels, Hash-Checked Log

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MasIndra1986/botarena-replayable-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MasIndra1986/botarena-replayable-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is an offline static browser game about autonomous delivery bots.
Two bots receive the same 30 delivery orders, bid in secret, then play the
same orders again with seats swapped. The lowest valid bid wins each order.

Open `game/index.html` in a desktop browser. No build step, server, account,
network request, wallet, payment, tracking, or external asset is required.

## What is inside

- **Arena** — pick two bots and a seed, then play, pause, step, scrub, or jump
  to the result. Both sealed bids are revealed together with the order size,
  ceiling, cost, capacity, score, Seat 0 tie priority, and a plain verdict.
- **Replay** — rebuild a finished duel from its seed. The seed, short and full
  log hash, final result, current-order explanation, 60-order timeline, and
  score race stay visible while stepping order by order.
- **Leaderboard** — round-robin league for six reference bots. Every pair
  plays both seat orders inside each duel across the chosen seeds. Wins are
  worth 3 league points and draws 1.
- **Version comparison** — Version X and Version Y face the same three
  opponents on the same seeds with seats swapped. The default test shows
  MyBot v1 at 2160 points and 15 wins against MyBot v2 at 2460 points and
  20 wins: +300 points and +5 wins, positive against every opponent. The
  five biggest changed orders are listed without truncation.
- **Developer** — the bot interface, a deterministic custom-bot builder, and
  JSON export/import. Imported logs are refused when their hash does not match.

## Rules

- 30 orders per leg, two legs, seats swapped in leg 2.
- Each bot starts each leg with 24 capacity.
- Order size is 1–5 units, ceiling is 8–28 points, cost is 3 points per unit.
- A valid bid is an integer above cost, at or under the ceiling, with enough
  capacity for the order.
- The lowest valid bid wins and earns `bid - cost`.
- Equal valid bids go to fixed Seat 0, shown in the arena.
- If neither bid is valid, nobody wins and no capacity is spent.
- Higher total score after both legs wins the duel; equal totals draw.

## Reference bots

- **Sprint** — low bids, high volume.
- **Marge** — margin-focused bids under the ceiling.
- **Taktik** — capacity-aware pricing.
- **Zufall-fix** — seeded pseudo-random bids; deterministic for a given seed.
- **Sniper** — only bids on rich orders.
- **Bankir** — profit priced per capacity unit.

The screenshot duel is real engine output: seed `arena-9109`, leg 1 order 12,
3 units, ceiling 18, cost 9, Taktik bids 14, Sprint bids 11 and wins by
undercutting, earning 2. The full duel ends Taktik 75–46 Sprint, log hash
`fd907dc321c136df`. Replay step 45 shows the same order shape in leg 2 after
the seat swap.

## Developer interface

```js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  bid(state) {
    const { order, capacity, ordersLeft, seat, history, rng } = state;
    // order: { index, size, ceiling, cost }
    // capacity starts at 24 in each leg; seat 0 wins ties.
    if (capacity < order.size) return { pass: true };
    if (order.ceiling <= order.cost) return { pass: true };
    return { bid: order.cost + 6 };
  }
};
```

A bot sees only its own visible state. It never sees the opponent's sealed
bid, capacity, or score. The engine accepts `{ bid }`, `{ pass: true }`, an
integer bid, or `null` for pass through the developer adapter.

## Determinism and log hash

Order generation and each bot's private random stream are derived from the
seed. The same seed and bots rebuild the same 60-order log byte-for-byte.
The exported JSON contains the seed, bots, rules, both legs, totals, winner,
and a 64-bit FNV-1a hash over canonical JSON with sorted keys. Editing the
log changes the hash and import refuses it.

## Source layout

- `game/sealedBidEngine.js` — orders, bid validation, lowest-bid resolution,
  leg/duel play, canonical JSON, and log hashing.
- `game/referenceBots.js` — six deterministic `bid(state)` strategies.
- `game/deterministicReplay.js` — replay from seed, step state, score timeline.
- `game/leagueRoundRobin.js` — every pair, both seat orders, league points.
- `game/versionComparison.js` — identical opponents/seeds and changed orders.
- `game/botInterfaceAndLogIO.js` — `{ bid } | { pass }`, custom bot, JSON
  export/import, and hash validation.
- `game/app.js` — arena, replay, leaderboard, comparison, and developer UI.
- `tests/engine.test.mjs` — deterministic rules, screenshot moment, league,
  comparison, custom bot, and edited-log refusal tests.
- `main.ts` — copies `game/` and `screenshots/` to the output directory and
  writes `dossier.json` with the vendored make.fun library.

Run tests with:

```sh
node --test tests/engine.test.mjs
```

## License

MIT. See `LICENSE`.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
