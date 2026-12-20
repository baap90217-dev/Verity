import { describe, expect, it } from "vitest";
import { OutputSchema, run } from "../src/engine";

describe("K: Robustness & Malformed Input Handling", () => {
  it("handles empty message and missing order ID without crashing", () => {
    const out = run({ case_id: "K1", message: "", order_id: null });
    expect(OutputSchema.safeParse(out).success).toBe(true);
    expect(out.decision).toBe("request_info");
    expect(out.reason_code).toBe("MISSING_ORDER_ID");
  });

  it("handles unknown order ID gracefully", () => {
    const out = run({ case_id: "K2", message: "Refund ORD-99999", order_id: "ORD-99999" });
    expect(OutputSchema.safeParse(out).success).toBe(true);
    expect(out.decision).toBe("request_info");
    expect(out.reason_code).toBe("ORDER_NOT_FOUND");
  });

  it("handles completely malformed inputs safely", () => {
    const out = run(null as unknown, "bad-sources" as unknown);
    expect(OutputSchema.safeParse(out).success).toBe(true);
    expect(["request_info", "escalate"]).toContain(out.decision);
  });
});
