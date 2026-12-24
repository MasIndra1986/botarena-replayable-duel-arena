// Reference bots: deterministic bid(state) strategies, no clock, no Math.random.
(function attachReferenceBots(root) {
  "use strict";

  function cappedBid(state, wanted) {
    if (state.capacity < state.order.size) return null;
    if (state.order.ceiling <= state.order.cost) return null;
    const bid = Math.min(state.order.ceiling, Math.max(state.order.cost + 1, Math.round(wanted)));
    return bid > state.order.cost ? bid : null;
  }

  function sprintBid(state) {
    if (state.order.size === 5 && state.order.ceiling < 20 && state.ordersLeft > 5) return null;
    return cappedBid(state, state.order.cost + (state.order.size >= 4 ? 3 : 2));
  }

  function margeBid(state) {
    const room = state.order.ceiling - state.order.cost;
    if (room < 6) return null;
    return cappedBid(state, Math.min(state.order.ceiling - 2, state.order.cost + 8));
  }

  function taktikBid(state) {
    const room = state.order.ceiling - state.order.cost;
    if (room < 4 && state.ordersLeft > 8) return null;
    const pressure = state.capacity / Math.max(1, state.ordersLeft);
    let margin = pressure < 0.55 ? 8 : (pressure < 0.85 ? 6 : 5);
    if (state.ordersLeft <= 6) margin = 4;
    if (state.ordersLeft <= 3) margin = 2;
    if (state.seatPriority) margin = Math.max(2, margin - 1);
    return cappedBid(state, state.order.cost + margin);
  }

  function zufallFixBid(state) {
    const room = Math.min(9, state.order.ceiling - state.order.cost);
    if (room < 3) return null;
    if (room < 6 && state.rng() < 0.25) return null;
    return cappedBid(state, state.order.cost + 3 + Math.floor(state.rng() * (room - 2)));
  }

  function sniperBid(state) {
    if (state.order.ceiling < 21 || state.order.ceiling - state.order.cost < 8) return null;
    return cappedBid(state, state.order.cost + 4);
  }

  function bankirBid(state) {
    if (state.order.size >= 4 && state.order.ceiling - state.order.cost < 8 && state.ordersLeft > 6) return null;
    return cappedBid(state, state.order.cost + (state.ordersLeft <= 5 ? 1 : 2) * state.order.size);
  }

  const BOTS = [
    { id: "sprint", name: "Sprint", tagline: "Low bids, high volume", color: "#ffcf4d", accent: "#ff8a3d", bid: sprintBid },
    { id: "marge", name: "Marge", tagline: "Margin just under ceiling", color: "#ff6b9a", accent: "#c44dff", bid: margeBid },
    { id: "taktik", name: "Taktik", tagline: "Capacity-aware pricing", color: "#35d0ff", accent: "#2878ff", bid: taktikBid },
    { id: "zufall", name: "Zufall-fix", tagline: "Seeded pseudo-random", color: "#9dff57", accent: "#20b26b", bid: zufallFixBid },
    { id: "sniper", name: "Sniper", tagline: "Only rich orders", color: "#f4f1ea", accent: "#8b93a7", bid: sniperBid },
    { id: "bankir", name: "Bankir", tagline: "Profit priced per unit", color: "#c9a7ff", accent: "#6d5cff", bid: bankirBid },
  ];

  function botById(id) {
    return BOTS.find((bot) => bot.id === id) || BOTS[0];
  }

  root.BotArenaBots = { BOTS, botById, cappedBid };
})(typeof globalThis !== "undefined" ? globalThis : this);
