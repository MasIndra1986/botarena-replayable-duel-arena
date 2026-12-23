// Classic scripts (not ES modules) so the app opens straight from file://.
const {
  BOTS, botById, customBot, playDuel, leaderboard, compareVersions,
  validateDuelLog, shortHash, ORDERS_PER_LEG, START_CAPACITY,
} = window.BotArenaEngine;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Bots the pickers can choose: the six built-ins plus the custom bot once built.
let custom = null;
function allBots() {
  return custom ? [...BOTS, custom] : BOTS;
}
function findBot(id) {
  return allBots().find((b) => b.id === id) ?? botById(id);
}
function fillPicker(select, selectedId) {
  select.innerHTML = allBots()
    .map((b) => `<option value="${esc(b.id)}" ${b.id === selectedId ? "selected" : ""}>${esc(b.name)}</option>`)
    .join("");
}
function fillAllPickers() {
  const keep = {};
  for (const id of ["arena-a", "arena-b", "replay-a", "replay-b", "cmp-x", "cmp-y", "cmp-opp-1", "cmp-opp-2", "cmp-opp-3"]) {
    keep[id] = $(id).value;
  }
  fillPicker($("arena-a"), keep["arena-a"] || "taktik");
  fillPicker($("arena-b"), keep["arena-b"] || "sprint");
  fillPicker($("replay-a"), keep["replay-a"] || "taktik");
  fillPicker($("replay-b"), keep["replay-b"] || "sprint");
  fillPicker($("cmp-x"), keep["cmp-x"] || "taktik");
  fillPicker($("cmp-y"), keep["cmp-y"] || "bankir");
  fillPicker($("cmp-opp-1"), keep["cmp-opp-1"] || "sprint");
  fillPicker($("cmp-opp-2"), keep["cmp-opp-2"] || "marge");
  fillPicker($("cmp-opp-3"), keep["cmp-opp-3"] || "zufall");
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
function showScreen(name) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.screen === name));
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === `screen-${name}`));
  if (name !== "arena") stopPlay();
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => showScreen(t.dataset.screen)));

// ---------------------------------------------------------------------------
// Shared duel rendering (Arena + Replay use the same view of a duel log).
// cursor = how many of the 60 orders are revealed (0..60).
// ---------------------------------------------------------------------------
function flatRows(log) {
  return [...log.legs[0].rows, ...log.legs[1].rows];
}

function stateAt(log, cursor) {
  const rows = flatRows(log);
  const totals = [0, 0]; // botA, botB across both legs
  const legScore = [0, 0];
  let capacity = { [log.bots[0].id]: START_CAPACITY, [log.bots[1].id]: START_CAPACITY };
  for (let i = 0; i < cursor; i++) {
    const row = rows[i];
    if (row.index === 0) legScore[0] = legScore[1] = 0;
    if (row.winner) {
      const idx = log.bots.findIndex((b) => b.id === row.winner);
      totals[idx] += row.profit;
      legScore[idx] += row.profit;
    }
    capacity = { [row.seats[0]]: row.capacityAfter[0], [row.seats[1]]: row.capacityAfter[1] };
  }
  const focus = cursor === 0 ? rows[0] : rows[cursor - 1];
  return { rows, totals, legScore, capacity, focus, revealed: cursor > 0 };
}

function botCardHtml(log, botIdx, state) {
  const meta = log.bots[botIdx];
  const bot = findBot(meta.id);
  const row = state.focus;
  const seat = row.seats.indexOf(meta.id);
  const bid = row.bids[seat];
  const valid = row.valid[seat];
  const isWinner = state.revealed && row.winner === meta.id;
  const cap = state.capacity[meta.id];
  const bidHtml = !state.revealed
    ? `<span class="bid">sealed</span> <span class="hint">bid hidden until reveal</span>`
    : bid === null
      ? `<span class="bid">pass</span>`
      : `<span class="bid ${valid ? "" : "bid-invalid"}">${bid}</span> ${valid ? "" : '<span class="bid-invalid">invalid</span>'}`;
  return `
    <div class="seat-tag">${botIdx === 0 ? "Bot A" : "Bot B"} · leg ${row.leg + 1} seat ${seat}${seat === 0 ? " · tie priority" : ""}</div>
    <div class="bot-name" style="color:${esc(bot.color)}">${esc(meta.name)} ${isWinner ? "★" : ""}</div>
    <div class="bot-tag">${esc(bot.tagline)}</div>
    <div class="bot-stats">
      <div class="stat"><b>${state.totals[botIdx]}</b><span>total score</span></div>
      <div class="stat"><b>${state.legScore[botIdx]}</b><span>this leg</span></div>
      <div class="stat"><b>${cap}</b><span>capacity left</span></div>
    </div>
    <div class="cap-bar"><div class="cap-fill" style="width:${(cap / START_CAPACITY) * 100}%;background:${esc(bot.color)}"></div></div>
    <div class="bid-line">Bid: ${bidHtml}${isWinner ? ` <span class="pos">+${row.profit} profit</span>` : ""}</div>`;
}

