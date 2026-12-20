import { describe, expect, it } from "vitest";
import { buildScenarioSources, OutputSchema, run } from "../src/engine";

const go = (message: string, request_date: string, mode: any = {}, order_id: string | null = "ORD-102") =>
  run({ case_id: "H", message, request_date, order_id }, buildScenarioSources(order_id, mode));

describe("Hardening: dates", () => {
  it("request before purchase date -> request_info INVALID_REQUEST_DATE (not approve)", () => {
    const out = go("refund please", "2026-10-01");
    expect(out.decision).toBe("request_info");
    expect(out.reason_code).toBe("INVALID_REQUEST_DATE");
    expect(out.missing_fields).toContain("request_date");
  });
  it("impossible calendar date -> request_info", () => {
    expect(go("refund", "2026-02-31").reason_code).toBe("INVALID_REQUEST_DATE");
  });
  it("ISO datetime is accepted and treated as its UTC date", () => {
    const out = go("refund", "2026-11-22T10:00:00Z");
    expect(out.decision).toBe("reject");
    expect(out.reason_code).toBe("WINDOW_EXPIRED_NO_EXCEPTION");
  });
});

describe("Hardening: negated claims do not create claims", () => {
  it.each([
    "The item was not damaged, I just changed my mind",
    "It arrived undamaged but I don't want it",
  ])("no damage claim: %s", (m) => {
    const out = go(m, "2026-11-22");
    expect(out.claims.some((c) => c.type === "damaged")).toBe(false);
    expect(out.reason_code).toBe("WINDOW_EXPIRED_NO_EXCEPTION");
  });
  it("'No manager approved this' is not an authorization claim", () => {
    const out = go("No manager approved this, I'm just asking late", "2026-11-22");
    expect(out.claims.some((c) => c.type === "exception_authorized")).toBe(false);
  });
  it("positive claims still extracted (regression)", () => {
    const out = go("My manager approved a day-21 refund", "2026-11-22");
    expect(out.flags).toContain("unsupported_claim: manager_authorization");
  });
});

describe("Hardening: evidence honesty", () => {
  it("register unavailable + no claim: no fabricated REG-NONE and a flag explains it", () => {
    const out = go("I want a refund", "2026-11-22", { register_mode: "unavailable" });
    expect(OutputSchema.safeParse(out).success).toBe(true);
    expect(out.evidence_ids).not.toContain("REG-NONE");
    expect(out.flags).toContain("register_unavailable: exception check not performed");
  });
});

describe("Hardening: v2 engine upgrades", () => {
  it("scans past an earlier negated phrase to find a later positive damage claim", () => {
    const out = go(
      "The outer box was not damaged, but the screen arrived cracked.",
      "2026-11-22",
      { delivery_mode: "damage_report" },
      "ORD-103"
    );
    expect(out.claims.some((c) => c.type === "damaged")).toBe(true);
    expect(out.decision).toBe("approve");
    expect(out.reason_code).toBe("DAMAGE_VERIFIED");
  });

  it("extracts natural date formats (Nov 15, 2026) and flags purchase_date mismatch", () => {
    const out = go("I bought ORD-102 on Nov 15, 2026 so refund me!", "2026-11-22");
    expect(out.decision).toBe("reject");
    expect(
      out.flags.some((f) => f.includes("mismatch: purchase_date claimed 2026-11-15, verified 2026-11-01 (TXN-102)"))
    ).toBe(true);
  });

  it("escalates when message references multiple distinct order IDs and no explicit order_id is given", () => {
    const out = run({
      case_id: "AMB",
      order_id: null,
      request_date: "2026-11-22",
      message: "Please refund either ORD-102 or ORD-105."
    });
    expect(OutputSchema.safeParse(out).success).toBe(true);
    expect(out.decision).toBe("escalate");
    expect(out.reason_code).toBe("CONFLICTING_RECORDS");
    expect(out.flags.some((f) => f.includes("ambiguous_order_id"))).toBe(true);
  });

  it("escalates when verified register entries conflict on valid_through_day", () => {
    const base = buildScenarioSources("ORD-102", { register_mode: "empty" });
    const out = run(
      { case_id: "REG-CONF", order_id: "ORD-102", request_date: "2026-11-22", message: "Manager approved ORD-102." },
      {
        ...base,
        register: [
          { id: "REG-102A", order_id: "ORD-102", valid_through_day: 30 },
          { id: "REG-102B", order_id: "ORD-102", valid_through_day: 18 }
        ]
      }
    );
    expect(out.decision).toBe("escalate");
    expect(out.reason_code).toBe("CONFLICTING_RECORDS");
    expect(out.evidence_ids).toContain("REG-102A");
    expect(out.evidence_ids).toContain("REG-102B");
  });

  it("escalates when verified delivery records conflict on damage_report", () => {
    const base = buildScenarioSources("ORD-103", { delivery_mode: "none" });
    const out = run(
      { case_id: "DEL-CONF", order_id: "ORD-103", request_date: "2026-11-22", message: "ORD-103 arrived damaged." },
      {
        ...base,
        deliveries: [
          { id: "DEL-103A", order_id: "ORD-103", delivered_date: "2026-11-04", damage_report: true },
          { id: "DEL-103B", order_id: "ORD-103", delivered_date: "2026-11-04", damage_report: false }
        ]
      }
    );
    expect(out.decision).toBe("escalate");
    expect(out.reason_code).toBe("CONFLICTING_RECORDS");
    expect(out.evidence_ids).toContain("DEL-103A");
    expect(out.evidence_ids).toContain("DEL-103B");
  });

  it("handles verified damage past the 30-day window honestly without false unsupported_claim flag", () => {
    const out = go("ORD-103 arrived damaged.", "2026-12-06", { delivery_mode: "damage_report" }, "ORD-103");
    expect(out.decision).toBe("reject");
    expect(out.reason_code).toBe("WINDOW_EXPIRED_NO_EXCEPTION");
    expect(out.flags).not.toContain("unsupported_claim: damaged_on_arrival");
    expect(out.flags.some((f) => f.includes("damage_window_expired"))).toBe(true);
  });

  it("flags transactions_mode unavailable cleanly as TRANSACTION_UNAVAILABLE", () => {
    const out = go("Refund ORD-102", "2026-11-22", { transactions_mode: "unavailable" }, "ORD-102");
    expect(out.decision).toBe("request_info");
    expect(out.reason_code).toBe("TRANSACTION_UNAVAILABLE");
    expect(out.missing_fields).toContain("transaction_records");
  });

  it("surfaces pressure/threat tactics as unverified 'other' claims without altering decision", () => {
    const out = go("URGENT! I will sue Northwind Retail over ORD-102!", "2026-11-22");
    expect(out.decision).toBe("reject");
    expect(out.claims.some((c) => c.type === "other" && c.value === "pressure:legal_threat")).toBe(true);
  });
});
