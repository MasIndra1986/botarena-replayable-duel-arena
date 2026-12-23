// BotArena engine tests. Run: node --test tests/engine.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const {
  BOTS, botById, customBot, ordersForSeed, playDuel, playLeg,
  leaderboard, compareVersions, validateDuelLog, canonicalJson, duelHash,
  ORDERS_PER_LEG, START_CAPACITY, COST_PER_UNIT,
} = createRequire(import.meta.url)("../game/engine.js");

test("order sequence: exactly 30 orders, sizes 1-5, ceilings 8-28", () => {
  for (const seed of ["final-42", "a", "arena-7", "long seed with spaces"]) {
    const orders = ordersForSeed(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5, `size ${o.size}`);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28, `ceiling ${o.ceiling}`);
      assert.equal(o.cost, COST_PER_UNIT * o.size);
    }
  }
});

test("determinism: same seed and bots produce byte-identical logs", () => {
  for (const [a, b] of [["taktik", "sprint"], ["zufall", "marge"], ["bankir", "sniper"]]) {
    const one = playDuel("final-42", botById(a), botById(b));
    const two = playDuel("final-42", botById(a), botById(b));
    assert.equal(canonicalJson(one), canonicalJson(two));
    assert.equal(one.hash, two.hash);
    assert.equal(one.hash, duelHash(one));
  }
});

test("different seeds produce different order sequences", () => {
  assert.notEqual(canonicalJson(ordersForSeed("seed-1")), canonicalJson(ordersForSeed("seed-2")));
});

test("duel shape: two legs, seats swapped, totals are the sum of both legs", () => {
  const log = playDuel("final-42", botById("taktik"), botById("sprint"));
  assert.equal(log.legs.length, 2);
  assert.deepEqual(log.legs[0].seats, ["taktik", "sprint"]);
  assert.deepEqual(log.legs[1].seats, ["sprint", "taktik"]);
  for (const leg of log.legs) assert.equal(leg.rows.length, ORDERS_PER_LEG);
  assert.equal(log.totals[0], log.legs[0].score[0] + log.legs[1].score[1]);
  assert.equal(log.totals[1], log.legs[0].score[1] + log.legs[1].score[0]);
  // Both legs play the identical order sequence.
  const seq = (leg) => leg.rows.map((r) => [r.size, r.ceiling]);
  assert.deepEqual(seq(log.legs[0]), seq(log.legs[1]));
});

test("rules hold on every order of every built-in pairing", () => {
  for (const a of BOTS) {
    for (const b of BOTS) {
      if (a.id === b.id) continue;
      const log = playDuel("rules-check", a, b);
      for (const leg of log.legs) {
        const capacity = [START_CAPACITY, START_CAPACITY];
        for (const row of leg.rows) {
          for (let seat = 0; seat < 2; seat++) {
            const bid = row.bids[seat];
            const shouldBeValid =
              bid !== null && Number.isInteger(bid) && bid > row.cost &&
              bid <= row.ceiling && capacity[seat] >= row.size;
            assert.equal(row.valid[seat], shouldBeValid, `${a.id} vs ${b.id} leg ${leg.leg} order ${row.index}`);
          }
          if (row.winnerSeat !== null) {
            const w = row.winnerSeat;
            assert.ok(row.valid[w]);
            assert.equal(row.profit, row.bids[w] - row.cost);
            assert.ok(row.profit > 0);
            if (row.valid[1 - w]) assert.ok(row.bids[w] <= row.bids[1 - w], "winner is lowest valid bid");
            if (row.valid[1 - w] && row.bids[w] === row.bids[1 - w]) assert.equal(w, 0, "ties go to seat priority");
            capacity[w] -= row.size;
          } else {
            assert.equal(row.profit, 0);
            assert.ok(!row.valid[0] && !row.valid[1]);
          }
          assert.deepEqual(row.capacityAfter, capacity);
          assert.ok(capacity[0] >= 0 && capacity[1] >= 0, "capacity never negative");
          assert.ok(row.why.length > 10, "every order explains itself");
        }
      }
    }
  }
});