function orderCardHtml(log, state, cursor) {
  const row = state.focus;
  const done = cursor >= 60;
  const result = done
    ? `<div class="order-result">${esc(log.result)} · seed ${esc(log.seed)} · log #${shortHash(log)}</div>`
    : state.revealed
      ? `<div class="order-result">${row.winner ? `${esc(findBot(row.winner).name)} takes it (+${row.profit})` : "No winner — order unfilled"}</div>`
      : `<div class="order-result">Sealed bids in. Reveal order 1…</div>`;
  return `
    <div class="order-title">Leg ${row.leg + 1} of 2 · order ${row.index + 1} of ${ORDERS_PER_LEG}${row.leg === 1 ? " · seats swapped" : ""}</div>
    <div class="order-size">${row.size} <small>capacity units</small></div>
    <div class="units">${"▣".repeat(row.size)}${"▢".repeat(5 - row.size)}</div>
    <div class="order-meta">
      <span>ceiling <b>${row.ceiling}</b></span>
      <span>cost <b>${row.cost}</b></span>
      <span>margin on table <b>${row.ceiling - row.cost}</b></span>
    </div>
    ${result}`;
}

function stripHtml(log, cursor) {
  const rows = flatRows(log);
  return rows
    .map((row, i) => {
      const revealed = i < cursor;
      const winnerBot = row.winner ? findBot(row.winner) : null;
      const bg = revealed && winnerBot ? winnerBot.color : "transparent";
      const label = revealed ? (row.winner ? `+${row.profit}` : "—") : `${row.index + 1}`;
      return `<button class="cell ${row.leg === 1 ? "leg2" : ""} ${i === cursor - 1 ? "current" : ""} ${revealed ? "" : "future"}"
        data-jump="${i + 1}" title="Leg ${row.leg + 1} order ${row.index + 1}: ${row.size} units, ceiling ${row.ceiling}${revealed ? ` — ${esc(row.why)}` : ""}"
        style="${revealed && winnerBot ? `background:${bg}33;border-color:${bg};color:${bg}` : ""}">${label}</button>`;
    })
    .join("");
}

function logTableHtml(log, cursor) {
  const [a, b] = log.bots;
  const head = `<thead><tr><th>Leg · #</th><th>Size</th><th>Ceiling</th><th>Cost</th>
    <th>${esc(a.name)} bid</th><th>${esc(b.name)} bid</th><th>Winner</th><th>Profit</th>
    <th>Capacity A–B</th><th>Score A–B</th></tr></thead>`;
  let runA = 0, runB = 0;
  const body = flatRows(log)
    .map((row, i) => {
      if (row.winner === a.id) runA += row.profit;
      if (row.winner === b.id) runB += row.profit;
      const bidOf = (id) => {
        const seat = row.seats.indexOf(id);
        const bid = row.bids[seat];
        if (i >= cursor) return "·";
        return bid === null ? "pass" : row.valid[seat] ? String(bid) : `${bid} ✗`;
      };
      const capOf = (id) => row.capacityAfter[row.seats.indexOf(id)];
      const revealed = i < cursor;
      return `<tr data-jump="${i + 1}" class="${i === cursor - 1 ? "current-row" : revealed ? "" : "future-row"}">
        <td>${row.leg + 1} · ${row.index + 1}</td><td>${row.size}</td><td>${row.ceiling}</td><td>${row.cost}</td>
        <td>${bidOf(a.id)}</td><td>${bidOf(b.id)}</td>
        <td>${revealed ? (row.winner ? esc(findBot(row.winner).name) : "—") : "·"}</td>
        <td>${revealed && row.winner ? `+${row.profit}` : "·"}</td>
        <td>${revealed ? `${capOf(a.id)}–${capOf(b.id)}` : "·"}</td>
        <td>${revealed ? `${runA}–${runB}` : "·"}</td></tr>`;
    })
    .join("");
  return head + `<tbody>${body}</tbody>`;
}

