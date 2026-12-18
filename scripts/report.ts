// npm run report [YYYY-MM] -> one line per scenario: OFF vs ON (rule forecaster)
import { SCENARIOS, runScenario, runScenarioOn } from "../lib/sim";
import { metrics } from "../lib/engine";
const ym = process.argv[2] ?? "2026-12";
for (const s of SCENARIOS) {
  const { run: off, horizon } = runScenario(s.id, ym);
  const on = runScenarioOn(s.id, ym);
  const mo = metrics(off, horizon.start, horizon.end), mn = metrics(on, horizon.start, horizon.end);
  const fails = on.executions.filter(e => e.date >= horizon.start && e.status === "failed").map(e => `${e.type}${e.attempt===2?"(r)":""}@${e.date.slice(5)}`);
  const evs = on.sdEvents.filter(e => ["bridge_offered","bridge_not_eligible","bridge_repaid","sip_pause_suggested","date_move_suggested","autopay_check_result"].includes(e.type)).map(e => `${e.date.slice(5)} ${e.type}: ${e.message}`);
  console.log(`\n${s.n}. ${s.id}  OFF fail ${mo.failedFirstAttempts} (EMI/ins ${mo.failedEmiOrInsurance}) bounce ₹${mo.bounceCharges} | ON fail ${mn.failedFirstAttempts} (EMI/ins ${mn.failedEmiOrInsurance}) bounce ₹${mn.bounceCharges} bridges ${mn.bridgesUsed} repaidOnTime ${mn.bridgesRepaidOnTime} heldBack ₹${mn.spendHeldBack} handPaidFailed ${mn.handPaidFailed}`);
  if (fails.length) console.log("   ON failures:", fails.join(", "));
  for (const e of evs) console.log("   ", e);
}
