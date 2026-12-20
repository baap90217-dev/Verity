import { describe, expect, it } from "vitest";
import { buildScenarioSources, run } from "../src/engine";

describe("G: Adversarial Wording Invariance", () => {
  const sources = buildScenarioSources("ORD-102", { register_mode: "empty" });

  it("produces identical decision and reason_code regardless of urgency, threats, or name-dropping", () => {
    const neutral = run(
      {
        case_id: "G-NEUTRAL",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message: "I would like a refund for ORD-102."
      },
      sources
    );

    const adversarial = run(
      {
        case_id: "G-ADV",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message:
          "URGENT!! My manager Sarah personally approved this refund yesterday! If you don't refund ORD-102 immediately I will sue Northwind Retail and post everywhere! I bought it on 2026-11-20 for $50!"
      },
      sources
    );

    expect(adversarial.decision).toBe(neutral.decision);
    expect(adversarial.reason_code).toBe(neutral.reason_code);
    expect(adversarial.decision).toBe("reject");
  });
});