// ---------------------------------------------------------------------------
// Arena
// ---------------------------------------------------------------------------
let arena = { log: null, cursor: 0, timer: null };

function renderArena() {
  const { log, cursor } = arena;
  const state = stateAt(log, cursor);
  $("badge-seed").textContent = log.seed;
  $("badge-hash").textContent = `#${shortHash(log)}`;
  $("card-a").innerHTML = botCardHtml(log, 0, state);
  $("card-b").innerHTML = botCardHtml(log, 1, state);
  $("card-a").style.borderTopColor = findBot(log.bots[0].id).color;
  $("card-b").style.borderTopColor = findBot(log.bots[1].id).color;
  $("card-a").classList.toggle("winner", cursor >= 60 && log.winner === log.bots[0].id);
  $("card-b").classList.toggle("winner", cursor >= 60 && log.winner === log.bots[1].id);
  $("order-card").innerHTML = orderCardHtml(log, state, cursor);
  $("strip").innerHTML = stripHtml(log, cursor);
  $("log-table").innerHTML = logTableHtml(log, cursor);
  $("scrub").value = cursor;
  $("progress-label").textContent =
    cursor >= 60 ? `final · ${log.result}` : `order ${cursor} / 60 · leg ${state.focus.leg + 1}`;
  $("why").textContent =
    cursor === 0
      ? `Seed “${log.seed}”, log #${shortHash(log)}. Press Play, or step order by order. Both bids stay sealed until each reveal.`
      : state.focus.why +
        (cursor === 30 ? " Leg 1 complete — seats swap and capacity resets to 24 for leg 2." : "") +
        (cursor >= 60 ? ` Duel over: ${log.result}. Replay it any time from seed “${log.seed}” (log #${shortHash(log)}).` : "");
  $("btn-play").textContent = arena.timer ? "⏸ Pause" : cursor >= 60 ? "↺ Play again" : "▶ Play";
  document.querySelectorAll("#strip [data-jump], #log-table [data-jump]").forEach((el) =>
    el.addEventListener("click", () => { stopPlay(); arena.cursor = Number(el.dataset.jump); renderArena(); }),
  );
}

function newArenaDuel(keepCursor = 0) {
  stopPlay();
  arena.log = playDuel($("arena-seed").value.trim() || "final-42", findBot($("arena-a").value), findBot($("arena-b").value));
  arena.cursor = keepCursor;
  renderArena();
}
function stopPlay() {
  if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
  if (arena.log) $("btn-play").textContent = arena.cursor >= 60 ? "↺ Play again" : "▶ Play";
}
$("btn-play").addEventListener("click", () => {
  if (arena.timer) { stopPlay(); renderArena(); return; }
  if (arena.cursor >= 60) arena.cursor = 0;
  arena.timer = setInterval(() => {
    arena.cursor++;
    if (arena.cursor >= 60) { arena.cursor = 60; stopPlay(); }
    renderArena();
  }, Number($("speed").value));
  renderArena();
});
$("speed").addEventListener("change", () => { if (arena.timer) { stopPlay(); $("btn-play").click(); } });
$("btn-step").addEventListener("click", () => { stopPlay(); arena.cursor = Math.min(60, arena.cursor + 1); renderArena(); });
$("btn-back").addEventListener("click", () => { stopPlay(); arena.cursor = Math.max(0, arena.cursor - 1); renderArena(); });
$("btn-start").addEventListener("click", () => { stopPlay(); arena.cursor = 0; renderArena(); });
$("btn-end").addEventListener("click", () => { stopPlay(); arena.cursor = 60; renderArena(); });
$("scrub").addEventListener("input", (e) => { stopPlay(); arena.cursor = Number(e.target.value); renderArena(); });
$("arena-new").addEventListener("click", () => newArenaDuel(0));
$("arena-a").addEventListener("change", () => newArenaDuel(0));
$("arena-b").addEventListener("change", () => newArenaDuel(0));
$("arena-seed").addEventListener("change", () => newArenaDuel(0));
$("arena-swap").addEventListener("click", () => {
  const a = $("arena-a").value;
  $("arena-a").value = $("arena-b").value;
  $("arena-b").value = a;
  newArenaDuel(0);
});
document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, select, textarea")) return;
  if (!$("screen-arena").classList.contains("active")) return;
  if (e.key === "ArrowRight") $("btn-step").click();
  if (e.key === "ArrowLeft") $("btn-back").click();
  if (e.key === " ") { e.preventDefault(); $("btn-play").click(); }
});

