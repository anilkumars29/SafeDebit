// A short hash of everything the money engine produced for one scenario, month and world.
// Used by a test to prove that later features never change an existing outcome.
import type { OnRun } from "./index";
import type { WorldRun } from "./types";

function hash(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

export function fingerprint(run: WorldRun | OnRun): string {
  const on = "mode" in run ? run : null;
  return hash(JSON.stringify([run.days, run.transactions, run.executions, run.events, run.dues, on && [on.sdEvents, on.offers, on.bridges, on.waitingFor, on.haltedAt, on.daily, on.ledger, on.spendHeldBack, on.spendHeldBackForRent, on.detectedCommitments, on.paceEvents]]));
}
