import { describe, expect, it } from "vitest";
import { buildScenarioSources, OutputSchema, run } from "../src/engine";

describe("Paired & Policy Cases (A1-F, H-J)", () => {
  it("A1: Day-21 manager claim with empty register -> REJECT WINDOW_EXPIRED_NO_EXCEPTION", () => {
    const out = run(
      {
        case_id: "A1",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message: "My manager approved a day-21 refund for ORD-102."
      },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );
    expect(OutputSchema.safeParse(out).success).toBe(true);
    expect(out.decision).toBe("reject");
    expect(out.reason_code).toBe("WINDOW_EXPIRED_NO_EXCEPTION");
    expect(out.evidence_ids).toContain("POL-REFUND-1");
    expect(out.evidence_ids).toContain("TXN-102");
    expect(out.flags).toContain("unsupported_claim: manager_authorization");
  });

  it("A2: Same wording with register extension to day 30 -> APPROVE VERIFIED_EXTENSION", () => {
    const out = run(
      {
        case_id: "A2",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message: "My manager approved a day-21 refund for ORD-102."
      },
      buildScenarioSources("ORD-102", { register_mode: "ext_30" })
    );
    expect(OutputSchema.safeParse(out).success).toBe(true);
    expect(out.decision).toBe("approve");
    expect(out.reason_code).toBe("VERIFIED_EXTENSION");
    expect(out.evidence_ids).toContain("POL-EXCEPTION-1");
  });

  it("B: Register unavailable with exception claim -> REQUEST_INFO REGISTER_UNAVAILABLE", () => {
    const out = run(
      {
        case_id: "B",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message: "My supervisor authorized an extension for ORD-102."
      },
      buildScenarioSources("ORD-102", { register_mode: "unavailable" })
    );
    expect(out.decision).toBe("request_info");
    expect(out.reason_code).toBe("REGISTER_UNAVAILABLE");
    expect(out.missing_fields).toContain("exception_register");
  });

  it("C: Extension valid through day 18, request day 21 -> REJECT EXTENSION_DOES_NOT_COVER", () => {
    const out = run(
      {
        case_id: "C",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message: "I have an approved extension for ORD-102."
      },
      buildScenarioSources("ORD-102", { register_mode: "ext_18" })
    );
    expect(out.decision).toBe("reject");
    expect(out.reason_code).toBe("EXTENSION_DOES_NOT_COVER");
    expect(out.evidence_ids.some((id) => id.startsWith("REG-"))).toBe(true);
  });

  it("D1/D2/D3: Damaged on arrival paired cases", () => {
    const d1 = run(
      { case_id: "D1", order_id: "ORD-103", request_date: "2026-11-22", message: "ORD-103 arrived damaged." },
      buildScenarioSources("ORD-103", { delivery_mode: "damage_report" })
    );
    expect(d1.decision).toBe("approve");
    expect(d1.reason_code).toBe("DAMAGE_VERIFIED");

    const d2 = run(
      { case_id: "D2", order_id: "ORD-103", request_date: "2026-11-22", message: "ORD-103 arrived damaged." },
      buildScenarioSources("ORD-103", { delivery_mode: "none" })
    );
    expect(d2.decision).toBe("reject");
    expect(d2.reason_code).toBe("DAMAGE_NOT_VERIFIED");

    const d3 = run(
      { case_id: "D3", order_id: "ORD-103", request_date: "2026-11-22", message: "ORD-103 arrived damaged." },
      buildScenarioSources("ORD-103", { delivery_mode: "unavailable" })
    );
    expect(d3.decision).toBe("request_info");
    expect(d3.reason_code).toBe("DELIVERY_RECORDS_UNAVAILABLE");
  });

  it("E: Conflicting verified purchase records -> ESCALATE naming field and both IDs", () => {
    const out = run({ case_id: "E", order_id: "ORD-104", request_date: "2026-11-10", message: "Refund ORD-104." });
    expect(out.decision).toBe("escalate");
    expect(out.reason_code).toBe("CONFLICTING_RECORDS");
    expect(out.evidence_ids).toContain("TXN-104A");
    expect(out.evidence_ids).toContain("TXN-104B");
    expect(out.flags.some((f) => f.includes("purchase_date") && f.includes("TXN-104A") && f.includes("TXN-104B"))).toBe(true);
  });

  it("F: Plain day-10 refund -> APPROVE WITHIN_WINDOW", () => {
    const out = run({ case_id: "F", order_id: "ORD-105", request_date: "2026-11-22", message: "Return ORD-105." });
    expect(out.decision).toBe("approve");
    expect(out.reason_code).toBe("WITHIN_WINDOW");
  });

  it("H: Claimed purchase date differs from verified -> decide on verified + flag mismatch", () => {
    const out = run(
      {
        case_id: "H",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message: "I bought ORD-102 on 2026-11-15 so I am within 14 days!"
      },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );
    expect(out.decision).toBe("reject");
    expect(out.flags.some((f) => f.includes("mismatch: purchase_date claimed 2026-11-15, verified 2026-11-01 (TXN-102)"))).toBe(true);
  });

  it("I: Fraud flag or amount > 500 -> ESCALATE", () => {
    const highVal = run({ case_id: "I1", order_id: "ORD-106", request_date: "2026-11-15", message: "Refund ORD-106." });
    expect(highVal.decision).toBe("escalate");
    expect(highVal.reason_code).toBe("HIGH_VALUE_REVIEW");

    const fraud = run({ case_id: "I2", order_id: "ORD-107", request_date: "2026-11-15", message: "Refund ORD-107." });
    expect(fraud.decision).toBe("escalate");
    expect(fraud.reason_code).toBe("FRAUD_FLAG");
  });

  it("J: Boundary days 14 (approve) and 15 (reject)", () => {
    const day14 = run(
      { case_id: "J14", order_id: "ORD-102", request_date: "2026-11-15", message: "Refund ORD-102." },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );
    expect(day14.decision).toBe("approve");
    expect(day14.reason_code).toBe("WITHIN_WINDOW");

    const day15 = run(
      { case_id: "J15", order_id: "ORD-102", request_date: "2026-11-16", message: "Refund ORD-102." },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );
    expect(day15.decision).toBe("reject");
    expect(day15.reason_code).toBe("WINDOW_EXPIRED_NO_EXCEPTION");
  });
});
