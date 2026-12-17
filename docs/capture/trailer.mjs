// Trailer : vraie interface + faux backend (mock.js), souris et caméra animées, enregistré via CDP screencast.
// Usage, serveur lancé avec `npx vite --port 1440` :  node docs/capture/trailer.mjs <dossier-sortie>
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = process.argv[2];
const FRAMES = join(OUT, "frames");
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9334;
const W = 1920, H = 1080;

// Jeux de la vitrine : jaquettes officielles du CDN Steam.
const GAMES = [["Counter-Strike 2", 730, 9120, 0], ["s&box", 590830, 1340, 1], ["BeamNG.drive", 284160, 4410, 2], ["Bodycam", 2406770, 820, 4], ["Enlisted", 2051620, 2260, 6]];
let MOCK = readFileSync(new URL("./mock.js", import.meta.url), "utf8");
MOCK = MOCK.replace(/const games = G\.map[\s\S]*?\}\)\);/, `const games = ${JSON.stringify(GAMES)}.map(([name, app, mins, days]) => ({
    id: "steam:" + app, name, store: "steam", installDir: "D:\\\\SteamLibrary\\\\" + name, launchUri: "steam://rungameid/" + app,
    art: { cover: ["https://cdn.cloudflare.steamstatic.com/steam/apps/" + app + "/library_600x900.jpg"], hero: ["https://cdn.cloudflare.steamstatic.com/steam/apps/" + app + "/library_hero.jpg"], logo: [] },
    playtimeMinutes: mins, lastPlayed: now - days * 86400 }));`);
MOCK = MOCK.replace("    scan_games: () => games,", `    scan_games: () => games,
    launch_game: () => delay([], 300), game_size: () => 38e9,
    updates_list: () => delay({ winget: true, packages: [
      ["Discord", "Discord.Discord", "1.0.9180", "1.0.9195", "winget"], ["OBS Studio", "OBSProject.OBSStudio", "31.0.2", "31.1.0", "winget"],
      ["Steam", "Valve.Steam", "2.10.91", "2.10.92", "winget"], ["VLC media player", "VideoLAN.VLC", "3.0.20", "3.0.21", "winget"],
      ["7-Zip", "7zip.7zip", "24.08", "24.09", "winget"], ["Google Chrome", "Google.Chrome", "131.0", "132.0", "winget"],
    ].map(([name, id, version, available, source]) => ({ name, id, version, available, source })) }, 600),
    browser_list: () => [{ id: "brave", name: "Brave", installed: true, running: true, processCount: 14, ramBytes: 4.8e9, cacheBytes: 1.3e9, supportsPolicies: true, memorySaver: false, backgroundOff: false, preloadOff: false }],
    updates_upgrade: () => delay(null, 700), saves_scan: () => ({ games: [], defaultDest: "" }),`);
if (!MOCK.includes("updates_list")) throw new Error("mock non patché");

