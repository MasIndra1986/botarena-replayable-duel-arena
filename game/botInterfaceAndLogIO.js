// Bot interface + log IO: bid(state) -> { bid } | { pass }; JSON hash-checked.
(function attachBotInterfaceAndLogIO(root) {
  "use strict";
  const engine = root.BotArenaEngine;

  function normalizeBotDecision(decision) {
    if (decision === null || decision === undefined) return null;
    if (typeof decision === "object") {
      if (decision.pass) return null;
      return Number.isInteger(decision.bid) ? decision.bid : null;
    }
    return Number.isInteger(decision) ? decision : null;
  }

  function adaptDeveloperBot(bot) {
    return {
      ...bot,
      bid(state) {
        return normalizeBotDecision(bot.bid(state));
      },
    };
  }

  function makeCustomBot(params) {
    const margin = Math.max(1, Math.min(12, Math.round(params.margin || 3)));
    const reserve = Math.max(0, Math.min(20, Math.round(params.reserve || 0)));
    const endgame = Math.max(0, Math.min(15, Math.round(params.endgame || 0)));
    return {
      id: "custom-m" + margin + "-r" + reserve + "-e" + endgame,
      name: "Custom M" + margin,
      tagline: "Margin " + margin + " · reserve " + reserve + " · endgame " + endgame,
      color: "#7CFFB2",
      accent: "#16a34a",
      bid(state) {
        if (state.capacity < state.order.size) return { pass: true };
        if (state.ordersLeft > endgame && state.capacity - state.order.size < reserve) return { pass: true };
        const wanted = state.order.cost + margin;
        if (wanted > state.order.ceiling) return { pass: true };
        return { bid: wanted };
      },
    };
  }

  function exportDuelLogJson(log) {
    return JSON.stringify(log, null, 2);
  }

  function validateDuelLog(log) {
    const errors = [];
    if (!log || typeof log !== "object") return { ok: false, errors: ["log is not an object"] };
    if (log.format !== "botarena-duel-log/v2") errors.push("unknown log format");
    if (typeof log.seed !== "string") errors.push("seed missing");
    if (!Array.isArray(log.bots) || log.bots.length !== 2) errors.push("two bots required");
    if (!Array.isArray(log.legs) || log.legs.length !== 2) errors.push("two legs required");
    if (Array.isArray(log.legs)) {
      log.legs.forEach((leg, index) => {
        if (!Array.isArray(leg.rows) || leg.rows.length !== engine.ORDERS_PER_LEG) {
          errors.push("leg " + (index + 1) + " must contain 30 orders");
        }
      });
    }
    if (!Array.isArray(log.totals) || log.totals.length !== 2) errors.push("totals missing");
    if (typeof log.hash !== "string" || engine.hashDuelLog(log) !== log.hash) {
      errors.push("hash mismatch: log was edited or corrupted");
    }
    return { ok: errors.length === 0, errors };
  }

  function importDuelLogJson(text) {
    let log;
    try { log = JSON.parse(text); }
    catch (error) { return { ok: false, errors: ["JSON parse failed: " + error.message], log: null }; }
    const verdict = validateDuelLog(log);
    return { ...verdict, log: verdict.ok ? log : null };
  }

  root.BotArenaIO = {
    normalizeBotDecision, adaptDeveloperBot, makeCustomBot,
    exportDuelLogJson, validateDuelLog, importDuelLogJson,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
