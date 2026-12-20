import { expect, it } from "vitest";
import { simulate } from "../sim";
import { fingerprint } from "../sim/fingerprint";
import { pastMonths } from "./pastMonths";
import type { PaceFacts } from "./spendingPace";

const at = (day: string, forecaster: "ai" | "rules" = "ai") => simulate("hero_demo@2026-12", `2026-12-${day}`, "on", { forecaster, decisionMode: "auto" });

it("shows three real past months and what the models made of them", () => {
  const { months, rows } = pastMonths(at("01"), "2026-12");
  expect(months).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
  expect(rows).toHaveLength(3);
  for (const r of rows) {
    expect(r.cells.slice(0, 3).every((c) => c.startsWith("₹")), r.what).toBe(true);
    expect(r.cells[3]).toBe("Not yet"); // nothing from later in the month is given away
    expect(r.learned, r.what).toBeTruthy();
    expect(r.mark, r.what).toBeTruthy();
  }
  expect(rows[1].cells.slice(0, 3).every((c) => c.startsWith("₹12,000 on"))).toBe(true);
});

it("the spending normal is the same one the heads-up uses", () => {
  const v = at("14");
  const facts = v.safedebit!.paceAlert!.payload!.pace as PaceFacts;
  const row = pastMonths(v, "2026-12").rows[2];
  expect(row.learned).toContain(`₹${Math.round(facts.median).toLocaleString("en-IN")}`);
  expect(row.cells[3]).toBe(`₹${facts.spent.toLocaleString("en-IN")}`);
});

it("claims no AI under Rules, and changes nothing", () => {
  for (const r of pastMonths(at("14", "rules"), "2026-12").rows) expect([r.learned, r.mark]).toEqual([null, null]);
  const v = at("14");
  const before = fingerprint(v.run);
  pastMonths(v, "2026-12");
  expect(fingerprint(v.run)).toBe(before);
});
