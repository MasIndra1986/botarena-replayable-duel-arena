// Deterministic replay: rebuild any duel from seed + bots, then step its log.
(function attachDeterministicReplay(root) {
  "use strict";
  const engine = root.BotArenaEngine;

  function replayDuelFromSeed(seed, botA, botB) {
    return engine.playDuel(seed, botA, botB);
  }

  function flattenDuelRows(log) {
    return log.legs.flatMap((leg) => leg.rows.map((row) => ({ ...row, leg: leg.leg, seats: leg.seats })));
  }

  function replayStateAtStep(log, step) {
    const rows = flattenDuelRows(log);
    const bounded = Math.max(0, Math.min(rows.length, Math.floor(step) || 0));
    const current = bounded === 0 ? rows[0] : rows[bounded - 1];
    const totals = [0, 0];
    const capacity = [engine.START_CAPACITY, engine.START_CAPACITY];
    rows.slice(0, bounded).forEach((row) => {
      const seatToBot = row.leg === 1 ? [0, 1] : [1, 0];
      totals[0] = row.leg === 1 ? row.scoreAfter[0] : totals[0];
      totals[1] = row.leg === 1 ? row.scoreAfter[1] : totals[1];
      if (row.leg === 2) {
        totals[1] = log.legs[0].score[1] + row.scoreAfter[0];
        totals[0] = log.legs[0].score[0] + row.scoreAfter[1];
      }
      capacity[seatToBot[0]] = row.capacityAfter[0];
      capacity[seatToBot[1]] = row.capacityAfter[1];
    });
    return { step: bounded, rows, current, totals, capacity, finished: bounded === rows.length };
  }

  function scoreTimeline(log) {
    const points = [{ step: 0, a: 0, b: 0 }];
    flattenDuelRows(log).forEach((row, index) => {
      const state = replayStateAtStep(log, index + 1);
      points.push({ step: index + 1, a: state.totals[0], b: state.totals[1] });
    });
    return points;
  }

  root.BotArenaReplay = { replayDuelFromSeed, flattenDuelRows, replayStateAtStep, scoreTimeline };
})(typeof globalThis !== "undefined" ? globalThis : this);