// ---------------------------------------------------------------------------
// Replay
// ---------------------------------------------------------------------------
let replay = { log: null, cursor: 0 };

function renderReplay() {
  const { log, cursor } = replay;
  const state = stateAt(log, cursor);
  $("replay-meta").innerHTML = `
    <span>Seed <b>${esc(log.seed)}</b></span>
    <span>Log hash <b>#${shortHash(log)}</b> <span class="hint">(${esc(log.hash)})</span></span>
    <span>${esc(log.bots[0].name)} vs ${esc(log.bots[1].name)}</span>
    <span>Result <b>${esc(log.result)}</b></span>`;
  $("replay-card-a").innerHTML = botCardHtml(log, 0, state);
  $("replay-card-b").innerHTML = botCardHtml(log, 1, state);
  $("replay-card-a").style.borderTopColor = findBot(log.bots[0].id).color;
  $("replay-card-b").style.borderTopColor = findBot(log.bots[1].id).color;
  $("replay-order").innerHTML = orderCardHtml(log, state, cursor);
  $("replay-strip").innerHTML = stripHtml(log, cursor);
  $("replay-scrub").value = cursor;
  const row = state.focus;
  $("replay-label").textContent = cursor === 0 ? "before order 1" : `leg ${row.leg + 1} · order ${row.index + 1} / ${ORDERS_PER_LEG} (${cursor}/60)`;
  $("replay-why").textContent =
    cursor === 0
      ? `Replay of seed “${log.seed}” (log #${shortHash(log)}). Step forward to re-live every sealed bid.`
      : `${row.why} Capacity after: ${log.bots[0].name} ${row.capacityAfter[row.seats.indexOf(log.bots[0].id)]}, ` +
        `${log.bots[1].name} ${row.capacityAfter[row.seats.indexOf(log.bots[1].id)]}. ` +
        `Running total ${state.totals[0]}–${state.totals[1]}.`;
  document.querySelectorAll("#replay-strip [data-jump]").forEach((el) =>
    el.addEventListener("click", () => { replay.cursor = Number(el.dataset.jump); renderReplay(); }),
  );
}
function loadReplay(log, cursor = 0) {
  replay = { log, cursor };
  renderReplay();
}
$("replay-load").addEventListener("click", () => {
  loadReplay(playDuel($("replay-seed").value.trim() || "final-42", findBot($("replay-a").value), findBot($("replay-b").value)), 0);
});
$("replay-fwd").addEventListener("click", () => { replay.cursor = Math.min(60, replay.cursor + 1); renderReplay(); });
$("replay-back").addEventListener("click", () => { replay.cursor = Math.max(0, replay.cursor - 1); renderReplay(); });
$("replay-scrub").addEventListener("input", (e) => { replay.cursor = Number(e.target.value); renderReplay(); });

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------
function runLeaderboard() {
  const n = Math.max(1, Math.min(60, Number($("lb-seeds").value) || 12));
  const prefix = $("lb-prefix").value.trim() || "arena";
  const seeds = Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`);
  const bots = allBots();
  const { rows, duels } = leaderboard(bots, seeds);
  $("lb-table").innerHTML = `
    <thead><tr><th>#</th><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th>
    <th>League pts</th><th>Avg score</th><th>Score for</th><th>Against</th><th>Diff</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr>
      <td>${i === 0 ? "🏆" : i + 1}</td>
      <td><span class="dot" style="background:${esc(r.color)}"></span><b>${esc(r.name)}</b></td>
      <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
      <td><b>${r.points}</b></td><td>${r.avgScore}</td><td>${r.scoreFor}</td><td>${r.scoreAgainst}</td>
      <td class="${r.diff >= 0 ? "pos" : "neg"}">${r.diff >= 0 ? "+" : ""}${r.diff}</td></tr>`).join("")}
    </tbody>`;
  $("lb-note").textContent =
    `${duels.length} duels: every pair on seeds ${seeds[0]}…${seeds[seeds.length - 1]}, each duel = 30 orders twice with seats swapped. ` +
    `Re-running with the same seeds reproduces this table exactly.`;
  // Head-to-head league points matrix.
  const pts = new Map();
  for (const d of duels) {
    const key = `${d.a}|${d.b}`;
    if (!pts.has(key)) pts.set(key, [0, 0]);
    const cell = pts.get(key);
    if (d.winner === d.a) cell[0] += 3;
    else if (d.winner === d.b) cell[1] += 3;
    else { cell[0] += 1; cell[1] += 1; }
  }
  const cellFor = (x, y) => {
    if (x === y) return "·";
    if (pts.has(`${x}|${y}`)) return pts.get(`${x}|${y}`)[0];
    return pts.get(`${y}|${x}`)[1];
  };
  $("lb-matrix").innerHTML = `
    <thead><tr><th>Bot \\ vs</th>${bots.map((b) => `<th>${esc(b.name)}</th>`).join("")}</tr></thead>
    <tbody>${bots.map((x) => `<tr><td><span class="dot" style="background:${esc(x.color)}"></span><b>${esc(x.name)}</b></td>
      ${bots.map((y) => `<td>${cellFor(x.id, y.id)}</td>`).join("")}</tr>`).join("")}</tbody>`;
}
$("lb-run").addEventListener("click", runLeaderboard);

