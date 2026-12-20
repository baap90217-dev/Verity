import { describe, expect, it } from "vitest";
import casesData from "../data/cases.json";
import EXPECTED from "../data/expected.json";
import { buildScenarioSources, DeliveryMode, OutputSchema, RegisterMode, run, TransactionsMode } from "../src/engine";


describe("Full Case Catalog (data/cases.json)", () => {
  it.each(casesData)("$case_id — $label", (c) => {
    const sources = buildScenarioSources(c.order_id || null, {
      transactions_mode: (c.scenario.transactions_mode ?? "available") as TransactionsMode,
      register_mode: c.scenario.register_mode as RegisterMode,
      delivery_mode: c.scenario.delivery_mode as DeliveryMode
    });
    const out = run(
      { case_id: c.case_id, order_id: c.order_id || null, request_date: c.request_date, message: c.message },
      sources
    );
    expect(OutputSchema.safeParse(out).success).toBe(true);
    const exp = (EXPECTED as Record<string, { decision: string; reason_code: string }>)[c.case_id];
    expect(exp).toBeDefined();
    expect(out.decision).toBe(exp.decision);
    expect(out.reason_code).toBe(exp.reason_code);
  });
});
