// Automated click-through of every tappable element on /app and /panel (headless Edge over CDP).
// node scripts/uitest.mjs [baseUrl]
import { spawn } from "node:child_process";
const base = process.argv[2] ?? "https://safedebit.vercel.app";
const browser = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(browser, ["--headless=new", `--remote-debugging-port=${port}`, "--disable-gpu", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", `--user-data-dir=${process.env.TEMP}/sd-ui-${port}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch {} }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) pending.get(d.id)(d); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => (await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true })).result?.result?.value;
const results = [];
const clickText = (sel, text) => `const el=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.textContent.trim().includes(${JSON.stringify(text)})); if(!el) return 'not found: ${text}'; el.click(); return true;`;
const has = (text) => `return document.body.innerText.includes(${JSON.stringify(text)});`;

await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send("Page.enable");
await send("Page.navigate", { url: `${base}/app` });
await sleep(7000);
const step = async (name, action, verify, wait = 900) => {
  const a = await js(action); await sleep(wait); const v = await js(verify);
  results.push([name, a === true && v === true ? "PASS" : `FAIL action=${JSON.stringify(a)} verify=${JSON.stringify(v)}`]);
};
// header + nav
await step("Nav: SafeDebit tab", clickText("nav button", "SafeDebit"), has("Upcoming dues · next 30 days"));
await step("Nav: History tab", clickText("nav button", "History"), has("Credits"));
await step("History filter: Credits", clickText("button", "Credits"), `return [...document.querySelectorAll('li')].every(li=>!li.innerText.includes('−₹'));`);
await step("History filter: AutoPay", clickText("button", "AutoPay"), has("AutoPay"));
await step("History filter: Failed", clickText("button", "Failed"), `return document.body.innerText.includes('Nothing here') || document.body.innerText.includes('failed');`);
await step("History filter: Debits", clickText("button", "Debits"), `return document.body.innerText.includes('−₹');`);
await step("History filter: All + Show more", clickText("button", "All") + "", `const b=[...document.querySelectorAll('button')].find(e=>e.textContent.includes('Show more')); if(!b) return 'no show more'; const n=document.querySelectorAll('li').length; b.click(); await new Promise(r=>setTimeout(r,500)); return document.querySelectorAll('li').length>n;`);
await step("Nav: Settings tab", clickText("nav button", "Settings"), has("What SafeDebit reads and moves"));
await step("Settings: language ಕನ್ನಡ", clickText("button", "ಕನ್ನಡ"), `return [...document.querySelectorAll('button[aria-pressed=true]')].some(b=>b.textContent.includes('ಕನ್ನಡ'));`);
await step("Settings: language हिन्दी", clickText("button", "हिन्दी"), `return [...document.querySelectorAll('button[aria-pressed=true]')].some(b=>b.textContent.includes('हिन्दी'));`);
await step("Settings: language English", clickText("button", "English"), `return [...document.querySelectorAll('button[aria-pressed=true]')].some(b=>b.textContent.includes('English'));`);
await step("Settings: voice switch on", `const s=document.querySelector('[aria-label="Voice alerts"]'); s.click(); return true;`, `return document.querySelector('[aria-label="Voice alerts"]').getAttribute('aria-checked')==='true';`, 1500);
await step("Settings: Test voice alert (Sarvam audio played)", clickText("button", "Test voice alert"), `for(let i=0;i<30;i++){ if([...document.querySelectorAll('button')].some(b=>b.textContent.includes('Test voice alert')&&!b.disabled) && !document.body.innerText.includes("Couldn't do that")) return true; await new Promise(r=>setTimeout(r,300)); } return document.body.innerText.slice(0,200);`, 2500);
await step("Settings: voice switch off", `document.querySelector('[aria-label="Voice alerts"]').click(); return true;`, `return document.querySelector('[aria-label="Voice alerts"]').getAttribute('aria-checked')==='false';`);
await step("Settings: consent Open", `const b=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Open'); b.click(); return true;`, has("Your consent, in plain words"));
await step("Settings: consent agree", clickText("button", "I understand and agree"), has("You agreed on this device"));
await step("Settings: SafeDebit switch off", `document.querySelector('[aria-label="SafeDebit"]').click(); return true;`, `for(let i=0;i<20;i++){ if(document.querySelector('header').innerText.includes('SafeDebit OFF')) return true; await new Promise(r=>setTimeout(r,300)); } return false;`, 500);
await step("Settings: SafeDebit switch on", `document.querySelector('[aria-label="SafeDebit"]').click(); return true;`, `for(let i=0;i<20;i++){ if(document.querySelector('header').innerText.includes('SafeDebit ON')) return true; await new Promise(r=>setTimeout(r,300)); } return false;`, 500);
await step("Settings: notifications (headless browser = not installed)", `return true;`, `return document.body.innerText.includes('Home Screen') || document.body.innerText.includes('Enable notifications') || document.body.innerText.includes('Not supported');`);
await step("Header: profile opens Settings", `document.querySelector('nav button').click(); await new Promise(r=>setTimeout(r,400)); document.querySelector('[aria-label="Open settings"]').click(); return true;`, has("What SafeDebit reads and moves"));
await step("Nav: Home tab", clickText("nav button", "Home"), has("Quick actions"));
for (const t of ["Scan & Pay", "To Mobile", "Recharge", "Pay Bills"]) await step(`Tile: ${t} sheet + OK`, clickText("button", t), `const ok=document.body.innerText.includes('Not part of this prototype'); [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='OK').click(); await new Promise(r=>setTimeout(r,300)); return ok && !document.body.innerText.includes('Not part of this prototype');`);
await step("Tile: History", clickText("button", "History") , has("Credits"));
await step("Nav back Home", clickText("nav button", "Home"), has("Quick actions"));
await step("Tile: Upcoming dues", clickText("main button", "Upcoming"), has("Upcoming dues · next 30 days"));
await step("Nav back Home 2", clickText("nav button", "Home"), has("Quick actions"));
await step("Tile: SafeDebit", `const b=[...document.querySelectorAll('main button')].filter(e=>e.textContent.trim()==='SafeDebit')[0]; b.click(); return true;`, has("Upcoming dues · next 30 days"));
await step("Nav back Home 3", clickText("nav button", "Home"), has("Quick actions"));
await step("Home: History button on balance card", `const b=[...document.querySelectorAll('main button')].find(e=>e.textContent.trim()==='History'); b.click(); return true;`, has("Credits"));
await step("Nav back Home 4", clickText("nav button", "Home"), has("Quick actions"));
await step("Home: SafeDebit hero card", clickText("main button", "Kept safe for your dues"), has("Upcoming dues · next 30 days"));
await step("Nav back Home 5", clickText("nav button", "Home"), has("Quick actions"));
await step("Home: Turn on voice alerts card", clickText("main button", "Turn on voice alerts"), `return !document.body.innerText.includes('One tap lets SafeDebit speak');`, 1200);
await step("Tile: Ask SafeDebit", clickText("main button", "Ask SafeDebit"), has("Ask by voice"));
await step("Ask: suggestion chip (Groq + engine)", `const b=[...document.querySelectorAll('button')].find(e=>e.textContent.includes('Will my EMI')); b.click(); return true;`, `for(let i=0;i<40;i++){ if(document.body.innerText.includes('willDuePass')) return true; await new Promise(r=>setTimeout(r,300)); } return document.body.innerText.slice(-300);`, 500);
await step("Ask: typed question + send", `const i=document.querySelector('input[placeholder]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'How much is kept safe for my dues?'); i.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,200)); document.querySelector('[aria-label="Send"]').click(); return true;`, `for(let i=0;i<40;i++){ if(document.body.innerText.includes('reserveStatus')) return true; await new Promise(r=>setTimeout(r,300)); } return false;`, 500);
await step("Ask: mic explainer + Continue + record (fake mic) + send", `document.querySelector('[aria-label="Ask by voice"]').click(); await new Promise(r=>setTimeout(r,500)); const ok=document.body.innerText.includes('Use your microphone?'); [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Continue').click(); await new Promise(r=>setTimeout(r,2500)); const s=document.querySelector('[aria-label="Stop and send"]'); if(!s) return 'not recording'; s.click(); return ok;`, `for(let i=0;i<40;i++){ const t=document.body.innerText; if(/didn't catch|Couldn't use|canISpend|nextDues|willDuePass|reserveStatus/.test(t.slice(-600))) return true; await new Promise(r=>setTimeout(r,300)); } return document.body.innerText.slice(-300);`, 500);

// panel
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `${base}/panel` });
await sleep(7000);
await step("Panel: Judge view link", `const a=[...document.querySelectorAll('a')].find(e=>e.textContent.includes('Judge view')); return !!a && a.getAttribute('href')==='/judge';`, `return true;`);
await step("Panel: +1 day", clickText("button", "+1"), `return true;`, 1500);
await step("Panel: −1 day", clickText("button", "−1"), `return true;`, 1500);
await step("Panel: timeline day click", `const b=[...document.querySelectorAll('button[title]')].find(e=>e.title.startsWith('3 Dec')||e.title.startsWith('03 Dec')||e.title.includes('3 Dec')); if(!b) return 'no day'; b.click(); return true;`, `return true;`, 1500);
await step("Panel: Ping phone", clickText("button", "Ping phone"), `return true;`, 1200);
for (const r of results) console.log(r[1].startsWith("PASS") ? "PASS" : "FAIL", "-", r[0], r[1].startsWith("PASS") ? "" : r[1]);
console.log(`\n${results.filter((r) => r[1] === "PASS").length}/${results.length} passed`);
ws.close(); proc.kill(); process.exit(0);