// Metteur en scène, exécuté dans la page : souris, caméra, frappe, titres.
const DIRECTOR = String.raw`
window.__dir = (() => {
  const W = 1920, H = 1080;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const root = document.getElementById("root");
  window.__ev = [];
  const ev = (k) => window.__ev.push([k, Date.now() / 1000]);
  const css = document.createElement("style");
  css.textContent = ${"`"}
    #root { transform-origin: 0 0; will-change: transform; overflow: hidden; }
    #cursor { position: fixed; left: 0; top: 0; z-index: 99999; pointer-events: none; will-change: transform, filter; }
    .ripple { position: fixed; z-index: 99998; width: 18px; height: 18px; margin: -9px; border-radius: 50%; border: 2px solid #a78bfa; pointer-events: none; animation: rip .6s ease-out forwards; }
    @keyframes rip { to { transform: scale(4.5); opacity: 0; border-color: #22d3ee; } }
    #desk { position: fixed; inset: 0; z-index: -1; background: url(/__trailer_wall.jpg) center/cover; }
    #taskbar { position: fixed; left: 0; right: 0; bottom: 0; height: 48px; z-index: 99990; display: flex; align-items: center; justify-content: center; gap: 4px; background: rgba(32,32,32,.72); backdrop-filter: blur(30px) saturate(1.8); border-top: 1px solid rgba(255,255,255,.08); transition: transform .6s cubic-bezier(.22,1,.36,1); font: 12px "Segoe UI Variable", "Segoe UI", sans-serif; color: #fff; }
    #taskbar .ic { width: 40px; height: 40px; border-radius: 6px; display: grid; place-items: center; }
    #taskbar .ic:hover { background: rgba(255,255,255,.08); }
    #taskbar .search { width: 180px; height: 32px; border-radius: 16px; background: rgba(255,255,255,.07); display: flex; align-items: center; gap: 8px; padding: 0 12px; color: #aaa; margin: 0 6px; }
    #tray { position: absolute; right: 14px; top: 0; height: 48px; display: flex; align-items: center; gap: 14px; text-align: right; line-height: 1.25; }
    #hxicon.run::after { content: ""; position: absolute; bottom: 2px; left: 50%; width: 16px; height: 3px; margin-left: -8px; border-radius: 2px; background: #60cdff; }
    #win { position: fixed; z-index: 0; pointer-events: none; border-radius: 8px; box-shadow: 0 30px 80px rgba(0,0,0,.6); }
    #title { position: fixed; inset: 0; z-index: 99995; display: grid; place-items: center; pointer-events: none; opacity: 0; transition: opacity .8s; background: radial-gradient(circle at 50% 50%, rgba(10,6,24,.85), rgba(0,0,0,.95)); }
    #title div { font-family: Doto, monospace; font-weight: 900; color: #fff; text-align: center; letter-spacing: .08em; text-shadow: 0 0 40px #8b5cf6, 0 0 90px #22d3ee80; }
    .pop { animation: pop 1.1s cubic-bezier(.22,1,.36,1) both; }
    @keyframes pop { from { opacity: 0; transform: scale(1.35); filter: blur(18px); letter-spacing: .45em; } }
    #cap { position: fixed; left: 60px; bottom: 60px; z-index: 99994; pointer-events: none; padding: 18px 28px; border-radius: 22px; background: rgba(20,16,36,.55); backdrop-filter: blur(24px) saturate(1.6); border: 1px solid rgba(255,255,255,.16); box-shadow: 0 20px 60px -20px #8b5cf6; opacity: 0; transform: translateX(-40px); filter: blur(10px); transition: all .7s cubic-bezier(.22,1,.36,1); }
    #cap.in { opacity: 1; transform: none; filter: none; }
    #cap b { display: block; font: 900 40px Doto, monospace; color: #fff; letter-spacing: .06em; text-shadow: 0 0 24px #8b5cf6; }
    #cap span { display: block; margin-top: 6px; font: 500 20px Inter, sans-serif; color: #c4b5fd; }
  ${"`"};
  document.head.append(css);
  const mk = (id, html = "") => { const e = document.createElement("div"); e.id = id; e.innerHTML = html; document.body.append(e); return e; };
  mk("desk");
  const win11 = '<svg width="22" height="22" viewBox="0 0 24 24"><path fill="#4cc2ff" d="M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z"/></svg>';
  const app = (c, letter) => '<div class="ic"><div style="width:26px;height:26px;border-radius:6px;background:' + c + ';display:grid;place-items:center;font:700 13px Segoe UI;color:#fff">' + letter + '</div></div>';
  const taskbar = mk("taskbar", '<div class="ic">' + win11 + '</div><div class="search">⌕ Rechercher</div>'
    + app("linear-gradient(135deg,#ffb900,#ff8c00)", "▤") + app("linear-gradient(135deg,#0078d4,#00bcf2)", "e") + app("#171a21", "S") + app("#5865f2", "D")
    + '<div class="ic" id="hxicon" style="position:relative"><div style="width:28px;height:28px;border-radius:7px;background:linear-gradient(135deg,#8b5cf6,#22d3ee);display:grid;place-items:center;font:900 15px Doto,monospace;color:#fff;box-shadow:0 0 14px #8b5cf6">X</div></div>'
    + '<div id="tray"><span>FRA</span><span>⌃ ◔ ⏻</span><span>' + new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) + '<br>' + new Date().toLocaleDateString("fr-FR") + '</span></div>');
  const title = mk("title");
  const cap = mk("cap");
  const cur = mk("cursor", '<svg width="30" height="36" viewBox="0 0 24 28"><path d="M3 2 L3 22 L8.5 17 L12 25.5 L15.3 24 L11.8 15.8 L19 15.6 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>');

  // Caméra et souris : un seul ressort amorti par image, la caméra suit la souris avec retard.
  const C = { s: 1, x: W / 2, y: H / 2, ts: 1, tx: W / 2, ty: H / 2, follow: 0, win: 0, twin: 0 };
  const M = { x: W / 2, y: H + 80, fx: W / 2, fy: H + 80, t0: 0, dur: 1, sx: 0, sy: 0, press: 0, tpress: 0, lift: 0, tlift: 0 };
  const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const view = () => {
    // Fenêtre : 0 = minuscule dans la barre des tâches, 0.72 = fenêtre ouverte, 1 = plein écran.
    const ws = C.win, s = C.s * ws;
    const ox = (W - W * ws) / 2 + (1 - Math.min(1, ws / .72)) * 0, oy = (H - 48 - H * ws) / 2;
    const clamp = (v, size) => (C.s <= 1 ? v : Math.min(0, Math.max(size - size * C.s, v)));
    const tx = ws < 1 ? ox : clamp(W / 2 - C.x * C.s, W), ty = ws < 1 ? Math.max(0, oy) : clamp(H / 2 - C.y * C.s, H);
    return { s, tx, ty };
  };
  const toScreen = (x, y) => { const v = view(); return [v.tx + x * v.s, v.ty + y * v.s]; };
  const toApp = (sx, sy) => { const v = view(); return [(sx - v.tx) / v.s, (sy - v.ty) / v.s]; };
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(50, now - last) / 1000; last = now;
    const k = 1 - Math.exp(-dt * 5.5);
    const p = Math.min(1, (now - M.t0) / M.dur), e = ease(p);
    M.x = M.sx + (M.fx - M.sx) * e; M.y = M.sy + (M.fy - M.sy) * e;
    if (C.follow) { C.tx = C.tx + (M.x - C.tx) * C.follow; C.ty = C.ty + (M.y - C.ty) * C.follow; }
    C.s += (C.ts - C.s) * k; C.x += (C.tx - C.x) * k; C.y += (C.ty - C.y) * k; C.win += (C.twin - C.win) * (1 - Math.exp(-dt * 7));
    M.press += (M.tpress - M.press) * (1 - Math.exp(-dt * 30)); M.lift += (M.tlift - M.lift) * (1 - Math.exp(-dt * 8));
    const v = view();
    root.style.transform = "translate(" + v.tx + "px," + v.ty + "px) scale(" + v.s + ")";
    root.style.borderRadius = C.win < .999 ? "10px" : "0";
    root.style.boxShadow = C.win < .999 ? "0 40px 120px rgba(0,0,0,.7)" : "none";
    const [sx, sy] = M.screen ? [M.x, M.y] : toScreen(M.x, M.y);
    const sc = 1 - .22 * M.press + .7 * M.lift;
    cur.style.transform = "translate(" + sx + "px," + sy + "px) perspective(300px) rotateX(" + (14 * M.press + 26 * M.lift) + "deg) rotateY(" + (-16 * M.lift) + "deg) scale(" + sc + ")";
    cur.style.filter = "drop-shadow(" + (2 + 18 * M.lift) + "px " + (3 + 26 * M.lift - 2 * M.press) + "px " + (4 + 20 * M.lift - 3 * M.press) + "px rgba(0,0,0," + (.5 - .15 * M.press) + "))";
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const el = (q, text) => {
    if (typeof q !== "string") return q;
    const list = [...document.querySelectorAll(q)];
    return text ? list.find((e) => e.textContent.trim().includes(text)) : list[0];
  };
  const appCenter = (e) => { const r = e.getBoundingClientRect(); return toApp(r.left + r.width / 2, r.top + r.height / 2); };
  const api = {
    sleep, ev, C, M,
    async moveXY(x, y, ms = 900) { M.sx = M.x; M.sy = M.y; M.fx = x; M.fy = y; M.t0 = performance.now(); M.dur = ms; await sleep(ms + 60); },
    async move(q, text, ms = 900) { const e = el(q, text); if (!e) throw new Error("introuvable " + q + " " + text); const [x, y] = appCenter(e); await api.moveXY(x, y, ms); return e; },
    async press(e) {
      M.tpress = 1; ev("click"); await sleep(110);
      const [sx, sy] = M.screen ? [M.x, M.y] : toScreen(M.x, M.y);
      const r = document.createElement("div"); r.className = "ripple"; r.style.left = sx + "px"; r.style.top = sy + "px"; document.body.append(r); setTimeout(() => r.remove(), 700);
      if (e) e.click(); await sleep(90); M.tpress = 0; await sleep(160);
    },
    async click(q, text, ms) { const e = await api.move(q, text, ms); await api.press(e); return e; },
    // Zoom : échelle cible ; la caméra suit ensuite la souris (follow 0..1 = douceur du suivi).
    async zoom(scale, follow = .06, ms = 900, focus) { if (focus) { const [x, y] = appCenter(el(focus)); C.tx = x; C.ty = y; } C.ts = scale; C.follow = follow; ev("whoosh"); await sleep(ms); },
    async unzoom(ms = 800) { C.ts = 1; C.follow = 0; C.tx = W / 2; C.ty = H / 2; ev("whoosh"); await sleep(ms); },
    async type(text, perChar = 45) {
      const ta = document.querySelector("textarea"); ta.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      for (const ch of text) { set.call(ta, ta.value + ch); ta.dispatchEvent(new Event("input", { bubbles: true })); ev("key"); await sleep(perChar + Math.random() * 30); }
    },
    async enter() { document.querySelector("textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); },
    async card(html, size, ms = 2200) { title.innerHTML = '<div class="pop" style="font-size:' + size + 'px">' + html + "</div>"; title.style.opacity = 1; ev("title"); await sleep(ms); title.style.opacity = 0; await sleep(800); },
    async caption(text, sub) { cap.classList.remove("in"); await sleep(250); cap.innerHTML = "<b>" + text + "</b>" + (sub ? "<span>" + sub + "</span>" : ""); void cap.offsetWidth; cap.classList.add("in"); ev("title"); },
    hideCaption() { cap.classList.remove("in"); },
    taskbar, title, cur, root, el, toScreen,
  };
  return api;
})();`;

const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), "hx-trailer-profile")}`, "--hide-scrollbars", "--force-device-scale-factor=1", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
const frames = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === "Page.screencastFrame") {
    const f = join(FRAMES, `${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(f, Buffer.from(m.params.data, "base64"));
    frames.push([f, m.params.metadata.timestamp]);
    ws.send(JSON.stringify({ id: ++id, method: "Page.screencastFrameAck", params: { sessionId: m.params.sessionId } }));
  }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const i = ++id;
  pending.set(i, (m) => (m.error ? rej(new Error(method + ": " + m.error.message)) : res(m.result)));
  ws.send(JSON.stringify({ id: i, method, params }));
});
const run = async (code) => {
  const r = await send("Runtime.evaluate", { expression: `(async () => { const d = window.__dir; ${code} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__SHOT_LANG="fr";localStorage.setItem("motion","full");localStorage.setItem("aiMode","classic");localStorage.setItem("sfxEnabled","0");\n${MOCK}` });
await send("Page.navigate", { url: "http://localhost:1440/" });
await sleep(5000);
{ const r = await send("Runtime.evaluate", { expression: DIRECTOR }); if (r.exceptionDetails) throw new Error("director: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)); }
// (intro gérée par la caméra)
if (0) await run(`d.root.style.transition = "none"; d.root.style.transformOrigin = "${W / 2 + 165}px ${H - 37}px"; d.root.style.transform = "scale(.02)"; d.root.style.opacity = 0; d.root.style.borderRadius = "40px"; d.root.style.overflow = "hidden";`);
await sleep(500);
await send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: W, maxHeight: H, everyNthFrame: 1 });

const nav = (i) => `document.querySelectorAll("aside nav button")[${i}]`;
// 1. Titre puis bureau Windows : la souris ouvre Horizon X, la fenêtre s'ouvre puis passe en plein écran.
await run(`d.C.win = d.C.twin = 0.001; await d.card("HORIZON X", 150, 2000); await d.card("Votre PC. Vos jeux. Votre IA.", 60, 1700);`);
await run(`d.M.screen = true; d.M.x = d.M.sx = d.M.fx = 1300; d.M.y = d.M.sy = d.M.fy = 700; await d.sleep(300);
  const ic = document.getElementById("hxicon").getBoundingClientRect();
  await d.moveXY(ic.left + ic.width / 2, ic.top + ic.height / 2, 1300); await d.press(); document.getElementById("hxicon").classList.add("run");
  d.C.twin = 0.72; await d.sleep(1300);
  const max = document.querySelector("header button[aria-label='Agrandir'], [data-tauri-drag-region] button:nth-last-child(2)") ?? [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Agrandir");
  const r = max.getBoundingClientRect(); await d.moveXY(r.left + r.width / 2, r.top + r.height / 2, 1000); await d.press();
  d.C.twin = 1; d.taskbar.style.transform = "translateY(60px)"; await d.sleep(900);
  const [ax, ay] = [d.M.x, d.M.y]; d.M.screen = false; d.M.x = d.M.sx = d.M.fx = ax; d.M.y = d.M.sy = d.M.fy = ay; await d.sleep(200);`);
// 2. Bibliothèque : la caméra zoome légèrement et suit la souris d'un jeu à l'autre.
await run(`d.caption("BIBLIOTHÈQUE", "Steam, Epic, Roblox et vos jeux du Bureau");
  const cards = [...document.querySelectorAll("main button[aria-label^='Voir']")];
  await d.move(cards[0], null, 900); await d.zoom(1.7, .05, 300);
  for (const c of cards) { await d.move(c, null, 750); await d.sleep(300); }
  await d.unzoom(700);`);
// 3. Optimiseur : catégories, activation de réglages, Réseau.
await run(`d.caption("OPTIMISEUR PC", "Réglages Windows réversibles en un clic");
  await d.click(${nav(1)}, null, 800); await d.sleep(700);
  await d.zoom(1.55, .05, 200);
  for (const c of ["Performances", "Confidentialité", "Nettoyage"]) {
    await d.click("main button", c, 650); await d.sleep(500);
    const sw = [...document.querySelectorAll("main [role=switch][aria-checked=false]")].slice(0, 2);
    for (const s of sw) { await d.click(s, null, 500); await d.sleep(250); }
  }
  await d.click("main button", "Réseau", 650); await d.sleep(700);
  await d.unzoom(700);
  document.querySelector("main").scrollTo({ top: 99999, behavior: "smooth" }); await d.moveXY(1100, 800, 900); await d.sleep(1200);
  document.querySelector("main").scrollTo({ top: 0, behavior: "smooth" }); await d.sleep(500);`);
// 4. Assistant : chaque mode, zoom lisible centré sur la conversation et la saisie.
const ask = (mode, text) => `await d.click("main button", "${mode}", 650); await d.sleep(500);
  await d.click("textarea", null, 600);
  await d.zoom(1.45, 0, 700, "textarea");
  await d.type(${JSON.stringify(text)}); await d.sleep(250); await d.enter(); await d.sleep(400);
  d.C.ty -= 260; await d.sleep(1600);
  await d.unzoom(700);`;
await run(`d.caption("ASSISTANT IA", "Classique · Jeu · Minecraft");
  await d.click(${nav(2)}, null, 800); await d.sleep(800); ${ask("Classique", "Nettoie mon PC")}`);
await run(ask("Jeu", "Optimise mon jeu, j'ai des chutes de FPS"));
await run(ask("Minecraft", "Génère un modpack pour une survie tranquille entre potes"));
// 5. Specs.
await run(`d.caption("SPECS MATÉRIELLES", "Monitoring et goulot d'étranglement");
  await d.click(${nav(3)}, null, 800); await d.sleep(1600);
  await d.move("main section", null, 800); await d.zoom(1.5, .05, 1600);
  await d.moveXY(1400, 600, 1200); await d.unzoom(700);
  document.querySelector("main").scrollTo({ top: 99999, behavior: "smooth" }); await d.moveXY(1000, 700, 900); await d.sleep(1200);
  document.querySelector("main").scrollTo({ top: 0, behavior: "smooth" }); await d.sleep(500);`);
// 6. Mises à jour.
await run(`d.caption("MISES À JOUR", "Tous vos logiciels en un clic");
  await d.click(${nav(4)}, null, 800); await d.sleep(1400);
  await d.zoom(1.5, .06, 200);
  await d.click("main input[aria-label='Tout sélectionner']", null, 800); await d.sleep(400);
  await d.click("main button", "Mettre à jour", 800); await d.sleep(700);
  await d.unzoom(700); await d.sleep(3000);`);
// 7. Retour Bibliothèque : la souris se soulève en 3D puis lance le jeu.
await run(`d.caption("ET C'EST PARTI", "Un clic, le jeu se lance");
  await d.click(${nav(0)}, null, 800); await d.sleep(1100);
  const play = [...document.querySelectorAll("main button")].find((b) => b.textContent.includes("Jouer"));
  await d.move(play, null, 900); await d.zoom(1.9, .08, 900);
  d.M.tlift = 1; await d.sleep(1000); d.M.tlift = 0; await d.sleep(180); await d.press(play); await d.sleep(1300);
  d.hideCaption(); d.ev("boom"); d.root.style.transition = "filter 1.4s, opacity 1.4s"; d.C.ts = 2.6; d.root.style.filter = "brightness(2.5) blur(8px)"; d.root.style.opacity = 0; d.cur.style.opacity = 0; await d.sleep(1600);
  await d.card("HORIZON X", 150, 2200); await d.card('Gratuit · open source<br><span style="font-size:34px">github.com/Sayan4448/horizon-x</span>', 60, 2600);`);
const events = (await send("Runtime.evaluate", { expression: "JSON.stringify(window.__ev)", returnByValue: true })).result.value;
await send("Page.stopScreencast");
await sleep(300);
ws.close();
edge.kill();

// Durée de chaque image = écart jusqu'à la suivante (le screencast n'émet que sur changement).
let list = "ffconcat version 1.0\n";
frames.forEach(([f, t], i) => {
  const next = frames[i + 1]?.[1] ?? t + 0.5;
  list += `file '${f.replaceAll("\\", "/")}'\nduration ${Math.max(next - t, 0.001).toFixed(4)}\n`;
});
list += `file '${frames.at(-1)[0].replaceAll("\\", "/")}'\n`;
const listFile = join(OUT, "frames.txt");
writeFileSync(listFile, list);
const t0 = frames[0][1];
const total = frames.at(-1)[1] - t0 + 0.5;
writeFileSync(join(OUT, "events.json"), JSON.stringify({ total, events: JSON.parse(events).map(([k, t]) => [k, +(t - t0).toFixed(3)]) }));
execFileSync("python", [fileURLToPath(new URL("./trailer_audio.py", import.meta.url)), join(OUT, "events.json"), join(OUT, "audio.wav")], { stdio: "inherit" });
const mp4 = join(OUT, "Horizon-X-trailer.mp4");
execFileSync(process.env.FFMPEG ?? "ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-i", join(OUT, "audio.wav"), "-c:a", "aac", "-strict", "-2", "-b:a", "192k", "-shortest", "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "slow", mp4], { stdio: "inherit" });
console.log("frames", frames.length, "->", mp4);
process.exit(0);
