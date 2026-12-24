// Version comparison: X and Y face identical opponents, seeds, and seat swaps.
(function attachVersionComparison(root) {
  "use strict";
  const engine = root.BotArenaEngine;
  const replay = root.BotArenaReplay;

  function duelWinsFor(bot, opponents, seeds) {
    let wins = 0, draws = 0, losses = 0, total = 0;
    const logs = [];
    for (const opponent of opponents) {
      for (const seed of seeds) {
        const log = engine.playDuel(seed, bot, opponent);
        logs.push({ opponent, seed, log });
        total += log.totals[0];
        if (log.totals[0] > log.totals[1]) wins++;
        else if (log.totals[0] < log.totals[1]) losses++;
        else draws++;
      }
    }
    return { total, wins, draws, losses, logs };
  }

  function changedOrders(xRun, yRun) {
    const changed = [];
    xRun.logs.forEach((xEntry, duelIndex) => {
      const yEntry = yRun.logs[duelIndex];
      const xRows = replay.flattenDuelRows(xEntry.log);
      const yRows = replay.flattenDuelRows(yEntry.log);
      xRows.forEach((xRow, rowIndex) => {
        const yRow = yRows[rowIndex];
        const xOutcome = xRow.winner === xEntry.log.bots[0] ? "version" : (xRow.winner ? "opponent" : "none");
        const yOutcome = yRow.winner === yEntry.log.bots[0] ? "version" : (yRow.winner ? "opponent" : "none");
        const xProfit = xOutcome === "version" ? xRow.profit : 0;
        const yProfit = yOutcome === "version" ? yRow.profit : 0;
        if (xOutcome !== yOutcome || xProfit !== yProfit) {
          changed.push({
            opponent: xEntry.opponent.name,
            seed: xEntry.seed,
            leg: xRow.leg,
            order: xRow.index,
            size: xRow.size,
            ceiling: xRow.ceiling,
            xBid: xRow.bids[xRow.leg === 1 ? 0 : 1],
            yBid: yRow.bids[yRow.leg === 1 ? 0 : 1],
            xOutcome, yOutcome, xProfit, yProfit,
            swing: yProfit - xProfit,
          });
        }
      });
    });
    return changed.sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing) || a.seed.localeCompare(b.seed));
  }

  function compareBotVersions(versionX, versionY, opponents, seeds) {
    const x = duelWinsFor(versionX, opponents, seeds);
    const y = duelWinsFor(versionY, opponents, seeds);
    const perOpponent = opponents.map((opponent) => {
      const xLogs = x.logs.filter((entry) => entry.opponent.id === opponent.id);
      const yLogs = y.logs.filter((entry) => entry.opponent.id === opponent.id);
      const scoreX = xLogs.reduce((sum, entry) => sum + entry.log.totals[0], 0);
      const scoreY = yLogs.reduce((sum, entry) => sum + entry.log.totals[0], 0);
      return { opponent: opponent.name, scoreX, scoreY, diff: scoreY - scoreX };
    });
    return {
      x: { id: versionX.id, name: versionX.name, total: x.total, wins: x.wins, draws: x.draws, losses: x.losses },
      y: { id: versionY.id, name: versionY.name, total: y.total, wins: y.wins, draws: y.draws, losses: y.losses },
      diff: y.total - x.total,
      winsDiff: y.wins - x.wins,
      perOpponent,
      changed: changedOrders(x, y),
      opponents: opponents.map((bot) => bot.name),
      seeds: seeds.slice(),
    };
  }

  root.BotArenaCompare = { compareBotVersions };
})(typeof globalThis !== "undefined" ? globalThis : this);
