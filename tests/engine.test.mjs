import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const gameDir = path.join(here, "..", "game");
for (const file of [
  "sealedBidEngine.js",
  "referenceBots.js",
  "deterministicReplay.js",
  "leagueRoundRobin.js",
  "versionComparison.js",
  "botInterfaceAndLogIO.js",
]) {
  vm.runInThisContext(fs.readFileSync(path.join(gameDir, file), "utf8"), { filename: file });
}

const engine = globalThis.BotArenaEngine;
const bots = globalThis.BotArenaBots;
const replay = globalThis.BotArenaReplay;
const league = globalThis.BotArenaLeague;
const compare = globalThis.BotArenaCompare;
const io = globalThis.BotArenaIO;
const taktik = bots.botById("taktik");
const sprint = bots.botById("sprint");

test("order sequence is 30 orders with legal size, ceiling, and cost", () => {
  const orders = engine.ordersForSeed("arena-9109");
  assert.equal(orders.length, 30);
  for (const order of orders) {
    assert.ok(order.size >= 1 && order.size <= 5);
    assert.ok(order.ceiling >= 8 && order.ceiling <= 28);
    assert.equal(order.cost, order.size * 3);
  }
});

test("same seed and bots produce a byte-identical log and hash", () => {
  const a = engine.playDuel("arena-9109", taktik, sprint);
  const b = replay.replayDuelFromSeed("arena-9109", taktik, sprint);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.hash, "fd907dc321c136df");
  assert.deepEqual(a.totals, [75, 46]);
});

test("cover moment is real engine output: Sprint 11 undercuts Taktik 14", () => {
  const log = engine.playDuel("arena-9109", taktik, sprint);
  const row = replay.flattenDuelRows(log)[11];
  assert.deepEqual(
    { leg: row.leg, index: row.index, size: row.size, ceiling: row.ceiling, cost: row.cost, bids: row.bids, winner: row.winner, profit: row.profit },
    { leg: 1, index: 12, size: 3, ceiling: 18, cost: 9, bids: [14, 11], winner: "sprint", profit: 2 },
  );
  const state = replay.replayStateAtStep(log, 12);
  assert.deepEqual(state.totals, [8, 15]);
  assert.deepEqual(state.capacity, [14, 7]);
});

test("both legs use the same order sequence with seats swapped", () => {
  const log = engine.playDuel("seat-swap-check", taktik, sprint);
  assert.deepEqual(log.legs[0].seats, ["taktik", "sprint"]);
  assert.deepEqual(log.legs[1].seats, ["sprint", "taktik"]);
  const shape = (leg) => leg.rows.map((r) => [r.size, r.ceiling, r.cost]);
  assert.deepEqual(shape(log.legs[0]), shape(log.legs[1]));
  assert.equal(log.totals[0], log.legs[0].score[0] + log.legs[1].score[1]);
  assert.equal(log.totals[1], log.legs[0].score[1] + log.legs[1].score[0]);
});

test("validity, lowest-bid winner, capacity, and profit rules hold for every pair", () => {
  for (const a of bots.BOTS) {
    for (const b of bots.BOTS) {
      if (a.id === b.id) continue;
      const log = engine.playDuel("rules-" + a.id + "-" + b.id, a, b);
      for (const leg of log.legs) {
        const capacity = [24, 24];
        const score = [0, 0];
        for (const row of leg.rows) {
          row.bids.forEach((bid, seat) => {
            assert.equal(row.valid[seat], engine.validateBidAboveCost(bid, row, capacity[seat]));
          });
          assert.equal(row.winnerSeat, engine.resolveLowestValidBid(row.bids, row.valid));
          if (row.winnerSeat !== null) {
            assert.equal(row.profit, row.bids[row.winnerSeat] - row.cost);
            capacity[row.winnerSeat] -= row.size;
            score[row.winnerSeat] += row.profit;
          } else {
            assert.equal(row.profit, 0);
          }
          assert.deepEqual(row.capacityAfter, capacity);
          assert.deepEqual(row.scoreAfter, score);
          assert.ok(capacity[0] >= 0 && capacity[1] >= 0);
        }
      }
    }
  }
});

test("equal valid bids go to fixed Seat 0 and invalid bids cannot win", () => {
  assert.equal(engine.resolveLowestValidBid([12, 12], [true, true]), 0);
  assert.equal(engine.resolveLowestValidBid([9, 12], [false, true]), 1);
  assert.equal(engine.resolveLowestValidBid([null, null], [false, false]), null);
  const order = { size: 3, ceiling: 18, cost: 9 };
  assert.equal(engine.validateBidAboveCost(9, order, 24), false);
  assert.equal(engine.validateBidAboveCost(10, order, 24), true);
  assert.equal(engine.validateBidAboveCost(19, order, 24), false);
  assert.equal(engine.validateBidAboveCost(12, order, 2), false);
  assert.equal(engine.validateBidAboveCost(12.5, order, 24), false);
});

