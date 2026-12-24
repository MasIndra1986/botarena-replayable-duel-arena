// Sealed-bid duel rules: 30 orders, two legs, seats swapped, 24 capacity.
(function attachSealedBidEngine(root) {
  "use strict";
  const ORDERS_PER_LEG = 30;
  const START_CAPACITY = 24;
  const COST_PER_UNIT = 3;
  const SEAT_PRIORITY = 0;

  function hashSeedText(seed) {
    let h = 2166136261 >>> 0;
    const text = String(seed);
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
      h ^= h >>> 13;
    }
    return h >>> 0;
  }

  function mulberry32(initialState) {
    let state = initialState >>> 0;
    return function nextRandom() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function ordersForSeed(seed) {
    const rng = mulberry32(hashSeedText("orders:" + String(seed)));
    return Array.from({ length: ORDERS_PER_LEG }, (_, index) => {
      const size = 1 + Math.floor(rng() * 5);
      const ceiling = 8 + Math.floor(rng() * 21);
      return { index: index + 1, size, ceiling, cost: size * COST_PER_UNIT };
    });
  }

  function validateBidAboveCost(bid, order, capacity) {
    return Number.isInteger(bid) && bid > order.cost && bid <= order.ceiling && capacity >= order.size;
  }

  function resolveLowestValidBid(bids, valid) {
    if (valid[0] && valid[1]) return bids[0] <= bids[1] ? SEAT_PRIORITY : 1;
    if (valid[0]) return 0;
    if (valid[1]) return 1;
    return null;
  }

  function explainOrder(row, seats) {
    const names = seats.map((bot) => bot.name);
    if (row.winnerSeat === null) {
      return "No valid bid: the order goes to nobody and no capacity is spent.";
    }
    const winner = row.winnerSeat;
    const loser = 1 - winner;
    if (!row.valid[loser]) {
      return names[winner] + " wins with the only valid bid, " + row.bids[winner] +
        ", earning " + row.profit + " after cost " + row.cost + ".";
    }
    if (row.bids[0] === row.bids[1]) {
      return "Equal bids at " + row.bids[0] + ": fixed Seat 0 priority gives the order to " +
        names[winner] + ", earning " + row.profit + ".";
    }
    return names[winner] + " wins because " + row.bids[winner] + " undercuts " +
      row.bids[loser] + "; profit " + row.bids[winner] + " − " + row.cost + " = " + row.profit + ".";
  }

  function privateRng(seed, botId, leg, orderIndex) {
    return mulberry32(hashSeedText([seed, botId, leg, orderIndex].join(":")));
  }

  function playLeg(seed, legNumber, seats) {
    const orders = ordersForSeed(seed);
    const capacity = [START_CAPACITY, START_CAPACITY];
    const score = [0, 0];
    const history = [[], []];
    const rows = orders.map((order, offset) => {
      const bids = seats.map((bot, seat) => {
        const state = {
          order: { ...order },
          capacity: capacity[seat],
          ordersLeft: ORDERS_PER_LEG - offset,
          seat,
          seatPriority: seat === SEAT_PRIORITY,
          score: score[seat],
          history: history[seat].slice(),
          rng: privateRng(seed, bot.id, legNumber, order.index),
        };
        const bid = bot.bid(state);
        return bid === undefined ? null : bid;
      });
      const valid = bids.map((bid, seat) => validateBidAboveCost(bid, order, capacity[seat]));
      const winnerSeat = resolveLowestValidBid(bids, valid);
      const profit = winnerSeat === null ? 0 : bids[winnerSeat] - order.cost;
      if (winnerSeat !== null) {
        capacity[winnerSeat] -= order.size;
        score[winnerSeat] += profit;
      }
      const row = {
        leg: legNumber,
        index: order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        bids,
        valid,
        winnerSeat,
        winner: winnerSeat === null ? null : seats[winnerSeat].id,
        profit,
        capacityAfter: capacity.slice(),
        scoreAfter: score.slice(),
      };
      row.why = explainOrder(row, seats);
      history[0].push(row);
      history[1].push(row);
      return row;
    });
    return { leg: legNumber, seats: seats.map((bot) => bot.id), rows, score, capacityAfter: capacity.slice() };
  }

  function canonicalJson(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
    return "{" + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }

  function hashDuelLog(log) {
    const copy = { ...log };
    delete copy.hash;
    const text = canonicalJson(copy);
    let hash = 14695981039346656037n;
    const prime = 1099511628211n;
    for (let i = 0; i < text.length; i++) {
      hash ^= BigInt(text.charCodeAt(i));
      hash = (hash * prime) & ((1n << 64n) - 1n);
    }
    return hash.toString(16).padStart(16, "0");
  }

  function playDuel(seed, botA, botB) {
    const leg1 = playLeg(seed, 1, [botA, botB]);
    const leg2 = playLeg(seed, 2, [botB, botA]);
    const totals = [leg1.score[0] + leg2.score[1], leg1.score[1] + leg2.score[0]];
    const log = {
      format: "botarena-duel-log/v2",
      seed: String(seed),
      bots: [botA.id, botB.id],
      botNames: [botA.name, botB.name],
      rules: {
        ordersPerLeg: ORDERS_PER_LEG,
        legs: 2,
        seatsSwapped: true,
        startCapacity: START_CAPACITY,
        costPerUnit: COST_PER_UNIT,
        seatPriority: SEAT_PRIORITY,
        winnerRule: "lowest valid bid; equal bids go to Seat 0",
      },
      legs: [leg1, leg2],
      totals,
      winner: totals[0] === totals[1] ? null : (totals[0] > totals[1] ? botA.id : botB.id),
    };
    log.hash = hashDuelLog(log);
    return log;
  }

  root.BotArenaEngine = {
    ORDERS_PER_LEG, START_CAPACITY, COST_PER_UNIT, SEAT_PRIORITY,
    hashSeedText, mulberry32, ordersForSeed, validateBidAboveCost,
    resolveLowestValidBid, explainOrder, playLeg, playDuel,
    canonicalJson, hashDuelLog,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
