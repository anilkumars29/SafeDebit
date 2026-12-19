// Click-through of the hero demo on real pages: node scripts/herotest.mjs <baseUrl> <screenshotDir>
// Uses the shared demo state, so don't run it during a live demo. Sends no real alerts.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const [base, out] = process.argv.slice(2);
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]; }));
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const ym = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
const KEY = `hero_demo@${ym}`;
const state = async () => (await sb.from("sim_state").select("*").eq("id", 1).single()).data;
if ((await state()).real_alerts) throw new Error("Send real alerts is On; not touching the demo");
const port = 9500 + Math.floor(Math.random() * 300);
const proc = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", `--remote-debugging-port=${port}`, "--disable-gpu", "--autoplay-policy=no-user-gesture-required", `--user-data-dir=${process.env.TEMP}/sd-hero-${port}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page(url, w, h, mobile) {
  let t;
  for (let i = 0; i < 50 && !t; i++) try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(); } catch { await sleep(200); }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0; const p = new Map(); const errors = [];
  ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); p.get(d.id)?.(d); });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; p.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__a=[];{const P=AudioBufferSourceNode.prototype;for(const k of ["start","stop"]){const f=P[k];P[k]=function(...x){if((this.buffer?.duration??0)>2)window.__a.push(k);return f.apply(this,x)}}}` });
  await send("Page.navigate", { url });
  const js = async (e) => (await send("Runtime.evaluate", { expression: `(()=>{${e}})()`, returnByValue: true, userGesture: true })).result?.result?.value;
  const until = async (f) => { for (let i = 0; i < 75; i++) { if (await f()) return true; await sleep(200); } return false; };
  const text = async () => (await js("return document.body.innerText")) ?? "";
  return {
    js, errors, text, until, front: () => send("Page.bringToFront"),
    has: (s) => until(async () => (await text()).toLowerCase().includes(s.toLowerCase())),
    gone: (s) => until(async () => !(await text()).toLowerCase().includes(s.toLowerCase())),
    shot: async (n) => writeFileSync(`${out}/${n}.png`, Buffer.from((await send("Page.captureScreenshot", {})).result.data, "base64")),
    click: (s) => until(() => js(`const el=[...document.querySelectorAll("button")].find(e=>e.textContent.trim().includes(${JSON.stringify(s)})&&!e.disabled); if(!el) return false; el.click(); return true;`)),
    disabled: (s) => js(`return [...document.querySelectorAll("button")].find(e=>e.textContent.includes(${JSON.stringify(s)}))?.disabled`),
  };
}
let fails = 0;
const check = (n, v) => { if (!v) fails++; console.log(v ? "PASS" : "FAIL", n); };
const NEXT = "Next moment";
try {
  await sb.from("sim_state").update({ scenario_id: KEY, sim_date: `${ym}-20`, safedebit_on: true, decision_mode: "ask", forecaster: "ai" }).eq("id", 1);
  await sb.from("alert_log").insert({ alert_key: `${KEY}|herotest|push`, channel: "push", status: "sent" });
  const ph = await page(`${base}/app`, 390, 844, true), pn = await page(`${base}/panel`, 1440, 1500, false);
  check("pages load", (await ph.has("Priya")) && (await pn.has("Main demo")));
  check("restart: day 1", (await pn.click("Restart story")) && (await pn.until(async () => (await state()).sim_date === `${ym}-01`)));
  check("restart clears the sent-alert log", await pn.until(async () => (await sb.from("alert_log").select("id").like("alert_key", `${KEY}|%`)).data.length === 0));
  check("badges 1-8 (8 twice)", (await pn.until(async () => (await pn.js(`return [...document.querySelectorAll("button[title] > span.rounded-full[title]")].map(e=>e.textContent+":"+e.parentElement.firstChild.textContent).join()`)) === "1:1,2:2,3:5,4:6,5:7,6:9,7:14,8:15,8:20")));
  check("1 phone asks about rent", await ph.has("Is this your rent?"));
  await ph.shot("hero-1"); await pn.shot("hero-panel-1");
  check("1 panel waits, Next moment disabled", (await pn.has("Waiting for the phone…")) && (await pn.disabled(NEXT)));
  await ph.front(); // a background tab is not allowed to start audio
  check("voice on", await ph.click("Turn on voice alerts"));
  check("voice line starts", await ph.until(async () => (await ph.js("return window.__a")).includes("start")));
  check("1 tap Yes", await ph.click("Yes"));
  check("2 bridge offer", (await pn.click(NEXT)) && (await ph.has("Key Fact Statement")) && (await ph.has("₹8,549")));
  check("2 moving on cuts the old voice line", await ph.until(async () => (await ph.js("return window.__a")).includes("stop")));
  await ph.shot("hero-2");
  check("2 tap Accept", await ph.click("Accept"));
  check("3 EMI toast", (await pn.click(NEXT)) && (await ph.has("₹4,000 from your reserve and ₹4,500 by the Postpaid bridge")));
  await ph.shot("hero-3");
  check("3 phone shows no card from a later day", !/safe emi check|waiting for you/i.test(await ph.text()));
  check("4 rent goes through", (await pn.click(NEXT)) && (await pn.has("rent to Lakshmamma K went through")));
  check("4 Rules: rent fails", (await pn.click("Rules")) && (await pn.has("rent transfer FAILED")));
  await pn.shot("hero-panel-4-rules");
  check("4 AI: rent back", (await pn.click("AI")) && (await pn.has("rent to Lakshmamma K went through")));
  check("5 bridge repaid, reserve refilled", (await pn.click(NEXT)) && (await pn.has("repaid from your income")) && (await ph.has("₹16,435")));
  check("6 phone EMI unsafe", (await pn.click(NEXT)) && (await ph.has("Safe EMI check")) && (await ph.has("asked ₹8,900")));
  await ph.shot("hero-6");
  check("6 tap Cancel", await ph.click("Cancel"));
  check("7 heads-up", (await pn.click(NEXT)) && (await ph.has("times your usual pace")));
  await ph.shot("hero-7");
  check("8 SIP toast", (await pn.click(NEXT)) && (await ph.has("₹3,000 SIP")));
  check("8 insurance toast", (await pn.click(NEXT)) && (await ph.has("₹2,400 insurance premium")));
  check("month end ON", (await pn.click(NEXT)) && (await pn.has("0 AutoPays failed, 0 rent transfers failed, ₹0 in bounce charges, 1 of 1 bridge repaid on time")));
  check("Next moment disabled at the end", await pn.until(() => pn.disabled(NEXT)));
  await pn.shot("hero-panel-on");
  check("month end OFF", (await pn.click("SafeDebit OFF")) && (await pn.has("3 AutoPays failed, 1 rent transfer failed, ₹2,000 in bounce charges")));
  await pn.shot("hero-panel-off");
  check("back ON", (await pn.click("SafeDebit ON")) && (await pn.has("0 AutoPays failed")));
  await pn.click("Auto-accept"); await pn.until(async () => (await state()).decision_mode === "auto");
  const before = await state();
  await pn.click("Restart story"); await pn.until(async () => (await state()).sim_date === `${ym}-01`);
  const after = await state();
  check("restart keeps the switches", ["safedebit_on", "decision_mode", "forecaster", "real_alerts"].every((k) => before[k] === after[k]));
  check("restart clears decisions", (await sb.from("sim_decisions").select("id").eq("scenario_key", KEY)).data.length === 0);
  check("no browser errors", ph.errors.length + pn.errors.length === 0); console.log(...ph.errors, ...pn.errors);
  check("no 'Voice unavailable'", !(await ph.text()).includes("Voice unavailable"));
} finally {
  await sb.from("sim_decisions").delete().eq("scenario_key", KEY);
  await sb.from("alert_log").delete().like("alert_key", `${KEY}|%`);
  await sb.from("sim_state").update({ scenario_id: KEY, sim_date: `${ym}-01`, safedebit_on: true, decision_mode: "ask", forecaster: "ai", real_alerts: false }).eq("id", 1);
  const s = await state();
  console.log("left at:", s.scenario_id, s.sim_date, "on", s.safedebit_on, s.decision_mode, s.forecaster, "real alerts", s.real_alerts);
  proc.kill();
}
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
