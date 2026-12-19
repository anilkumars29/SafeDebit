import { describe, expect, it } from "vitest";
import { runScenario, scenarioRef, simulate } from "../sim";
import { detectCommitments } from "../ai";
import { canISpend, keepsNumbers, nextDues, reserveStatus, runTool, safeToSpend, willDuePass } from "../ask/tools";
import { fill, LANGS, num, T, voiceLinesFor } from "./templates";

const DEMO = "2026-12";
const AI_ASK = { forecaster: "ai" as const, decisionMode: "ask" as const };

describe("voice alert templates", () => {
  it("bridge offer reads the full KFS with the engine's exact numbers, in every language", () => {
    const v = simulate(scenarioRef("salary_late", DEMO), "2026-12-02", "on", AI_ASK);
    const kfs = v.safedebit!.waitingFor.find((o) => o.kind === "bridge")!.kfs!;
    for (const lang of LANGS) {
      const line = voiceLinesFor(v, lang).find((l) => l.event === "bridge_offered")!;
      expect(line, lang).toBeDefined();
      for (const n of [kfs.amount, kfs.fee, kfs.totalRepayable]) expect(line.text, lang).toContain(num(n));
      expect(line.text).toContain(kfs.paidTo);
      expect(line.text).not.toMatch(/\{\w+\}/);
    }
    expect(voiceLinesFor(v, "kn")[0].text).not.toBe(voiceLinesFor(v, "en")[0].text);
  });

  it("shortfall, paid-from-reserve, regular-payment-found and AutoPay check all speak", () => {
    const short = simulate(scenarioRef("salary_late", DEMO), "2026-12-02", "on", AI_ASK);
    expect(voiceLinesFor(short, "hi").some((l) => l.event === "shortfall_predicted" && l.text.includes("7,000"))).toBe(true);

    const decided = { ...AI_ASK, decisions: { "bridge:meena-emi@2026-12-05": "accept" as const } };
    const paid = simulate(scenarioRef("salary_late", DEMO), "2026-12-05", "on", decided);
    const p = voiceLinesFor(paid, "kn").find((l) => l.event === "mandate_paid_from_reserve")!;
    expect(p.text).toContain("8,000");
    expect(p.text).toContain("7,000"); // bridge part

    const found = simulate(scenarioRef("hand_paid_rent", DEMO), "2026-12-01", "on", AI_ASK);
    expect(voiceLinesFor(found, "en").some((l) => l.event === "commitment_detected" && l.text.includes("15,000") && l.text.includes("Venkatesh Rao"))).toBe(true);

    const check = simulate(scenarioRef("new_autopay_check", DEMO), "2026-12-09", "on", { forecaster: "ai" });
    const c = voiceLinesFor(check, "hi").find((l) => l.event === "autopay_check_result")!;
    expect(c.text).toContain("6,800");
  });

  it("numbers are inserted after the language template is chosen and can't be dropped", () => {
    expect(fill(T.paid.kn, { type: "EMI", amount: "8,000", payee: "X" })).toContain("8,000");
    expect(() => fill(T.paid.en, { type: "EMI", payee: "X" })).toThrow(/missing template value/);
    expect(num(123456)).toBe("1,23,456");
  });

  it("nothing speaks when SafeDebit is off", () => {
    expect(voiceLinesFor(simulate(scenarioRef("salary_late", DEMO), "2026-12-02", "off"), "en")).toEqual([]);
  });
});

describe("Ask SafeDebit tools (deterministic; the LLM never does the math)", () => {
  const view = simulate(scenarioRef("runs_out_early", DEMO), "2026-12-12", "on", { forecaster: "ai" });

  it("canISpend compares against safe-to-spend from the engine's own numbers", () => {
    const s = safeToSpend(view);
    expect(s.safe).toBeGreaterThanOrEqual(0);
    expect(canISpend(view, 1).facts.verdict).toBe(s.safe >= 1 ? "yes" : "no");
    const big = canISpend(view, s.safe + 1000);
    expect(big.facts.verdict).toBe("no");
    expect(big.fallback.en).toContain(num(s.safe));
  });

  it("nextDues, willDuePass and reserveStatus answer with exact amounts", () => {
    expect(nextDues(view).mustInclude).toContain("7,200");
    const emi = willDuePass(view, "EMI");
    expect(emi.facts.amount).toBe("7,200");
    expect(emi.facts.verdict).toBe("yes");
    expect(reserveStatus(view).facts.reserve).toBe(num(view.safedebit!.reserve));
    expect(runTool(view, "canISpend", { amount: "3000" }).facts.amount).toBe("3,000");
  });

  it("a phrased answer that changes a number is rejected", () => {
    const r = canISpend(view, 3000);
    expect(keepsNumbers(r.fallback.hi, r)).toBe(true);
    expect(keepsNumbers("Yes, you can spend ₹3,100.", r)).toBe(false);
    // "0" hidden inside "3,000" must not count as saying the number 0
    const zero = { ...r, mustInclude: ["3,000", "0"] };
    expect(keepsNumbers("No, you cannot safely spend ₹3,000.", zero)).toBe(false);
    expect(keepsNumbers("No: ₹3,000 is more than the ₹0 you can spend.", zero)).toBe(true);
  });
});

describe("Part G: detector tolerates a changed UPI ID", () => {
  it("rent paid to a new UPI ID mid-way is still one commitment", () => {
    const { run } = runScenario("hand_paid_rent", DEMO);
    const txs = run.transactions.map((t) => (t.counterparty === "Venkatesh Rao" && t.date >= "2026-09-01" ? { ...t, vpa: "venkatesh.r@okaxis" } : t));
    const found = detectCommitments(txs, run.spec.mandates, "2026-12-01").filter((c) => c.counterparty === "Venkatesh Rao");
    expect(found).toHaveLength(1);
    expect(found[0].id).toBe("venkatesh.rao@oksbi"); // stable id: earlier decisions still apply
    expect(found[0].vpa).toBe("venkatesh.r@okaxis"); // shows the current UPI ID
  });
});