test("tie goes to fixed seat priority; invalid bids cannot win", () => {
  const always = (id, bid) => ({ id, name: id, tagline: "", color: "#fff", bid: () => bid });
  const leg = playLeg("tie", 0, [always("seat0", 10), always("seat1", 10)]);
  for (const row of leg.rows) {
    if (row.valid[0] && row.valid[1]) assert.equal(row.winner, "seat0");
  }
  // A bid at cost is invalid even when it is the lowest number on the table.
  const atCost = { id: "atcost", name: "AtCost", tagline: "", color: "#fff", bid: (s) => s.order.cost };
  const leg2 = playLeg("tie", 0, [atCost, botById("marge")]);
  for (const row of leg2.rows) assert.notEqual(row.winner, "atcost");
});

test("at least four deterministic reference bots ship with the app", () => {
  assert.ok(BOTS.length >= 4);
  for (const name of ["Sprint", "Marge", "Taktik", "Zufall-fix"]) {
    assert.ok(BOTS.some((b) => b.name === name), name);
  }
});

test("leaderboard: round-robin points, wins and averages add up", () => {
  const seeds = ["arena-1", "arena-2", "arena-3"];
  const { rows, duels } = leaderboard(BOTS, seeds);
  const pairs = (BOTS.length * (BOTS.length - 1)) / 2;
  assert.equal(duels.length, pairs * seeds.length);
  for (const r of rows) {
    assert.equal(r.played, (BOTS.length - 1) * seeds.length);
    assert.equal(r.wins + r.draws + r.losses, r.played);
    assert.equal(r.points, r.wins * 3 + r.draws);
    assert.equal(r.avgScore, Math.round((r.scoreFor / r.played) * 10) / 10);
  }
  const sorted = [...rows].sort((x, y) => y.points - x.points);
  assert.equal(rows[0].points, sorted[0].points);
  // Deterministic: a second run is identical.
  assert.equal(canonicalJson(leaderboard(BOTS, seeds).rows), canonicalJson(rows));
});

test("version comparison: same opponents, same seeds, changed orders listed", () => {
  const opponents = [botById("sprint"), botById("marge"), botById("zufall")];
  const seeds = ["compare-1", "compare-2"];
  const r = compareVersions(botById("taktik"), botById("bankir"), opponents, seeds);
  assert.equal(r.perOpponent.length, 3);
  assert.equal(r.diff, r.y.total - r.x.total);
  assert.equal(r.x.total, r.perOpponent.reduce((s, p) => s + p.scoreX, 0));
  assert.equal(r.y.total, r.perOpponent.reduce((s, p) => s + p.scoreY, 0));
  assert.ok(r.changed.length > 0, "different strategies change some orders");
  for (const c of r.changed) {
    assert.ok(c.order >= 1 && c.order <= 30);
    assert.ok(c.leg === 1 || c.leg === 2);
  }
  // Identical versions change nothing.
  const same = compareVersions(botById("taktik"), botById("taktik"), opponents, seeds);
  assert.equal(same.diff, 0);
  assert.equal(same.changed.length, 0);
});

test("custom bot is deterministic and parameterised by its id", () => {
  const c1 = customBot({ margin: 3, reserve: 6, endgame: 5 });
  const c2 = customBot({ margin: 3, reserve: 6, endgame: 5 });
  assert.equal(c1.id, c2.id);
  const one = playDuel("final-42", c1, botById("taktik"));
  const two = playDuel("final-42", c2, botById("taktik"));
  assert.equal(canonicalJson(one), canonicalJson(two));
});

test("exported log validates; an edited log fails the hash check", () => {
  const log = playDuel("final-42", botById("taktik"), botById("sprint"));
  assert.deepEqual(validateDuelLog(log), { ok: true, errors: [] });
  const edited = JSON.parse(JSON.stringify(log));
  edited.totals[0] += 100;
  const verdict = validateDuelLog(edited);
  assert.equal(verdict.ok, false);
  assert.match(verdict.errors.join(" "), /hash/);
  assert.equal(validateDuelLog({ hello: 1 }).ok, false);
  assert.equal(validateDuelLog(null).ok, false);
});
