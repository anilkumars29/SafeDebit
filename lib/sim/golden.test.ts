// Every scenario, month and world recorded before Phase 7. Nothing here may ever change.
import { describe, expect, it } from "vitest";
import golden from "./golden.json";
import { fingerprint } from "./fingerprint";
import { parseScenarioRef, runScenario, runScenarioOn, type DecisionMode, type ForecasterName } from "./index";

describe("existing outcomes", () => {
  it("are identical to the recorded ones when the user has done nothing on the phone", () => {
    expect(Object.keys(golden)).toHaveLength(240);
    for (const [key, want] of Object.entries(golden)) {
      const [ref, world, mode] = key.split("|");
      const { id, demoMonth } = parseScenarioRef(ref);
      const run = world === "off" ? runScenario(id, demoMonth, []).run : runScenarioOn(id, demoMonth, { forecaster: world as ForecasterName, decisionMode: mode as DecisionMode, actions: [] });
      expect(fingerprint(run), key).toBe(want);
    }
  });
});
