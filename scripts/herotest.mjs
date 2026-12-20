// Click-through of the hero demo on real pages: node scripts/herotest.mjs <baseUrl> <screenshotDir>
// Never calls Sarvam: /api/tts is blocked in the browser. Voice checks are off unless you add --voice, which is
// for a LOCAL server started with scripts/block-sarvam.mjs. They test the ready-made clips and the device voice.
// Uses the shared demo state, so don't run it during a live demo. Sends no real alerts.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const [base, out, flag] = process.argv.slice(2);
const VOICE = flag === "--voice";
const tts = []; // live voice requests the phone tried to make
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
  ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.method === "Network.requestWillBeSent" && d.params.request.url.includes("/api/tts")) tts.push(decodeURIComponent(d.params.request.url.split("text=")[1])); if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); p.get(d.id)?.(d); });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; p.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send("Network.enable"); await send("Network.setBlockedURLs", { urls: ["*/api/tts*"], urlPatterns: [{ urlPattern: "*://*:*/api/tts*", block: true }] });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__a=[];{const P=AudioBufferSourceNode.prototype;for(const k of ["start","stop"]){const f=P[k];P[k]=function(...x){if((this.buffer?.duration??0)>2)window.__a.push(k);return f.apply(this,x)}}window.__s=[];const S=speechSynthesis.speak;speechSynthesis.speak=function(u){if(u.text.trim())window.__s.push(u.lang+": "+u.text);return S.call(this,u)}}` });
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
    // React inputs need the native setter
    type: (ph, v) => until(() => js(`const el=[...document.querySelectorAll("input")].filter(e=>e.placeholder.includes(${JSON.stringify(ph)})).at(-1); if(!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,${JSON.stringify(v)}); el.dispatchEvent(new Event("input",{bubbles:true})); return true;`)),
    submit: () => until(() => js(`const el=[...document.querySelectorAll("button[aria-label=Send]")].at(-1); if(!el||el.disabled) return false; el.click(); return true;`)),
    disabled: (s) => js(`return [...document.querySelectorAll("button")].find(e=>e.textContent.includes(${JSON.stringify(s)}))?.disabled`),
  };
}
let fails = 0;
const started = new Date().toISOString();
const check = (n, v) => { if (!v) fails++; console.log(v ? "PASS" : "FAIL", n); };
const NEXT = "Next moment";
try {
  await sb.from("sim_state").update({ scenario_id: KEY, sim_date: `${ym}-20`, safedebit_on: true, decision_mode: "ask", forecaster: "ai" }).eq("id", 1);
  await sb.from("alert_log").insert({ alert_key: `${KEY}|herotest|push`, channel: "push", status: "sent" });
  const ph = await page(`${base}/app`, 390, 844, true), pn = await page(`${base}/panel`, 1440, 1500, false);
  check("pages load", (await ph.has("Priya")) && (await pn.has("12. Priya")));
  check("restart: day 1", (await pn.click("Restart story")) && (await pn.until(async () => (await state()).sim_date === `${ym}-01`)));
  check("restart clears the sent-alert log", await pn.until(async () => (await sb.from("alert_log").select("id").like("alert_key", `${KEY}|%`)).data.length === 0));
  check("badges 1-10 (8 twice)", (await pn.until(async () => (await pn.js(`return [...document.querySelectorAll("button[title] > span.rounded-full[title]")].map(e=>e.textContent+":"+e.parentElement.firstChild.textContent).join()`)) === "1:1,2:2,3:5,4:6,5:7,6:9,7:14,8:15,8:20,9:21,10:22")));
  check("1 phone asks about rent", await ph.has("Is this your rent?"));
  const glows = (what) => ph.until(() => ph.js(`return [...document.querySelectorAll(".ai-glow")].some(e=>e.innerText.includes(${JSON.stringify(what)}))`));
  const chip = (p, what) => p.until(() => p.js(`return [...document.querySelectorAll(".ai-chip")].some(e=>e.innerText.replace(/\\s+/g," ").includes(${JSON.stringify(`AI ${what}`)}))`));
  check("1 AI badges and glow: rent and shortfall", (await chip(ph, "detected rent")) && (await chip(ph, "predicted a shortfall")) && (await glows("detected rent")));
  check("1 panel: AI strip lit, with the rent it found", (await pn.has("over 99% confident · found ₹12,000 rent")) && (await pn.until(() => pn.js(`return !!document.querySelector('[data-ai="lit"]')`))));
  await sleep(1300); await ph.shot("hero-1"); await pn.shot("hero-panel-1"); // after the glow
  check("1 Why? sheet", (await ph.click("detected rent")) && (await ph.has("over 99% sure this is a regular payment")) && (await ph.has("between the 3rd and 6th for 6 months")));
  await ph.shot("ai-why"); await ph.js(`document.querySelector("[aria-label=Close]").click()`); await ph.gone("What it looked at");
  check("1 panel waits, Next moment disabled", (await pn.has("Waiting for the phone…")) && (await pn.disabled(NEXT)));
  await ph.front(); // a background tab is not allowed to start audio
  if (VOICE) check("voice on", await ph.click("Turn on voice alerts"));
  if (VOICE) check("voice line starts", await ph.until(async () => (await ph.js("return window.__a")).includes("start")));
  check("1 tap Yes", await ph.click("Yes"));
  check("2 bridge offer", (await pn.click(NEXT)) && (await ph.has("Key Fact Statement")) && (await ph.has("₹8,549")));
  if (VOICE) check("2 moving on cuts the old voice line", await ph.until(async () => (await ph.js("return window.__a")).includes("stop")));
  check("2 AI predicted, rules decided", (await glows("predicted the shortfall")) && (await ph.has("Rule: bridge eligibility")) && (await pn.has("Day 2 · AI risk model")));
  await ph.shot("hero-2"); await pn.shot("hero-panel-2");
  check("2 tap Accept", await ph.click("Accept"));
  check("3 EMI toast", (await pn.click(NEXT)) && (await ph.has("₹4,000 from your reserve and ₹4,500 by the Postpaid bridge")));
  await ph.shot("hero-3");
  check("3 phone shows no card from a later day", !/afford check|waiting for you/i.test(await ph.text()));
  check("4 rent goes through", (await pn.click(NEXT)) && (await pn.has("rent to Lakshmamma K went through")));
  check("4 Rules: rent fails", (await pn.click("Rules")) && (await pn.has("rent transfer FAILED")));
  check("4 Rules: the AI strip is off", (await pn.has("AI off: rules only")) && (await pn.until(() => pn.js(`return !!document.querySelector('[data-ai="off"]') && !document.querySelector(".ai-chip")`))));
  await pn.shot("hero-panel-4-rules");
  check("4 AI: rent back", (await pn.click("AI")) && (await pn.has("rent to Lakshmamma K went through")));
  check("5 bridge repaid, reserve refilled", (await pn.click(NEXT)) && (await pn.has("repaid from your income")) && (await ph.has("₹16,435")));
  check("6 the phone opens the question by itself, the panel waits for it", (await pn.click(NEXT)) && (await ph.has("Ask me if you can afford it")) && (await pn.has("Waiting for Priya's question")) && (await pn.has("Can I buy a new phone on EMI of ₹8,900 a month?")));
  check("6 the answer isn't given away first", !/2,300|not safe/i.test(await ph.text()) && !/Safe EMI for you/i.test(await pn.text()));
  await ph.shot("hero-6-ask"); await pn.shot("hero-panel-6");
  const unsafe = async () => (await ph.has("Not safe")) && (await ph.has("Safe EMI: up to ₹2,300")) && (await ph.has("asked ₹8,900")) && (await ph.has("20% of income")) && (await ph.has("Rule: Afford Check maths"));
  const again = async () => (await ph.click("Ask something else")) && (await ph.has("Ask me if you can afford it"));
  check("6 typed, one-time price", (await ph.type("Or type your question", "Can I spend ₹30,000 on a new phone?")) && (await ph.submit()) && (await ph.has("Safe to spend now: up to")) && (await ph.has("This would use")));
  await ph.shot("hero-6-onetime");
  check("6 typed, the line said on stage", (await again()) && (await ph.type("Or type your question", "Can I buy a new phone on EMI of ₹8,900 a month?")) && (await ph.submit()) && (await unsafe()));
  check("6 chip: asks for the amount, then the same answer", (await again()) && (await ph.click("Can I buy a new phone on EMI?")) && (await ph.has("How much is the phone, or what's the EMI?")) && (await ph.click("₹8,900 a month")) && (await unsafe()));
  check("6 the panel shows the question and waits for the decision", (await pn.has("She asked:")) && (await pn.has("Waiting for Priya's answer")));
  check("6 a tapped question is not called AI", (await ph.has("Rule: known sentence")) && !(await ph.js(`return [...document.querySelectorAll("[role=dialog] .ai-chip")].length`)));
  await ph.shot("hero-6");
  check("6 Go ahead anyway asks again, and nothing is recorded yet", (await ph.click("Go ahead anyway")) && (await ph.has("Are you sure?")) && (await ph.until(() => ph.js(`return [...document.querySelectorAll("button")].some(e=>e.textContent.includes("Yes, go ahead"))`))) && (await sb.from("sim_decisions").select("id").eq("scenario_key", KEY).like("decision_type", "autopay%")).data.length === 0);
  await ph.shot("hero-6-sure");
  check("6 tap Cancel", (await ph.click("Go back")) && (await ph.click("Cancel")) && (await ph.has("Cancelled. Your dues stay safe.")) && (await pn.until(async () => !(await pn.disabled(NEXT)))));
  await ph.shot("hero-6-cancelled"); await ph.click("OK");
  check("7 heads-up", (await pn.click(NEXT)) && (await ph.has("times your usual pace")));
  check("7 AI badge and glow", (await glows("noticed faster spending")) && (await pn.has("AI spending pattern · 5.8 times")));
  await ph.shot("hero-7"); await pn.shot("hero-panel-7");
  check("8 SIP toast", (await pn.click(NEXT)) && (await ph.has("₹3,000 SIP")));
  check("8 insurance toast", (await pn.click(NEXT)) && (await ph.has("₹2,400 insurance premium")));
  // 9 and 10: the optional moments, through the real language model
  const say = async (t) => (await ph.click("Pay by voice")) && (await ph.type("Or type it", t)) && (await ph.submit());
  const pin = async () => { for (const k of "1234") if (!(await ph.js(`const el=document.querySelector('button[aria-label="${k}"]'); el?.click(); return !!el`))) return false; else await sleep(120); return true; };
  check("9 the panel says what to say", (await pn.click(NEXT)) && (await pn.has("Send ₹800 to Vikram for dinner")) && (await pn.until(async () => (await state()).sim_date === `${ym}-21`)));
  check("9 a big payment warns", (await say("Send ₹6,500 to Vikram")) && (await ph.has("kept for your EMI on 5 January")));
  await ph.shot("p7-warn");
  check("9 and needs a second confirmation", (await ph.click("Pay ₹6,500 anyway")) && (await ph.has("Use money you kept aside?")));
  await ph.shot("p7-second");
  check("9 nothing was paid", (await sb.from("user_actions").select("id").eq("scenario_key", KEY).neq("kind", "category_fix")).data.length === 0 && (await ph.js(`document.querySelector("[aria-label=Close]").click(); return true`)));
  check("9 ₹800 is safe", (await say("Send ₹800 to Vikram for dinner")) && (await ph.has("This is safe")) && (await ph.has("vikram.n@")));
  check("9 a known sentence is not called AI; the money forecast is", (await ph.has("Rule: known sentence")) && (await ph.has("Rule: payment safety check")) && (await chip(ph, "forecast")));
  await ph.shot("p7-confirm");
  check("9 demo PIN, then paid", (await ph.click("Pay ₹800")) && (await ph.has("Demo PIN, not your real UPI PIN")) && (await (async () => { await ph.shot("p7-pin"); return pin(); })()) && (await ph.has("₹800 paid to Vikram N")));
  check("9 panel shows it", (await pn.has("₹800 paid to Vikram N")) && (await pn.has("user · payment")) && (await ph.click("OK")));
  check("9 an unusual sentence: the language model is named, on the phone and the panel", (await say("my buddy Vikram covered the cab yesterday so I owe him two hundred bucks, sort it out")) && (await chip(ph, "understood your request")) && (await pn.has("AI language model")));
  await ph.shot("ai-language"); await pn.shot("ai-language-panel");
  await ph.js(`document.querySelector("[aria-label=Close]")?.click()`);
  check("AI labels off and on, from the panel", (await pn.js(`document.querySelector('[aria-label="AI labels off"]').click(); return true`)) && (await pn.gone("AI activity")) && (await ph.until(() => ph.js(`return !document.querySelector(".ai-chip,.rule-chip")`))) && (await pn.js(`document.querySelector('[aria-label="AI labels on"]').click(); return true`)) && (await pn.has("AI activity")) && (await ph.until(() => ph.js(`return localStorage.getItem("sd_ai_labels") === null`))));
  check("split a bill", (await say("Split ₹2,400 dinner between me, Ananya and Rohit")) && (await ph.click("keep “Rohit”")) && (await ph.click("Ask 2 people for ₹800")) && (await ph.has("Your share is ₹800")) && (await ph.click("OK")));
  if (VOICE) { // moving on drops queued lines, so let this one (it has no clip) have its turn
    const spoke = () => ph.until(async () => (await ph.js("return window.__s")).some((t) => /Rohit/.test(t)));
    check("a line with no clip uses the device's voice", (await spoke()) || (await spoke()) || (await spoke()));
  }
  check("10 goal", (await pn.click(NEXT)) && (await pn.until(async () => (await state()).sim_date === `${ym}-22`)) && (await say("I want to save ₹30,000 for a Goa trip by June")) && (await ph.has("₹5,000 a month")));
  await ph.shot("p7-goal");
  check("10 approve safe to save", (await ph.click("Set this goal")) && (await ph.click("OK")) && (await ph.has("Safe to save")) && (await (async () => { await ph.shot("p7-home"); return ph.click("Approve ₹"); })()) && (await pn.has("moved to Goa trip")));
  await pn.shot("hero-panel-10");
  check("insights and goal on the SafeDebit tab", (await ph.js(`[...document.querySelectorAll("nav button")][1].click(); return true`)) && (await ph.has("Safe to spend until payday")) && (await ph.has("of ₹30,000")));
  await ph.shot("p7-insights");
  await ph.js(`[...document.querySelectorAll("h2")].find(e=>e.textContent==="Goals").scrollIntoView(); return true`); await ph.shot("p7-goals");
  check("history: pending requests", (await ph.js(`[...document.querySelectorAll("nav button")][2].click(); return true`)) && (await ph.has("Money you asked for")) && (await ph.has("Pending")));
  await ph.shot("p7-history");
  check("history: change a category", (await ph.click("Toit Brewpub")) && (await ph.has("Pick the right category")) && (await ph.js(`[...document.querySelectorAll("button[aria-pressed]")].find(e=>e.textContent==="Entertainment").click(); return true`)) && (await ph.gone("Pick the right category")) && (await ph.until(async () => /Toit Brewpub\s+Entertainment/.test(await ph.text()))));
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
  check("restart clears payments and goals, keeps category corrections", (await sb.from("user_actions").select("kind").eq("scenario_key", KEY)).data.every((r) => r.kind === "category_fix"));
  check("no browser errors", ph.errors.length + pn.errors.length === 0); console.log(...ph.errors, ...pn.errors);
  check("no voice error on screen", !/voice unavailable|sarvam/i.test(await ph.text()));
  if (VOICE) {
    const device = await ph.js("return window.__s");
    const clips = (await ph.js("return window.__a")).filter((x) => x === "start").length;
    console.log("clips played:", clips, "| lines with no clip:", tts, "| spoken by the device:", device);
    check("every scripted line has a ready-made clip", clips >= 8 && new Set(tts).size >= 1 && tts.every((t) => /Rohit/.test(t)));
  } else check("no live voice was requested", tts.length === 0);
} finally {
  await sb.from("sim_decisions").delete().eq("scenario_key", KEY);
  await sb.from("user_actions").delete().eq("scenario_key", KEY).neq("kind", "category_fix");
  await sb.from("user_actions").delete().eq("scenario_key", KEY).eq("kind", "category_fix").gte("created_at", started); // only the one this test made
  await sb.from("alert_log").delete().like("alert_key", `${KEY}|%`);
  await sb.from("sim_state").update({ scenario_id: KEY, sim_date: `${ym}-01`, safedebit_on: true, decision_mode: "ask", forecaster: "ai", real_alerts: false }).eq("id", 1);
  const s = await state();
  console.log("left at:", s.scenario_id, s.sim_date, "on", s.safedebit_on, s.decision_mode, s.forecaster, "real alerts", s.real_alerts);
  proc.kill();
}
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
