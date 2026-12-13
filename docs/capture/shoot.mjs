// Captures du README : Edge headless + CDP, faux backend (mock.js) injecté avant le chargement.
// Usage, serveur lancé avec `npx vite --port 1440` :
//   node docs/capture/shoot.mjs docs/screenshots
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = process.argv[2];
const MOCK = readFileSync(new URL("./mock.js", import.meta.url), "utf8");
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9333;
mkdirSync(OUT, { recursive: true });

const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), "hx-shot-profile")}`, "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets;
for (let i = 0; i < 50 && !targets; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(200); }
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const i = ++id;
  pending.set(i, (m) => (m.error ? rej(new Error(method + ": " + m.error.message)) : res(m.result)));
  ws.send(JSON.stringify({ id: i, method, params }));
});
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1320, height: 840, deviceScaleFactor: 1, mobile: false });

// Minecraft a quitté l'app : on masque ce qui en reste dans l'interface au moment de la capture.
const HIDE_MC = `document.querySelectorAll("button,[role=tab]").forEach(b => { if (b.textContent.trim().startsWith("Minecraft")) b.remove(); });
{ const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) n.nodeValue = n.nodeValue.replace(/Minecraft, /g, "").replace(/ (ou une|or an) instance/g, ""); }`;
const nav = (i) => `document.querySelectorAll("aside nav button")[${i}].click()`;

for (const lang of ["fr", "en"]) {
  const script = await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__SHOT_LANG=${JSON.stringify(lang)};\n${MOCK}` });
  await send("Page.navigate", { url: "http://localhost:1440/" });
  await sleep(3500);
  const suffix = lang === "fr" ? "" : "-en";
  const shot = async (name) => {
    await evaluate(HIDE_MC);
    await evaluate(`document.querySelector("main").scrollTo(0,0)`);
    await sleep(300);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(OUT, `${name}${suffix}.png`), Buffer.from(data, "base64"));
    console.log("saved", name + suffix);
  };
  // Un rechargement HMR pendant l'attente ramène l'app à la Bibliothèque : on recommence l'étape.
  const stage = async (name, idx, wait, before = async () => {}) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const origin = await evaluate("performance.timeOrigin");
      await evaluate(nav(idx));
      await sleep(1500);
      await before();
      await sleep(wait);
      const same = (await evaluate("performance.timeOrigin")) === origin;
      const active = await evaluate(`document.querySelectorAll("aside nav button")[${idx}].getAttribute("aria-current")`);
      if (same && active === "page") return shot(name);
      await sleep(2500);
    }
    throw new Error(`capture ${name} instable`);
  };
  const ask = async () => {
    await evaluate(`document.querySelector("textarea").focus()`);
    await send("Input.insertText", { text: lang === "fr" ? "Comment gagner des FPS dans Neon Drift ?" : "How can I get more FPS in Neon Drift?" });
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  };
  await stage("library", 0, 500);
  await stage("optimizer", 1, 0);
  await stage("specs", 3, 12000);
  await stage("assistant", 2, 2000, ask);
  console.log(lang, "body:", (await evaluate(`document.body.innerText.length`)));
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script.identifier });
}
ws.close();
edge.kill();
process.exit(0);