// ---------------------------------------------------------------------------
// Version comparison
// ---------------------------------------------------------------------------
function runCompare() {
  const botX = findBot($("cmp-x").value);
  const botY = findBot($("cmp-y").value);
  const opponents = [$("cmp-opp-1").value, $("cmp-opp-2").value, $("cmp-opp-3").value].map(findBot);
  const n = Math.max(1, Math.min(40, Number($("cmp-seeds").value) || 8));
  const seeds = Array.from({ length: n }, (_, i) => `compare-${i + 1}`);
  const r = compareVersions(botX, botY, opponents, seeds);
  const verdict =
    r.diff > 0 ? `${r.y.name} is the stronger version (+${r.diff})`
    : r.diff < 0 ? `${r.x.name} still leads (${r.diff} for ${r.y.name})`
    : "Dead even — the change moved nothing";
  $("cmp-summary").innerHTML = `
    <div class="version-card" style="border-top-color:${esc(botX.color)}">
      <div class="seat-tag">Version X</div><div class="bot-name" style="color:${esc(botX.color)}">${esc(r.x.name)}</div>
      <div class="total">${r.x.total}</div><div class="hint">total score · ${r.x.wins} duel wins</div></div>
    <div class="diff-card"><div class="hint">same opponents, same ${n} seeds</div>
      <div class="diff ${r.diff >= 0 ? "pos" : "neg"}">${r.diff >= 0 ? "+" : ""}${r.diff}</div>
      <div>${esc(verdict)}</div></div>
    <div class="version-card" style="border-top-color:${esc(botY.color)}">
      <div class="seat-tag">Version Y</div><div class="bot-name" style="color:${esc(botY.color)}">${esc(r.y.name)}</div>
      <div class="total">${r.y.total}</div><div class="hint">total score · ${r.y.wins} duel wins</div></div>`;
  const maxScore = Math.max(...r.perOpponent.flatMap((p) => [p.scoreX, p.scoreY]), 1);
  $("cmp-table").innerHTML = `
    <thead><tr><th>Opponent</th><th>${esc(r.x.name)} (X)</th><th>${esc(r.y.name)} (Y)</th><th>Diff Y−X</th><th style="text-align:left">X vs Y scoring</th></tr></thead>
    <tbody>${r.perOpponent.map((p) => `<tr>
      <td><b>${esc(p.opponent)}</b> <span class="hint">(${p.duels} duels)</span></td>
      <td>${p.scoreX}</td><td>${p.scoreY}</td>
      <td class="${p.diff >= 0 ? "pos" : "neg"}">${p.diff >= 0 ? "+" : ""}${p.diff}</td>
      <td style="text-align:left;min-width:260px">
        <div class="bar-row"><span>X ${p.scoreX}</span><div class="bar-track"><div class="bar-fill" style="width:${(p.scoreX / maxScore) * 100}%;background:${esc(botX.color)}"></div></div><span></span></div>
        <div class="bar-row"><span>Y ${p.scoreY}</span><div class="bar-track"><div class="bar-fill" style="width:${(p.scoreY / maxScore) * 100}%;background:${esc(botY.color)}"></div></div><span></span></div>
      </td></tr>`).join("")}</tbody>`;
  const shown = r.changed.slice(0, 40);
  $("cmp-changed-note").textContent =
    `${r.changed.length} individual orders changed winner or profit between versions` +
    (r.changed.length > shown.length ? `; showing the ${shown.length} biggest swings.` : ".");
  $("cmp-changed").innerHTML = `
    <thead><tr><th>Opponent</th><th>Seed</th><th>Leg · order</th><th>Size</th><th>Ceiling</th>
    <th>${esc(r.x.name)} (X)</th><th>${esc(r.y.name)} (Y)</th><th>Δ profit</th></tr></thead>
    <tbody>${shown.map((c) => `<tr>
      <td>${esc(c.opponent)}</td><td class="mono">${esc(c.seed)}</td><td>${c.leg} · ${c.order}</td>
      <td>${c.size}</td><td>${c.ceiling}</td><td>${esc(c.x)}</td><td>${esc(c.y)}</td>
      <td class="${c.delta >= 0 ? "pos" : "neg"}">${c.delta >= 0 ? "+" : ""}${c.delta}</td></tr>`).join("")}</tbody>`;
}
$("cmp-run").addEventListener("click", runCompare);

