// BotArena app: live duel, deterministic replay, league, comparison, developer IO.
(function startBotArena() {
  "use strict";
  const engine = globalThis.BotArenaEngine;
  const botsApi = globalThis.BotArenaBots;
  const replayApi = globalThis.BotArenaReplay;
  const leagueApi = globalThis.BotArenaLeague;
  const compareApi = globalThis.BotArenaCompare;
  const io = globalThis.BotArenaIO;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  const state = {
    screen: params.get("screen") || "arena",
    a: params.get("a") || "taktik",
    b: params.get("b") || "sprint",
    seed: params.get("seed") || "arena-9109",
    step: clampStep(params.get("step"), 12),
    replayStep: clampStep(params.get("replayStep"), 45),
    log: null,
    replayLog: null,
    importedLog: null,
    playing: false,
    timer: null,
  };

  function clampStep(value, fallback) {
    const n = value === null ? fallback : Number(value);
    return Math.max(0, Math.min(60, Number.isFinite(n) ? Math.floor(n) : fallback));
  }
  function esc(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));
  }
  function customParams() {
    return {
      margin: Number($("custom-margin").value),
      reserve: Number($("custom-reserve").value),
      endgame: Number($("custom-endgame").value),
    };
  }
  function namedCustom(name, paramsForBot, color, accent) {
    const bot = io.adaptDeveloperBot(io.makeCustomBot(paramsForBot));
    bot.name = name;
    bot.tagline = "Margin " + paramsForBot.margin + " · reserve " + paramsForBot.reserve +
      " · endgame " + paramsForBot.endgame;
    bot.color = color;
    bot.accent = accent;
    return bot;
  }
  function resolveBot(value) {
    if (value === "custom-v1") return namedCustom("MyBot v1", { margin: 6, reserve: 6, endgame: 0 }, "#7d8fb5", "#43557c");
    if (value === "custom-v2") return namedCustom("MyBot v2", { margin: 6, reserve: 2, endgame: 0 }, "#54e39a", "#16a34a");
    if (value === "custom-current") {
      const p = customParams();
      return namedCustom("Custom M" + p.margin, p, "#7cffb2", "#16a34a");
    }
    return botsApi.botById(value);
  }
  function botOptions(includeVersions) {
    const builtins = botsApi.BOTS.map((bot) =>
      '<option value="' + bot.id + '">' + esc(bot.name) + "</option>").join("");
    if (!includeVersions) return builtins + '<option value="custom-current">Custom bot</option>';
    return '<option value="custom-v1">MyBot v1 · reserve 6</option>' +
      '<option value="custom-v2">MyBot v2 · reserve 2</option>' + builtins +
      '<option value="custom-current">Custom bot</option>';
  }
  function fillSelects() {
    ["arena-a", "arena-b", "replay-a", "replay-b"].forEach((id) => { $(id).innerHTML = botOptions(false); });
    ["cmp-x", "cmp-y"].forEach((id) => { $(id).innerHTML = botOptions(true); });
    ["cmp-opp-1", "cmp-opp-2", "cmp-opp-3"].forEach((id) => { $(id).innerHTML = botOptions(false); });
    $("arena-a").value = state.a; $("arena-b").value = state.b;
    $("replay-a").value = state.a; $("replay-b").value = state.b;
    $("arena-seed").value = state.seed; $("replay-seed").value = state.seed;
    $("cmp-x").value = params.get("x") || "custom-v1";
    $("cmp-y").value = params.get("y") || "custom-v2";
    $("cmp-opp-1").value = "sprint"; $("cmp-opp-2").value = "marge"; $("cmp-opp-3").value = "zufall";
  }
  function currentBots() {
    return [resolveBot($("arena-a").value), resolveBot($("arena-b").value)];
  }
  function rebuildDuel() {
    const [a, b] = currentBots();
    state.seed = $("arena-seed").value.trim() || "arena-9109";
    state.log = engine.playDuel(state.seed, a, b);
    if (!state.importedLog) state.replayLog = state.log;
    $("badge-seed").textContent = state.seed;
    $("badge-hash").textContent = "#" + state.log.hash.slice(0, 8);
    renderArena();
    renderReplay();
  }
  function seatForBot(row, botIndex) {
    return row.leg === 1 ? botIndex : 1 - botIndex;
  }
  function botFigure(bot, mirror) {
    return '<div class="bot-figure' + (mirror ? " mirror" : "") + '" style="--bot:' + bot.color + ";--accent:" + bot.accent + '">' +
      '<div class="antenna"></div><div class="ear left"></div><div class="ear right"></div>' +
      '<div class="head"><div class="visor"><span class="eye"></span><span class="eye"></span></div></div>' +
      '<div class="neck"></div><div class="arm left"><span class="hand"></span></div>' +
      '<div class="arm right"><span class="hand"></span></div>' +
      '<div class="torso"><span class="core"></span></div>' +
      '<div class="leg left"></div><div class="leg right"></div></div>';
  }
  function fighterCard(bot, botIndex, row, totals, capacity, revealed) {
    const seat = seatForBot(row, botIndex);
    const isWinner = revealed && row.winner === bot.id;
    const isLoser = revealed && row.winner && row.winner !== bot.id;
    return '<article class="fighter' + (isWinner ? " winner" : "") + (isLoser ? " loser" : "") +
      '" style="--bot:' + bot.color + ";--accent:" + bot.accent + '">' +
      '<div class="fighter-head"><div><div class="fighter-name">' + esc(bot.name) + '</div>' +
      '<div class="fighter-tag">' + esc(bot.tagline) + '</div></div>' +
      '<span class="seat-badge' + (seat === 0 ? " priority" : "") + '">SEAT ' + seat +
      (seat === 0 ? " · TIE PRIORITY" : "") + "</span></div>" +
      '<div class="bot-scene">' + botFigure(bot, botIndex === 1) + "</div>" +
      '<div class="fighter-stats"><div class="stat"><span>SCORE</span><strong>' + totals[botIndex] + "</strong></div>" +
      '<div class="stat"><span>CAPACITY LEFT</span><strong>' + capacity[botIndex] + ' / 24</strong>' +
      '<div class="capacity-track"><div class="capacity-fill" style="width:' +
      Math.round(capacity[botIndex] / 24 * 100) + '%"></div></div></div></div></article>';
  }
  function bidCard(bot, botIndex, row, revealed, side) {
    const seat = seatForBot(row, botIndex);
    const bid = row.bids[seat];
    const valid = row.valid[seat];
    const winner = revealed && row.winner === bot.id;
    const label = !revealed ? "SEALED" : (bid === null ? "PASS" : (valid ? "VALID BID" : "INVALID"));
    const value = !revealed ? "?" : (bid === null ? "—" : bid);
    return '<div class="bid-card ' + side + (winner ? " winner" : "") +
      (revealed && !valid ? " invalid" : "") + '"><small>' + esc(bot.name).toUpperCase() +
      " · " + label + "</small><strong>" + value + "</strong><span>" +
      (!revealed ? "hidden until reveal" : (bid === null ? "no bid placed" : "points")) + "</span></div>";
  }
  function verdictText(log, row, step) {
    if (step === 0) return ["Bids are sealed", "Step forward to reveal both bids at once."];
    if (step === 60) {
      const winner = log.winner ? log.botNames[log.bots.indexOf(log.winner)] : null;
      return [winner ? winner + " wins the duel " + log.totals[0] + "–" + log.totals[1] : "Draw " + log.totals[0] + "–" + log.totals[1],
        "Final result from seed " + log.seed + " · log #" + log.hash.slice(0, 8)];
    }
    if (row.winnerSeat === null) return ["Nobody wins this order", row.why];
    const winnerName = log.botNames[log.bots.indexOf(row.winner)];
    const loserSeat = 1 - row.winnerSeat;
    if (!row.valid[loserSeat]) return [winnerName + " takes it — only valid bid", row.why];
    if (row.bids[0] === row.bids[1]) return [winnerName + " wins the tie — Seat 0 priority", row.why];
    return [winnerName + " wins — " + row.bids[row.winnerSeat] + " undercuts " + row.bids[loserSeat], row.why];
  }
  function renderArena() {
    const log = state.log;
    const [a, b] = currentBots();
    const view = replayApi.replayStateAtStep(log, state.step);
    const row = view.current;
    const revealed = state.step > 0;
    const cubes = Array.from({ length: row.size }, () => '<span class="cube">▣</span>').join("");
    const verdict = verdictText(log, row, state.step);
    $("arena-stage").innerHTML =
      '<div class="arena-grid">' +
      fighterCard(a, 0, row, view.totals, view.capacity, revealed) +
      '<div class="center-stage"><div class="order-kicker">LEG ' + row.leg + " · ORDER " + row.index + " / 30</div>" +
      '<div class="order-title">Delivery order</div>' +
      '<div class="crate"><div class="crate-cubes">' + cubes + "</div><strong>" + row.size +
      " units · ceiling " + row.ceiling + "</strong><span>cost " + row.cost + " points · profit = bid − " + row.cost + "</span></div>" +
      '<div class="bid-row">' + bidCard(a, 0, row, revealed, "left") + bidCard(b, 1, row, revealed, "right") + "</div>" +
      '<div class="sealed-note">✉ Sealed, then revealed together</div></div>' +
      fighterCard(b, 1, row, view.totals, view.capacity, revealed) +
      '</div><div class="verdict"><strong>' + esc(verdict[0]) + "</strong><span>" + esc(verdict[1]) + "</span></div>";
    $("scrub").value = state.step;
    $("progress-label").textContent = "ORDER " + state.step + " / 60";
    $("btn-play").textContent = state.playing ? "❚❚ Pause" : "▶ Play";
  }
  function setStep(step) {
    state.step = clampStep(step, 0);
    if (state.step >= 60) stopPlaying();
    renderArena();
  }
  function stopPlaying() {
    state.playing = false;
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
  }
  function togglePlay() {
    if (state.playing) { stopPlaying(); renderArena(); return; }
    if (state.step >= 60) state.step = 0;
    state.playing = true;
    renderArena();
    state.timer = setInterval(() => {
      if (state.step >= 60) { stopPlaying(); renderArena(); return; }
      setStep(state.step + 1);
    }, 650);
  }

  function renderReplay() {
    const log = state.replayLog || state.log;
    if (!log) return;
    const view = replayApi.replayStateAtStep(log, state.replayStep);
    const row = view.current;
    const rows = view.rows;
    const winnerName = log.winner ? log.botNames[log.bots.indexOf(log.winner)] : "Draw";
    const timeline = [1, 2].map((leg) =>
      '<div class="timeline-row"><b>LEG ' + leg + "</b>" + rows.filter((r) => r.leg === leg).map((r) => {
        const globalStep = (leg - 1) * 30 + r.index;
        const cls = r.winner === log.bots[0] ? "a" : (r.winner === log.bots[1] ? "b" : "none");
        return '<span class="cell ' + cls + (globalStep === state.replayStep ? " current" : "") +
          '" title="Order ' + r.index + ": " + esc(r.why) + '">' + r.index + "</span>";
      }).join("") + "</div>").join("");
    const bids = [0, 1].map((botIndex) => {
      const seat = seatForBot(row, botIndex);
      return row.bids[seat] === null ? "PASS" : row.bids[seat];
    });
    const points = replayApi.scoreTimeline(log);
    const maxScore = Math.max(10, ...points.map((p) => Math.max(p.a, p.b)));
    const poly = (key) => points.map((p) =>
      (p.step / 60 * 560 + 10).toFixed(1) + "," + (108 - p[key] / maxScore * 96).toFixed(1)).join(" ");
    $("replay-stage").innerHTML =
      '<div class="replay-hero">' +
      '<div class="replay-fact"><span>SEED</span><strong>' + esc(log.seed) + '</strong><em>' +
      esc(log.botNames[0]) + " vs " + esc(log.botNames[1]) + " · seats swap in leg 2</em></div>" +
      '<div class="replay-fact"><span>LOG HASH</span><strong>#' + log.hash.slice(0, 8) + '</strong><em>Full hash ' +
      log.hash + "</em></div>" +
      '<div class="replay-fact"><span>FINAL RESULT</span><strong>' + esc(winnerName) + " " +
      log.totals[0] + "–" + log.totals[1] + '</strong><em>Rebuilt from the seed — no stored outcome needed</em></div></div>' +
      '<div class="why-banner"><strong>Step ' + state.replayStep + " · Leg " + row.leg + " order " + row.index +
      '</strong><span>' + esc(row.why) + "</span></div>" +
      '<div class="timeline"><div class="timeline-head"><span>60-ORDER TIMELINE</span><span>' +
      esc(log.botNames[0]) + " wins in blue · " + esc(log.botNames[1]) + ' wins in gold · grey = nobody</span></div>' +
      '<div class="timeline-rows">' + timeline + "</div></div>" +
      '<div class="replay-bottom"><div class="panel mini-duel">' +
      '<div><div class="name">' + esc(log.botNames[0]) + '</div><div class="bid">' + bids[0] +
      '</div><div>score ' + view.totals[0] + " · capacity " + view.capacity[0] + "</div></div>" +
      '<div><strong>' + row.size + " units</strong><br>ceiling " + row.ceiling + "<br>cost " + row.cost +
      "<br><b>Seat 0 tie priority</b></div>" +
      '<div><div class="name">' + esc(log.botNames[1]) + '</div><div class="bid">' + bids[1] +
      '</div><div>score ' + view.totals[1] + " · capacity " + view.capacity[1] + "</div></div></div>" +
      '<div class="panel"><strong>Score race</strong><svg class="spark" viewBox="0 0 580 118" role="img" aria-label="Score timeline">' +
      '<polyline points="' + poly("a") + '" fill="none" stroke="#35d0ff" stroke-width="5" stroke-linejoin="round"/>' +
      '<polyline points="' + poly("b") + '" fill="none" stroke="#ffcf4d" stroke-width="5" stroke-linejoin="round"/></svg>' +
      '<span class="note">Blue ' + esc(log.botNames[0]) + " · gold " + esc(log.botNames[1]) + "</span></div></div>";
    $("replay-scrub").value = state.replayStep;
    $("replay-label").textContent = "STEP " + state.replayStep + " / 60";
  }
  function loadReplayFromControls() {
    state.importedLog = null;
    const a = resolveBot($("replay-a").value);
    const b = resolveBot($("replay-b").value);
    const seed = $("replay-seed").value.trim() || "arena-9109";
    state.replayLog = replayApi.replayDuelFromSeed(seed, a, b);
    $("badge-seed").textContent = seed;
    $("badge-hash").textContent = "#" + state.replayLog.hash.slice(0, 8);
    renderReplay();
  }

  function renderLeaderboard() {
    const count = Math.max(1, Math.min(40, Number($("lb-seeds").value) || 12));
    const prefix = $("lb-prefix").value.trim() || "arena";
    const result = leagueApi.runLeagueRoundRobin(botsApi.BOTS, leagueApi.leagueSeeds(prefix, count));
    const head = '<div class="league-row head"><span>RANK</span><span>BOT</span><span>W–D–L</span><span>LEAGUE PTS</span><span class="avg">AVG SCORE</span></div>';
    const rows = result.rows.map((row, index) => {
      const bot = botsApi.botById(row.id);
      return '<div class="league-row"><span class="rank">' + (index + 1) + '</span>' +
        '<span class="league-bot"><span class="bot-dot" style="--bot:' + bot.color + '"></span><span>' +
        esc(row.name) + "<small>" + esc(bot.tagline) + "</small></span></span>" +
        '<span class="num">' + row.wins + "–" + row.draws + "–" + row.losses + "<small>" + row.played + " duels</small></span>" +
        '<span class="num">' + row.points + "<small>3 win · 1 draw</small></span>" +
        '<span class="num avg">' + row.avgScore.toFixed(1) + "<small>points / duel</small></span></div>";
    }).join("");
    $("leaderboard-stage").innerHTML = '<div class="league-table">' + head + rows + "</div>";
    $("leaderboard-note").textContent = result.duels.length + " duels · " + count +
      " seeds per pair · each duel is 30 orders, then the same 30 with seats swapped.";
  }

  function outcomeLabel(outcome) {
    if (outcome === "version") return "Y wins";
    if (outcome === "opponent") return "opp. wins";
    return "no winner";
  }
  function renderCompare() {
    const x = resolveBot($("cmp-x").value);
    const y = resolveBot($("cmp-y").value);
    const opponents = [$("cmp-opp-1").value, $("cmp-opp-2").value, $("cmp-opp-3").value].map(resolveBot);
    const seedCount = Math.max(1, Math.min(24, Number($("cmp-seeds").value) || 8));
    const seeds = Array.from({ length: seedCount }, (_, i) => "compare-" + (i + 1));
    const result = compareApi.compareBotVersions(x, y, opponents, seeds);
    const maxOpponent = Math.max(1, ...result.perOpponent.flatMap((p) => [p.scoreX, p.scoreY]));
    const opponentRows = result.perOpponent.map((p) =>
      '<div class="opponent-result"><span>vs ' + esc(p.opponent) + '</span><span class="bar-pair">' +
      '<span class="bar"><i style="width:' + Math.round(p.scoreX / maxOpponent * 100) + '%"></i></span>' +
      '<span class="bar y"><i style="width:' + Math.round(p.scoreY / maxOpponent * 100) + '%"></i></span></span>' +
      '<span class="' + (p.diff >= 0 ? "positive" : "") + '">' + (p.diff >= 0 ? "+" : "") + p.diff + "</span></div>").join("");
    const changedRows = result.changed.slice(0, 5).map((c) =>
      "<tr><td><b>" + esc(c.opponent) + "</b><br><small>" + esc(c.seed) + " · leg " + c.leg + " order " + c.order +
      " · " + c.size + "u / ceiling " + c.ceiling + "</small></td><td>" +
      (c.xBid === null ? "PASS" : c.xBid) + " → " + (c.yBid === null ? "PASS" : c.yBid) +
      "</td><td>" + outcomeLabel(c.xOutcome) + " → " + outcomeLabel(c.yOutcome) + '</td><td class="' +
      (c.swing >= 0 ? "positive" : "") + '">' + (c.swing >= 0 ? "+" : "") + c.swing + "</td></tr>").join("");
    const deltaSign = result.diff >= 0 ? "+" : "";
    const winsSign = result.winsDiff >= 0 ? "+" : "";
    $("compare-stage").innerHTML =
      '<div class="compare-hero">' +
      '<article class="version-card"><span>VERSION X</span><h3>' + esc(result.x.name) + '</h3><div class="total">' +
      result.x.total + "</div><p>" + esc(x.tagline) + "<br>" + result.x.wins + " wins · " + result.x.draws +
      " draws · " + result.x.losses + " losses</p></article>" +
      '<article class="delta-card"><span>SAME TEST, ONLY VERSION CHANGES</span><strong>' + deltaSign + result.diff +
      "</strong><p>total points<br>" + winsSign + result.winsDiff + " duel wins<br>same 3 opponents · same " +
      seedCount + " seeds</p></article>" +
      '<article class="version-card y"><span>VERSION Y</span><h3>' + esc(result.y.name) + '</h3><div class="total">' +
      result.y.total + "</div><p>" + esc(y.tagline) + "<br>" + result.y.wins + " wins · " + result.y.draws +
      " draws · " + result.y.losses + " losses</p></article></div>" +
      '<div class="compare-grid"><article class="panel"><h2>By opponent</h2><p>Grey = Version X · green = Version Y</p>' +
      opponentRows + '</article><article class="panel"><h2>Biggest changed orders</h2>' +
      '<table class="changed-table"><thead><tr><th>ORDER</th><th>BID X → Y</th><th>OUTCOME</th><th>SWING</th></tr></thead><tbody>' +
      changedRows + "</tbody></table><p class=\"note\">" + result.changed.length +
      " orders changed outcome or profit across the identical test set.</p></article></div>";
  }

  function downloadLog() {
    const text = io.exportDuelLogJson(state.log);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "botarena-" + state.log.seed + "-" + state.log.hash.slice(0, 8) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function importLogText(text, noteId) {
    const result = io.importDuelLogJson(text);
    if (!result.ok) {
      $(noteId).textContent = "Import refused: " + result.errors.join("; ") + ".";
      return;
    }
    state.importedLog = result.log;
    state.replayLog = result.log;
    state.replayStep = 60;
    $("badge-seed").textContent = result.log.seed;
    $("badge-hash").textContent = "#" + result.log.hash.slice(0, 8);
    $(noteId).textContent = "Hash verified. Replaying imported log " + result.log.seed +
      " (#" + result.log.hash.slice(0, 8) + ").";
    showScreen("replay");
    renderReplay();
  }
  function readFile(file, noteId) {
    if (!file) return;
    file.text().then((text) => importLogText(text, noteId)).catch((error) => {
      $(noteId).textContent = "Could not read file: " + error.message;
    });
  }
  function showScreen(name) {
    state.screen = name;
    document.querySelectorAll(".tab").forEach((tab) =>
      tab.classList.toggle("active", tab.dataset.screen === name));
    document.querySelectorAll(".screen").forEach((screen) =>
      screen.classList.toggle("active", screen.id === "screen-" + name));
    if (name === "leaderboard") renderLeaderboard();
    if (name === "compare") renderCompare();
    if (name === "replay") renderReplay();
  }
  function syncCustomOutputs() {
    $("custom-margin-out").textContent = $("custom-margin").value;
    $("custom-reserve-out").textContent = $("custom-reserve").value;
    $("custom-endgame-out").textContent = $("custom-endgame").value;
  }

  fillSelects();
  syncCustomOutputs();
  document.querySelectorAll(".tab").forEach((tab) =>
    tab.addEventListener("click", () => showScreen(tab.dataset.screen)));
  $("arena-new").addEventListener("click", () => { stopPlaying(); state.step = 0; rebuildDuel(); });
  ["arena-a", "arena-b"].forEach((id) => $(id).addEventListener("change", () => { stopPlaying(); rebuildDuel(); }));
  $("arena-seed").addEventListener("change", () => { stopPlaying(); rebuildDuel(); });
  $("btn-start").addEventListener("click", () => { stopPlaying(); setStep(0); });
  $("btn-back").addEventListener("click", () => { stopPlaying(); setStep(state.step - 1); });
  $("btn-step").addEventListener("click", () => { stopPlaying(); setStep(state.step + 1); });
  $("btn-end").addEventListener("click", () => { stopPlaying(); setStep(60); });
  $("btn-play").addEventListener("click", togglePlay);
  $("scrub").addEventListener("input", (event) => { stopPlaying(); setStep(Number(event.target.value)); });
  $("replay-load").addEventListener("click", loadReplayFromControls);
  ["replay-a", "replay-b", "replay-seed"].forEach((id) =>
    $(id).addEventListener("change", loadReplayFromControls));
  $("replay-back").addEventListener("click", () => {
    state.replayStep = clampStep(state.replayStep - 1, 0); renderReplay();
  });
  $("replay-fwd").addEventListener("click", () => {
    state.replayStep = clampStep(state.replayStep + 1, 60); renderReplay();
  });
  $("replay-scrub").addEventListener("input", (event) => {
    state.replayStep = clampStep(Number(event.target.value), 0); renderReplay();
  });
  $("lb-run").addEventListener("click", renderLeaderboard);
  $("cmp-run").addEventListener("click", renderCompare);
  ["cmp-x", "cmp-y", "cmp-opp-1", "cmp-opp-2", "cmp-opp-3", "cmp-seeds"].forEach((id) =>
    $(id).addEventListener("change", renderCompare));
  ["custom-margin", "custom-reserve", "custom-endgame"].forEach((id) =>
    $(id).addEventListener("input", syncCustomOutputs));
  $("custom-use").addEventListener("click", () => {
    $("arena-b").value = "custom-current";
    stopPlaying(); state.step = 0; rebuildDuel(); showScreen("arena");
  });
  $("custom-compare").addEventListener("click", () => {
    $("cmp-y").value = "custom-current";
    showScreen("compare"); renderCompare();
  });
  $("log-export").addEventListener("click", () => {
    $("log-json").value = io.exportDuelLogJson(state.log);
    $("log-note").textContent = "Exported seed " + state.log.seed + " · hash " + state.log.hash + ".";
  });
  $("log-download").addEventListener("click", downloadLog);
  $("strip-export").addEventListener("click", downloadLog);
  $("log-import").addEventListener("click", () => importLogText($("log-json").value, "log-note"));
  $("log-file").addEventListener("change", (event) => readFile(event.target.files[0], "log-note"));
  $("strip-import").addEventListener("change", (event) => readFile(event.target.files[0], "leaderboard-note"));

  rebuildDuel();
  renderLeaderboard();
  renderCompare();
  showScreen(["arena", "replay", "leaderboard", "compare", "developer"].includes(state.screen) ? state.screen : "arena");
})();