test("at least four deterministic reference bots are built in", () => {
  assert.ok(bots.BOTS.length >= 4);
  assert.deepEqual(bots.BOTS.map((b) => b.name),
    ["Sprint", "Marge", "Taktik", "Zufall-fix", "Sniper", "Bankir"]);
  const first = engine.playDuel("bot-determinism", bots.botById("zufall"), bots.botById("bankir"));
  const second = engine.playDuel("bot-determinism", bots.botById("zufall"), bots.botById("bankir"));
  assert.equal(first.hash, second.hash);
});

test("league round-robin covers every pair and points arithmetic", () => {
  const result = league.runLeagueRoundRobin(bots.BOTS, league.leagueSeeds("arena", 12));
  assert.equal(result.duels.length, 180);
  assert.equal(result.rows.length, 6);
  for (const row of result.rows) {
    assert.equal(row.played, 60);
    assert.equal(row.wins + row.draws + row.losses, 60);
    assert.equal(row.points, row.wins * 3 + row.draws);
    assert.ok(row.avgScore > 0);
  }
  assert.deepEqual(result.rows.map((r) => [r.name, r.wins, r.draws, r.losses, r.points]), [
    ["Bankir", 52, 0, 8, 156],
    ["Marge", 49, 0, 11, 147],
    ["Taktik", 39, 0, 21, 117],
    ["Zufall-fix", 26, 1, 33, 79],
    ["Sniper", 10, 2, 48, 32],
    ["Sprint", 2, 1, 57, 7],
  ]);
});

test("version comparison is one-directional on the screenshot test set", () => {
  const x = io.adaptDeveloperBot(io.makeCustomBot({ margin: 6, reserve: 6, endgame: 0 }));
  x.name = "MyBot v1";
  const y = io.adaptDeveloperBot(io.makeCustomBot({ margin: 6, reserve: 2, endgame: 0 }));
  y.name = "MyBot v2";
  const opponents = ["sprint", "marge", "zufall"].map((id) => bots.botById(id));
  const seeds = Array.from({ length: 8 }, (_, i) => "compare-" + (i + 1));
  const result = compare.compareBotVersions(x, y, opponents, seeds);
  assert.equal(result.x.total, 2160);
  assert.equal(result.y.total, 2460);
  assert.equal(result.diff, 300);
  assert.equal(result.x.wins, 15);
  assert.equal(result.y.wins, 20);
  assert.equal(result.winsDiff, 5);
  assert.ok(result.perOpponent.every((p) => p.diff > 0));
  assert.ok(result.changed.length > 0);
  assert.ok(result.changed.slice(0, 5).every((c) => Number.isFinite(c.swing)));
});

test("identical versions differ by exactly zero", () => {
  const bot = io.adaptDeveloperBot(io.makeCustomBot({ margin: 6, reserve: 2, endgame: 0 }));
  const opponents = ["sprint", "marge", "zufall"].map((id) => bots.botById(id));
  const seeds = Array.from({ length: 3 }, (_, i) => "same-" + (i + 1));
  const result = compare.compareBotVersions(bot, bot, opponents, seeds);
  assert.equal(result.diff, 0);
  assert.equal(result.winsDiff, 0);
  assert.equal(result.changed.length, 0);
});

test("developer interface accepts { bid } and { pass } deterministically", () => {
  const custom = io.adaptDeveloperBot(io.makeCustomBot({ margin: 6, reserve: 2, endgame: 0 }));
  const a = engine.playDuel("custom-check", custom, sprint);
  const b = engine.playDuel("custom-check", custom, sprint);
  assert.equal(a.hash, b.hash);
  assert.equal(io.normalizeBotDecision({ bid: 14 }), 14);
  assert.equal(io.normalizeBotDecision({ pass: true }), null);
  assert.equal(io.normalizeBotDecision({ bid: 14.5 }), null);
});

test("exported log imports cleanly and an edited log fails its hash", () => {
  const log = engine.playDuel("arena-9109", taktik, sprint);
  const exported = io.exportDuelLogJson(log);
  const imported = io.importDuelLogJson(exported);
  assert.equal(imported.ok, true);
  assert.deepEqual(imported.log, log);
  const edited = JSON.parse(exported);
  edited.totals[0] += 1;
  const refused = io.importDuelLogJson(JSON.stringify(edited));
  assert.equal(refused.ok, false);
  assert.match(refused.errors.join(" "), /hash mismatch/);
});
