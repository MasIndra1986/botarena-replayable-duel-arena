// League round-robin: every pair, both seat orders inside each duel, same seeds.
(function attachLeagueRoundRobin(root) {
  "use strict";
  const engine = root.BotArenaEngine;

  function leagueSeeds(prefix, count) {
    return Array.from({ length: count }, (_, i) => String(prefix || "arena") + "-" + (i + 1));
  }

  function runLeagueRoundRobin(bots, seeds) {
    const table = new Map(bots.map((bot) => [bot.id, {
      id: bot.id, name: bot.name, color: bot.color, played: 0,
      wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, avgScore: 0,
    }]));
    const duels = [];
    for (let i = 0; i < bots.length; i++) {
      for (let j = i + 1; j < bots.length; j++) {
        for (const seed of seeds) {
          const log = engine.playDuel(seed, bots[i], bots[j]);
          duels.push(log);
          const a = table.get(bots[i].id);
          const b = table.get(bots[j].id);
          a.played++; b.played++;
          a.scoreFor += log.totals[0]; b.scoreFor += log.totals[1];
          if (log.totals[0] > log.totals[1]) { a.wins++; b.losses++; a.points += 3; }
          else if (log.totals[1] > log.totals[0]) { b.wins++; a.losses++; b.points += 3; }
          else { a.draws++; b.draws++; a.points++; b.points++; }
        }
      }
    }
    const rows = [...table.values()].map((row) => ({
      ...row,
      avgScore: Math.round((row.scoreFor / row.played) * 10) / 10,
    })).sort((a, b) => b.points - a.points || b.avgScore - a.avgScore || a.name.localeCompare(b.name));
    return { rows, duels, seeds: seeds.slice() };
  }

  root.BotArenaLeague = { leagueSeeds, runLeagueRoundRobin };
})(typeof globalThis !== "undefined" ? globalThis : this);
