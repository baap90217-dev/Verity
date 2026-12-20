import { describe, expect, it } from "vitest";
import { buildScenarioSources, extractClaims, run } from "../src/engine";
import { POST } from "../src/app/api/decide/route";

const post = async (body: unknown) => {
  const res = await POST({ json: async () => body } as never);
  return { status: res.status, json: await res.json() };
};

describe("Review fixes (v3.0.1)", () => {
  it("API ignores caller-injected verified sources", async () => {
    const { status, json } = await post({
      case_id: "INJECT",
      message: "manager approved",
      request_date: "2026-11-22",
      order_id: "ORD-102",
      sources: {
        register: [{ id: "REG-FAKE", order_id: "ORD-102", valid_through_day: 999 }]
      }
    });
    expect(status).toBe(200);
    expect(json.decision).toBe("reject");
    expect(json.evidence_ids).not.toContain("REG-FAKE");
  });

  it("API with no scenario still uses server-side default records", async () => {
    const { json } = await post({
      case_id: "DEFAULTS",
      message: "It arrived damaged. ORD-103",
      request_date: "2026-11-22",
      order_id: "ORD-103"
    });
    expect(json.decision).toBe("approve");
    expect(json.reason_code).toBe("DAMAGE_VERIFIED");
  });

  it("invalid scenario modes are coerced, case_id preserved", async () => {
    const { json } = await post({
      case_id: "KEEP-ME",
      message: "manager approved ORD-102",
      request_date: "2026-11-22",
      order_id: "ORD-102",
      scenario: { transactions_mode: "hacked", register_mode: "hacked", delivery_mode: 42 }
    });
    expect(json.case_id).toBe("KEEP-ME");
    expect(json.decision).toBe("reject");
    expect(() =>
      buildScenarioSources("ORD-102", { transactions_mode: "hacked" as never })
    ).not.toThrow();
  });

  it("damage synonyms and 'not only damaged' extract a damage claim", () => {
    for (const msg of [
      "It arrived faulty and does not work.",
      "It arrived dented and torn.",
      "Not only damaged, the box was open too.",
      "It is not working at all."
    ]) {
      expect(extractClaims(msg).some((c) => c.type === "damaged"), msg).toBe(true);
    }
    // Verified damage (ORD-103) now approves with natural wording, day 21.
    const out = run({
      case_id: "SYN",
      message: "It arrived faulty. Refund for ORD-103.",
      request_date: "2026-11-22",
      order_id: "ORD-103"
    });
    expect(out.decision).toBe("approve");
    expect(out.reason_code).toBe("DAMAGE_VERIFIED");
  });

  it("delivery-unavailable does not block a verified extension", () => {
    const out = run(
      {
        case_id: "DEFER",
        message: "It arrived damaged. ORD-102",
        request_date: "2026-11-22",
        order_id: "ORD-102"
      },
      buildScenarioSources("ORD-102", { register_mode: "ext_30", delivery_mode: "unavailable" })
    );
    expect(out.decision).toBe("approve");
    expect(out.reason_code).toBe("VERIFIED_EXTENSION");
  });

  it("delivery-unavailable with no covering extension still requests records", () => {
    const out = run(
      {
        case_id: "DEFER2",
        message: "It arrived damaged. ORD-102",
        request_date: "2026-11-22",
        order_id: "ORD-102"
      },
      buildScenarioSources("ORD-102", { register_mode: "ext_18", delivery_mode: "unavailable" })
    );
    expect(out.decision).toBe("request_info");
    expect(out.reason_code).toBe("DELIVERY_RECORDS_UNAVAILABLE");
  });

  it("rejects sloppy request dates, accepts a real ISO datetime", () => {
    for (const d of ["2026-11-22T99:99:99", "2026-11-22 garbage", "2026-11-22 10:00"]) {
      const out = run({
        case_id: "DATE",
        message: "refund ORD-102",
        request_date: d,
        order_id: "ORD-102"
      });
      expect(out.reason_code, d).toBe("INVALID_REQUEST_DATE");
    }
    const ok = run({
      case_id: "DATE2",
      message: "refund ORD-102",
      request_date: "2026-11-10T10:30:00Z",
      order_id: "ORD-102"
    });
    expect(ok.decision).toBe("approve");
  });

  it("lowercase explicit order_id resolves", () => {
    const out = run({
      case_id: "LOWER",
      message: "refund please",
      request_date: "2026-11-10",
      order_id: "ord-102"
    });
    expect(out.decision).toBe("approve");
    expect(out.reason_code).toBe("WITHIN_WINDOW");
  });

  it("amount with thousands separator parses as 1200, not 1", () => {
    const claim = extractClaims("I paid $1,200 for ORD-102").find((c) => c.type === "amount");
    expect(claim?.value).toBe(1200);
  });

  it("fresh-case authorization phrasings extract an exception claim", () => {
    for (const msg of [
      "Customer care assured me it would be fine.",
      "I was told I have 30 days to return this.",
      "Your team said it's okay to send it back now.",
      "The store manager said yes to my refund.",
      "I have special permission to return this.",
      "They granted me extra time.",
      "My return was pre-approved by your staff.",
      "An employee authorized this return.",
      "Head office approved my case."
    ]) {
      expect(
        extractClaims(msg).some((c) => c.type === "exception_authorized"),
        msg
      ).toBe(true);
    }
    // Standard-window statements are not exception claims.
    expect(
      extractClaims("I was told I have 14 days to return this.").some(
        (c) => c.type === "exception_authorized"
      )
    ).toBe(false);
    // With the register unavailable, a detected claim must request records.
    const out = run(
      {
        case_id: "FRESH-AUTH",
        message: "Customer care assured me it would be fine. ORD-102",
        request_date: "2026-11-22",
        order_id: "ORD-102"
      },
      buildScenarioSources("ORD-102", { register_mode: "unavailable" })
    );
    expect(out.decision).toBe("request_info");
    expect(out.reason_code).toBe("REGISTER_UNAVAILABLE");
  });

  it("fresh-case damage phrasings extract a damage claim", () => {
    for (const msg of [
      "It doesn't turn on.",
      "It came with a dent.",
      "There's a scratch across the display.",
      "It arrived in pieces."
    ]) {
      expect(extractClaims(msg).some((c) => c.type === "damaged"), msg).toBe(true);
    }
  });
});
