(() => {
// BotArena engine — pure, deterministic, dependency-free.
// Loaded as a classic script (window.BotArenaEngine) so game/index.html
// opens straight from file:// in Chrome — ES modules are CORS-blocked
// there — and as a CommonJS module from Node for the tests.
// The same (seed, botA, botB) always produces byte-identical duel logs,
// in the browser and in Node. No Date, no Math.random, no network.
//
// Discipline: sealed-bid delivery orders.
//   * A duel is exactly 30 orders, played twice (leg 1 + leg 2, seats swapped).
//   * Each order needs 1..5 capacity units and has a price ceiling of 8..28.
//   * Each bot starts every leg with 24 capacity units.
//   * A bid is a hidden integer, or a pass (null). A bid is valid only when it
//     is above the bot's cost (3 points per capacity unit), not above the
//     ceiling, and the bot still has enough capacity for the order.
//   * The lowest valid bid wins; equal bids go to the fixed seat priority
//     (seat 0). The winner spends the capacity and earns bid - cost.
//   * Higher total score over both legs wins the duel; equal totals draw.

const ORDERS_PER_LEG = 30;
const START_CAPACITY = 24;
const COST_PER_UNIT = 3;
const MIN_CEILING = 8;
const MAX_CEILING = 28;

// ---------------------------------------------------------------------------
// Deterministic randomness: xmur3 seed hashing + mulberry32 stream.
// ---------------------------------------------------------------------------

function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function rngFromSeed(seed) {
  let a = hashSeed(String(seed))();
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A private stream per (seed, bot, leg, order), so a bot's randomness never
// depends on how many numbers any other bot drew. Replays stay identical
// even if a strategy is edited to draw more or fewer numbers.
function botRng(seed, botId, leg, orderIndex) {
  return rngFromSeed(`${seed}|bot:${botId}|leg:${leg}|order:${orderIndex}`);
}

// ---------------------------------------------------------------------------
// Order sequence for a seed.
// ---------------------------------------------------------------------------

function ordersForSeed(seed) {
  const rng = rngFromSeed(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    // Sizes skew small: 1 and 2 are common, 5 is a prize worth reserving for.
    const roll = rng();
    const size = roll < 0.3 ? 1 : roll < 0.58 ? 2 : roll < 0.78 ? 3 : roll < 0.92 ? 4 : 5;
    const cost = COST_PER_UNIT * size;
    let ceiling;
    if (rng() < 0.1 && cost >= MIN_CEILING + 1) {
      // A trap order: ceiling at or below cost (only possible when cost is
      // 9+, since ceilings start at 8), so every bid is invalid and the
      // correct play is to pass. Replay explains why nobody could win it.
      ceiling = Math.max(MIN_CEILING, cost - Math.floor(rng() * 3));
    } else {
      const headroom = 2 + Math.floor(rng() * 12); // 2..13 points of margin on the table
      ceiling = Math.min(MAX_CEILING, Math.max(MIN_CEILING, cost + headroom));
    }
    orders.push({ index: i, size, ceiling, cost });
  }
  return orders;
}

// ---------------------------------------------------------------------------
// Bot interface
//
// A bot is a plain object: { id, name, tagline, color, bid(state) }.
// bid(state) returns an integer bid, or null to pass. The state a bot sees:
//
//   {
//     order: { index, size, ceiling, cost }, // the order on the table
//     leg,            // 0 or 1 (seats swap on leg 1)
//     seat,           // 0 = seat priority on tied bids, 1 = the other seat
//     capacity,       // own remaining capacity units
//     score,          // own running score this leg
//     ordersLeft,     // orders remaining in this leg, including this one
//     history,        // revealed results of earlier orders this leg
//     rng,            // deterministic () => [0,1), private to this bot+order
//   }
//
// Bots never see the opponent's bid, capacity or score: bids are sealed and
// each bot sees its own remaining capacity, exactly as the discipline states.
// ---------------------------------------------------------------------------

function clampBid(state, bid) {
  if (bid === null || bid === undefined) return null;
  const { size, ceiling, cost } = state.order;
  if (state.capacity < size) return null;
  const b = Math.floor(bid);
  if (b <= cost || b > ceiling) return null;
  return b;
}

const BOTS = [
  {
    id: "sprint",
    name: "Sprint",
    tagline: "Bids low to win volume: cost + 1 on small orders, a little more on big ones.",
    color: "#22d3ee",
    bid(state) {
      const { cost, size } = state.order;
      // Pure cost+1 wins everything early, then sits capacity-dry while the
      // rich late orders go elsewhere. Charging a touch more on big orders
      // keeps the volume and banks enough profit to matter.
      return clampBid(state, cost + (size <= 2 ? 1 : size === 3 ? 2 : 3));
    },
  },
  {
    id: "marge",
    name: "Marge",
    tagline: "Holds out for margin: bids just under the ceiling, passes thin orders.",
    color: "#f59e0b",
    bid(state) {
      const { ceiling, cost, size } = state.order;
      if (ceiling - cost < 4) return null; // not enough margin on the table
      // Keep at least 3 points of profit, but shave the ceiling to stay
      // winnable against a mid-priced rival. Big orders get a deeper shave.
      return clampBid(state, Math.max(cost + 3, ceiling - 1 - (size >= 4 ? 2 : 0)));
    },
  },
  {
    id: "taktik",
    name: "Taktik",
    tagline: "Adapts price to remaining capacity and orders left; spends down late.",
    color: "#a78bfa",
    bid(state) {
      const { ceiling, cost, size } = state.order;
      const { capacity, ordersLeft } = state;
      if (capacity < size) return null;
      const pressure = capacity / Math.max(1, ordersLeft); // units it can spend per order
      // Rich in capacity relative to time left -> bid low and convert it.
      // Poor -> charge for scarcity, and refuse small thin orders outright.
      let margin;
      if (ordersLeft <= 4) margin = 1; // endgame: unspent capacity is worthless
      else if (pressure >= 1.6) margin = 1;
      else if (pressure >= 1.1) margin = 2;
      else if (pressure >= 0.75) margin = 4;
      else margin = 6;
      if (margin >= 6 && ceiling - cost < 7 && ordersLeft > 6) return null;
      // Seat priority is worth a point: the priority seat can bid one higher
      // and still win ties, so it keeps that point instead of donating it.
      if (state.seat === 0) margin += 1;
      return clampBid(state, Math.min(ceiling, cost + margin));
    },
  },
  {
    id: "zufall",
    name: "Zufall-fix",
    tagline: "Seeded pseudo-random bids across the whole profitable range.",
    color: "#34d399",
    bid(state) {
      const { ceiling, cost } = state.order;
      if (ceiling <= cost) return null;
      if (state.rng() < 0.12) return null; // sometimes sits one out
      const span = ceiling - cost;
      return clampBid(state, cost + 1 + Math.floor(state.rng() * span));
    },
  },
  {
    id: "sniper",
    name: "Sniper",
    tagline: "Passes almost everything, strikes only rich orders at cost + 2.",
    color: "#f472b6",
    bid(state) {
      const { ceiling, cost, size } = state.order;
      const profitPerUnit = (ceiling - cost) / size;
      const late = state.ordersLeft <= 6;
      if (!late && profitPerUnit < 2.2) return null;
      if (late && ceiling - cost < 3) return null;
      return clampBid(state, cost + 2);
    },
  },
  {
    id: "bankir",
    name: "Bankir",
    tagline: "Prices every unit: needs a target profit per capacity unit.",
    color: "#facc15",
    bid(state) {
      const { ceiling, cost, size } = state.order;
      // Target profit per unit eases as the leg runs out, so capacity is
      // never left stranded at the final whistle.
      const target = state.ordersLeft > 15 ? 2.4 : state.ordersLeft > 8 ? 1.8 : 1.1;
      const bid = Math.ceil(cost + target * size);
      if (bid > ceiling) return null;
      return clampBid(state, bid);
    },
  },
];

function botById(id) {
  const bot = BOTS.find((b) => b.id === id);
  if (!bot) throw new Error(`unknown bot: ${id}`);
  return bot;
}

// A parameterised bot built from the Developer page sliders. Same interface,
// same determinism: parameters are part of the bot id, so logs name them.
function customBot({ margin = 3, reserve = 6, endgame = 5 } = {}) {
  const m = Math.max(1, Math.min(12, Math.round(margin)));
  const r = Math.max(0, Math.min(20, Math.round(reserve)));
  const e = Math.max(0, Math.min(15, Math.round(endgame)));
  return {
    id: `custom-m${m}-r${r}-e${e}`,
    name: `Custom m${m}/r${r}/e${e}`,
    tagline: `Margin ${m}, reserves ${r} capacity until ${e} orders remain.`,
    color: "#e2e8f0",
    bid(state) {
      const { ceiling, cost, size } = state.order;
      const holding = state.ordersLeft > e && state.capacity - size < r;
      if (holding && ceiling - cost < m + 4) return null;
      const price = state.ordersLeft <= e ? cost + 1 : cost + m;
      return clampBid(state, Math.min(ceiling, price));
    },
  };
}

// ---------------------------------------------------------------------------
// One leg: 30 orders, seatOf maps bot -> seat (0 has tie priority).
// ---------------------------------------------------------------------------

function bidVerdict(botName, bid, order, capacity) {
  if (bid === null || bid === undefined) return { valid: false, reason: `${botName} passed` };
  if (!Number.isInteger(bid)) return { valid: false, reason: `${botName} bid ${bid}, not an integer` };
  if (capacity < order.size)
    return { valid: false, reason: `${botName} bid ${bid} with only ${capacity} capacity for a ${order.size}-unit order` };
  if (bid <= order.cost)
    return { valid: false, reason: `${botName} bid ${bid}, not above its cost of ${order.cost}` };
  if (bid > order.ceiling)
    return { valid: false, reason: `${botName} bid ${bid}, above the ceiling of ${order.ceiling}` };
  return { valid: true, reason: `${botName} bid ${bid}` };
}

function playLeg(seed, leg, seatBots) {
  // seatBots[0] holds seat priority, seatBots[1] is the other seat.
  const orders = ordersForSeed(seed);
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  const history = [];
  const rows = [];

  for (const order of orders) {
    const bids = seatBots.map((bot, seat) =>
      bot.bid({
        order,
        leg,
        seat,
        capacity: capacity[seat],
        score: score[seat],
        ordersLeft: ORDERS_PER_LEG - order.index,
        history: history.slice(),
        rng: botRng(seed, bot.id, leg, order.index),
      }),
    );
    const verdicts = seatBots.map((bot, seat) => bidVerdict(bot.name, bids[seat], order, capacity[seat]));
    const valid = verdicts.map((v) => v.valid);

    let winnerSeat = null;
    let why;
    if (valid[0] && valid[1]) {
      if (bids[0] < bids[1]) {
        winnerSeat = 0;
        why = `${seatBots[0].name} wins: ${bids[0]} undercuts ${bids[1]} (lowest valid bid).`;
      } else if (bids[1] < bids[0]) {
        winnerSeat = 1;
        why = `${seatBots[1].name} wins: ${bids[1]} undercuts ${bids[0]} (lowest valid bid).`;
      } else {
        winnerSeat = 0;
        why = `Equal bids at ${bids[0]}: fixed seat priority gives the order to ${seatBots[0].name}.`;
      }
    } else if (valid[0] || valid[1]) {
      winnerSeat = valid[0] ? 0 : 1;
      const loser = 1 - winnerSeat;
      why = `${seatBots[winnerSeat].name} wins with the only valid bid (${bids[winnerSeat]}); ${verdicts[loser].reason}.`;
    } else {
      why = `Nobody wins: ${verdicts[0].reason}; ${verdicts[1].reason}.`;
    }

    let profit = 0;
    if (winnerSeat !== null) {
      profit = bids[winnerSeat] - order.cost;
      capacity[winnerSeat] -= order.size;
      score[winnerSeat] += profit;
    }

    const row = {
      leg,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      seats: seatBots.map((b) => b.id),
      bids: [bids[0] ?? null, bids[1] ?? null],
      valid,
      winnerSeat,
      winner: winnerSeat === null ? null : seatBots[winnerSeat].id,
      profit,
      capacityAfter: capacity.slice(),
      scoreAfter: score.slice(),
      why,
    };
    rows.push(row);
    history.push(row);
  }
  return { leg, seats: seatBots.map((b) => b.id), rows, score: score.slice(), capacityLeft: capacity.slice() };
}

// ---------------------------------------------------------------------------
// A duel: the same 30 orders twice, seats swapped on the second leg.
// ---------------------------------------------------------------------------

function playDuel(seed, botA, botB) {
  const leg1 = playLeg(seed, 0, [botA, botB]);
  const leg2 = playLeg(seed, 1, [botB, botA]);
  // Totals are reported from botA / botB's point of view, across both legs.
  const totalA = leg1.score[0] + leg2.score[1];
  const totalB = leg1.score[1] + leg2.score[0];
  const log = {
    format: "botarena/duel/v1",
    discipline: "sealed-bid-delivery",
    seed: String(seed),
    bots: [
      { id: botA.id, name: botA.name },
      { id: botB.id, name: botB.name },
    ],
    rules: {
      ordersPerLeg: ORDERS_PER_LEG,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      legs: 2,
      seatsSwapped: true,
      tieBreak: "fixed seat priority (seat 0)",
    },
    legs: [leg1, leg2],
    totals: [totalA, totalB],
    winner: totalA > totalB ? botA.id : totalB > totalA ? botB.id : null,
    result:
      totalA > totalB
        ? `${botA.name} wins ${totalA}–${totalB}`
        : totalB > totalA
          ? `${botB.name} wins ${totalB}–${totalA}`
          : `Draw ${totalA}–${totalB}`,
  };
  log.hash = duelHash(log);
  return log;
}

// Canonical JSON: sorted keys, no spaces — one spelling per value, so the
// hash below is stable across engines and key-insertion orders.
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

// FNV-1a 64-bit over the canonical log (hash field excluded). Short, stable,
// and identical in every JS engine because it uses only BigInt arithmetic.
function duelHash(log) {
  const { hash, ...rest } = log;
  const text = canonicalJson(rest);
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = (1n << 64n) - 1n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, "0");
}

function shortHash(log) {
  return (log.hash ?? duelHash(log)).slice(0, 8);
}

// Validate an imported duel log before replaying it. Returns {ok, errors}.
function validateDuelLog(log) {
  const errors = [];
  if (!log || typeof log !== "object") return { ok: false, errors: ["not a JSON object"] };
  if (log.format !== "botarena/duel/v1") errors.push(`format must be botarena/duel/v1, got ${log.format}`);
  if (typeof log.seed !== "string" || log.seed.length === 0) errors.push("seed is missing");
  if (!Array.isArray(log.bots) || log.bots.length !== 2) errors.push("bots must list exactly two bots");
  if (!Array.isArray(log.legs) || log.legs.length !== 2) errors.push("legs must hold exactly two legs");
  else {
    log.legs.forEach((leg, li) => {
      if (!Array.isArray(leg.rows) || leg.rows.length !== ORDERS_PER_LEG)
        errors.push(`leg ${li + 1} must hold exactly ${ORDERS_PER_LEG} orders`);
    });
  }
  if (errors.length === 0 && log.hash && log.hash !== duelHash(log))
    errors.push("hash does not match the log contents (the log was edited)");
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Leaderboard: round-robin, every pair over the same seed set. Each duel
// already plays both seat orders (its two legs), so a pair meets fairly.
// ---------------------------------------------------------------------------

function leaderboard(bots, seeds) {
  const table = new Map(
    bots.map((b) => [
      b.id,
      { id: b.id, name: b.name, color: b.color, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0 },
    ]),
  );
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const log = playDuel(seed, bots[i], bots[j]);
        duels.push({ seed: String(seed), a: bots[i].id, b: bots[j].id, totals: log.totals, winner: log.winner, hash: log.hash });
        const A = table.get(bots[i].id);
        const B = table.get(bots[j].id);
        A.played++; B.played++;
        A.scoreFor += log.totals[0]; A.scoreAgainst += log.totals[1];
        B.scoreFor += log.totals[1]; B.scoreAgainst += log.totals[0];
        if (log.winner === bots[i].id) { A.wins++; B.losses++; A.points += 3; }
        else if (log.winner === bots[j].id) { B.wins++; A.losses++; B.points += 3; }
        else { A.draws++; B.draws++; A.points += 1; B.points += 1; }
      }
    }
  }
  const rows = [...table.values()].map((r) => ({
    ...r,
    avgScore: r.played ? Math.round((r.scoreFor / r.played) * 10) / 10 : 0,
    diff: r.scoreFor - r.scoreAgainst,
  }));
  rows.sort((x, y) => y.points - x.points || y.diff - x.diff || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
  return { rows, duels, seeds: seeds.map(String) };
}

// ---------------------------------------------------------------------------
// Version comparison: X and Y face the same opponents on the same seeds.
// Changed orders are the individual orders whose winner or profit moved.
// ---------------------------------------------------------------------------

function compareVersions(botX, botY, opponents, seeds) {
  const perOpponent = [];
  const changed = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;
  let draws = 0;

  for (const opp of opponents) {
    let scoreX = 0;
    let scoreY = 0;
    let oppVsX = 0;
    let oppVsY = 0;
    for (const seed of seeds) {
      const logX = playDuel(seed, botX, opp);
      const logY = playDuel(seed, botY, opp);
      scoreX += logX.totals[0]; oppVsX += logX.totals[1];
      scoreY += logY.totals[0]; oppVsY += logY.totals[1];
      if (logX.winner === botX.id) winsX++; else if (logX.winner === null) draws++;
      if (logY.winner === botY.id) winsY++; else if (logY.winner === null) draws++;
      for (let leg = 0; leg < 2; leg++) {
        for (let i = 0; i < ORDERS_PER_LEG; i++) {
          const rx = logX.legs[leg].rows[i];
          const ry = logY.legs[leg].rows[i];
          // Compare from the versioned bot's point of view: did it win the
          // order, and what profit did the order pay out in each version?
          const xWon = rx.winner === botX.id;
          const yWon = ry.winner === botY.id;
          const xProfit = xWon ? rx.profit : 0;
          const yProfit = yWon ? ry.profit : 0;
          if (xWon !== yWon || xProfit !== yProfit) {
            changed.push({
              opponent: opp.name,
              seed: String(seed),
              leg: leg + 1,
              order: i + 1,
              size: rx.size,
              ceiling: rx.ceiling,
              x: xWon ? `won +${xProfit}` : rx.winner === opp.id ? `lost to ${opp.name}` : "no winner",
              y: yWon ? `won +${yProfit}` : ry.winner === opp.id ? `lost to ${opp.name}` : "no winner",
              delta: yProfit - xProfit,
            });
          }
        }
      }
    }
    totalX += scoreX;
    totalY += scoreY;
    perOpponent.push({
      opponent: opp.name,
      opponentId: opp.id,
      scoreX, scoreY,
      oppVsX, oppVsY,
      diff: scoreY - scoreX,
      duels: seeds.length,
    });
  }
  changed.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.seed.localeCompare(b.seed) || a.leg - b.leg || a.order - b.order);
  return {
    x: { id: botX.id, name: botX.name, total: totalX, wins: winsX },
    y: { id: botY.id, name: botY.name, total: totalY, wins: winsY },
    draws,
    diff: totalY - totalX,
    perOpponent,
    changed,
    seeds: seeds.map(String),
  };
}

const BotArenaEngine = { ORDERS_PER_LEG, START_CAPACITY, COST_PER_UNIT, MIN_CEILING, MAX_CEILING, hashSeed, rngFromSeed, ordersForSeed, BOTS, botById, customBot, playLeg, playDuel, canonicalJson, duelHash, shortHash, validateDuelLog, leaderboard, compareVersions };
if (typeof window !== "undefined") window.BotArenaEngine = BotArenaEngine;
if (typeof module !== "undefined" && module.exports) module.exports = BotArenaEngine;
})();
