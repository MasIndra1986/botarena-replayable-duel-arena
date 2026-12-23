// BotArena entrypoint (Node 22, standard library only).
//
// The app is the game/ folder beside this file: plain static files a desktop
// browser loads offline (game/index.html, style.css, engine.js, app.js — no
// library, no network request, no build step). This program hands it in: it
// copies game/ and screenshots/ to /output and writes /output/dossier.json
// with the vendored make.fun library, exactly as the kit requires.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Open the app itself by opening game/index.html in a browser.

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, type DossierCaps } from "./vendor/makefun-game.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}

// The grader reads /output as another user: copied files may arrive read-only
// (0444) from the repository mount, which is readable, but normalise modes
// anyway so every file is 0644 and every directory 0755.
function normaliseModes(dir: string): void {
  chmodSync(dir, 0o755);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) normaliseModes(path);
    else if (statSync(path).isFile()) chmodSync(path, 0o644);
  }
}
normaliseModes(join(out, "game"));
normaliseModes(join(out, "screenshots"));

// The scorer's caps: only text_max_bytes shapes the dossier bytes; the rest
// refuse an entry the scorer would refuse (more than 4 screenshots or one
// over 256 KiB; more than 993 entries in game/ or 48 MiB of game files).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

writeFileSync(join(out, "dossier.json"), buildDossier(out, caps));
chmodSync(join(out, "dossier.json"), 0o644);
console.log("BotArena: wrote game/, screenshots/ and dossier.json to " + out);