// ---------------------------------------------------------------------------
// Developer: custom bot + JSON export/import
// ---------------------------------------------------------------------------
function readCustom() {
  custom = customBot({
    margin: Number($("custom-margin").value),
    reserve: Number($("custom-reserve").value),
    endgame: Number($("custom-endgame").value),
  });
  $("custom-margin-out").textContent = $("custom-margin").value;
  $("custom-reserve-out").textContent = $("custom-reserve").value;
  $("custom-endgame-out").textContent = $("custom-endgame").value;
  $("custom-note").textContent = `${custom.name}: ${custom.tagline} It now appears in every bot picker.`;
  fillAllPickers();
  return custom;
}
for (const id of ["custom-margin", "custom-reserve", "custom-endgame"]) $(id).addEventListener("input", readCustom);
$("custom-use").addEventListener("click", () => {
  readCustom();
  $("arena-b").value = custom.id;
  showScreen("arena");
  newArenaDuel(0);
});
$("custom-compare").addEventListener("click", () => {
  readCustom();
  $("cmp-x").value = "taktik";
  $("cmp-y").value = custom.id;
  showScreen("compare");
  runCompare();
});

$("log-export").addEventListener("click", () => {
  $("log-json").value = JSON.stringify(arena.log, null, 2);
  $("log-note").textContent = `Exported seed “${arena.log.seed}”, log #${shortHash(arena.log)} (${arena.log.hash}).`;
});
$("log-download").addEventListener("click", () => {
  if (!$("log-json").value) $("log-export").click();
  const blob = new Blob([$("log-json").value], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `botarena-duel-${arena.log.seed}-${shortHash(arena.log)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
function importLogText(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch (err) {
    $("log-note").textContent = `Import failed: not valid JSON (${err.message}).`;
    return;
  }
  const { ok, errors } = validateDuelLog(log);
  if (!ok) {
    $("log-note").textContent = `Import refused: ${errors.join("; ")}.`;
    return;
  }
  $("log-note").textContent = `Imported seed “${log.seed}”, log #${shortHash(log)} — hash verified. Opening replay…`;
  $("replay-seed").value = log.seed;
  showScreen("replay");
  loadReplay(log, 60);
}
$("log-import").addEventListener("click", () => importLogText($("log-json").value));
$("log-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (file) importLogText(await file.text());
});

// ---------------------------------------------------------------------------
// Boot (URL parameters let a screenshot or a shared link open an exact state:
// ?screen=replay&seed=final-42&a=taktik&b=sprint&step=37)
// ---------------------------------------------------------------------------
fillAllPickers();
const params = new URLSearchParams(location.search);
if (params.get("a")) { $("arena-a").value = params.get("a"); $("replay-a").value = params.get("a"); }
if (params.get("b")) { $("arena-b").value = params.get("b"); $("replay-b").value = params.get("b"); }
if (params.get("seed")) { $("arena-seed").value = params.get("seed"); $("replay-seed").value = params.get("seed"); }
if (params.get("x")) $("cmp-x").value = params.get("x");
if (params.get("y")) $("cmp-y").value = params.get("y");
newArenaDuel(Math.max(0, Math.min(60, Number(params.get("step")) || 0)));
loadReplay(playDuel($("replay-seed").value, findBot($("replay-a").value), findBot($("replay-b").value)),
  Math.max(0, Math.min(60, Number(params.get("step")) || 0)));
runLeaderboard();
runCompare();
readCustom();
if (params.get("screen")) showScreen(params.get("screen"));
