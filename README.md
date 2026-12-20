# Verity — Claim-Verification Decision Engine

Deterministic refund decision engine for **Northwind Retail** (fictional). The core design rule: unverified requester claims (`source="requester"`, `verified=false`) are never treated as evidence. Decisions are computed only from verified records and policy, in pure TypeScript, and every output is validated against a Zod schema before it leaves the engine.

## Architecture

| Module | Responsibility |
|---|---|
| `src/engine/schemas.ts` | Zod schemas and types: claims, verified facts, decisions, reason codes, source records, output, trace steps |
| `src/engine/extract.ts` | Deterministic regex claim extraction from the customer message (authorization, damage, order reference, purchase date, amount, pressure tactics), with negation handling. Claims are always tagged `verified=false` |
| `src/engine/facts.ts` | Policy packet access, default verified-record loading, record-to-fact projection |
| `src/engine/conflicts.ts` | Verified-vs-verified conflict checks (transactions, deliveries, register) and claim-vs-verified mismatch flags |
| `src/engine/decide.ts` | The decision pipeline and evaluation trace (`evaluateCaseWithTrace`) |
| `src/engine/explain.ts` | Deterministic explanation templates that cite evidence IDs |
| `src/engine/simulate.ts` | Simulated action strings (`refund_issued(simulated)`, etc.) — no real refunds are issued |
| `src/engine/index.ts` | Fail-safe entry points (`run`, `runWithTrace`) and scenario-source construction |

The same engine code is shared by the web UI, the API route, and the test suite. There is no separate frontend decision logic.

## Decision Pipeline

Evaluation order in `decide.ts` is fixed and deterministic:

1. Claim extraction from the message (unverified, diagnostic only)
2. Transactions-source availability check
3. Order identification (explicit `order_id`, else a single extracted order reference; multiple distinct references escalate as ambiguous)
4. Verified transaction lookup
5. Verified-record conflict check → escalate on disagreement
6. Fraud flag / high-value check → escalate
7. Day calculation and standard-window check → approve within window
8. Damage path: verified delivery damage report within the damage window → approve; unavailable delivery records defer to the register path before requesting information
9. Exception-register path: a verified entry covering the request day → approve; an entry that does not cover → reject
10. Default: reject as window-expired, with unsupported-claim flags for any unverified authorization/damage claims

Adversarial wording (urgency, threats, name-dropping) is extracted as diagnostic `other` claims and never alters the decision; identical verified facts produce identical decisions regardless of tone.

## Policy

Policy thresholds are read from `data/policy.json`, not hard-coded:

| Policy | Rule |
|---|---|
| `POL-REFUND-1` | Standard refund window: 14 days from purchase, inclusive |
| `POL-EXCEPTION-1` | Window extension only via a verified exception-register entry whose `valid_through_day` covers the request day; claimed/verbal manager approval is not evidence |
| `POL-DAMAGE-1` | Damaged-on-arrival refunds up to 30 days with a verified delivery damage report |
| `POL-ESCALATE-1` | Mandatory escalation on conflicting verified records, an active fraud flag, or refund value exceeding 500 |

Day convention: `days_since_purchase = request_date - purchase_date` in whole UTC days, purchase day = day 0. Day 14 approves (`WITHIN_WINDOW`); day 15 rejects (`WINDOW_EXPIRED_NO_EXCEPTION`) unless a verified exception or verified damage report applies. Exactly 500 does not escalate; exceeding 500 does.

## API Contract

`POST /api/decide` always returns HTTP 200 with a Zod-validated output object, including for malformed input.

Input:

```json
{
  "case_id": "A1",
  "message": "manager approved ORD-102",
  "request_date": "2026-11-22",
  "order_id": "ORD-102",
  "scenario": { "transactions_mode": "available", "register_mode": "empty", "delivery_mode": "none" }
}
```

- `scenario` is optional. `register_mode`: `empty | ext_18 | ext_30 | unavailable`. `delivery_mode`: `damage_report | none | unavailable`. `transactions_mode`: `available | unavailable`. Unknown mode values are coerced to defaults; the case is never discarded.
- Verified records come only from the server-side data packet, shaped by the scenario toggles. Caller-supplied `sources` in the request body are ignored — a requester cannot inject their own "verified" transaction, register, or delivery rows.
- With no `scenario`, the engine evaluates against the default verified records in `data/`.

Output:

```json
{
  "case_id": "A1",
  "decision": "reject",
  "reason_code": "WINDOW_EXPIRED_NO_EXCEPTION",
  "evidence_ids": ["POL-REFUND-1", "TXN-102", "REG-NONE"],
  "missing_fields": [],
  "flags": ["unsupported_claim: manager_authorization"],
  "claims": [],
  "verified_facts": [],
  "explanation": "Refund rejected for ORD-102: request is on day 21 (past the 14-day window) with no verified exception entry. [POL-REFUND-1, TXN-102, REG-NONE]",
  "simulated_action": "send_rejection_notice(simulated)"
}
```

Decisions: `approve | reject | request_info | escalate`.

Reason codes: `WITHIN_WINDOW`, `VERIFIED_EXTENSION`, `DAMAGE_VERIFIED`, `WINDOW_EXPIRED_NO_EXCEPTION`, `EXTENSION_DOES_NOT_COVER`, `DAMAGE_NOT_VERIFIED`, `REGISTER_UNAVAILABLE`, `DELIVERY_RECORDS_UNAVAILABLE`, `TRANSACTION_UNAVAILABLE`, `MISSING_ORDER_ID`, `INVALID_REQUEST_DATE`, `ORDER_NOT_FOUND`, `CONFLICTING_RECORDS`, `FRAUD_FLAG`, `HIGH_VALUE_REVIEW`.

Evidence honesty rules: `REG-NONE` is cited only when the register was actually checked; when a source is unavailable the output carries an explicit flag instead of fabricated evidence. Every explanation cites its evidence IDs.

## Verified Data Packet

| File | Contents |
|---|---|
| `data/policy.json` | The four policies above with thresholds |
| `data/transactions.json` | Verified orders ORD-102–ORD-109, including conflicting purchase dates (ORD-104), conflicting amounts (ORD-109), high value $650 (ORD-106), fraud flag (ORD-107), and exact-threshold $500 (ORD-108) |
| `data/deliveries.json` | Verified delivery records, including a damage report for ORD-103 |
| `data/register.json` | Verified exception-register entries |
| `data/cases.json` | 29-case catalog: paired fact-flips, boundary days 0/14/15/30, adversarial wording invariance, missing/unknown/unavailable sources, negated claims, ambiguous multi-order messages |
| `data/expected.json` | Expected decision + reason code per catalog case, shared by the test suite and the `/tests` page |

## Web Surfaces

- `/` — Guided workbench in three steps: (1) pick one of 29 preset cases or write a custom case (example cases, editable case name, order picker with verified purchase summary, day-jump shortcuts, free-text customer message), (2) set what the records prove via plain-language toggles for order records, exception register, and delivery records, (3) read the plain-English decision with refund-window timeline, claims vs verified facts, step-by-step trace, and live `POST /api/decide` verification with copyable JSON/curl. Results update as inputs change.
- `/tests` — Paired test dashboard: live execution of all 29 catalog cases against `data/expected.json`, paired fact-flip and boundary/invariance highlight cards, outcome filters, expandable JSON per case.
- `POST /api/decide` — the API contract above.

## Testing

Vitest suite: **70 tests, all passing**, across paired/policy cases, the full 29-case catalog, adversarial wording invariance, malformed-input robustness, hardening (invalid/negative dates, negated claims, evidence honesty), and review-fix regressions (API source-injection resistance, scenario coercion, fresh-case authorization/damage phrasings, delivery-unavailable deferral, strict datetime validation, order-ID normalization, thousands-separator amounts). TypeScript strict mode, `tsc --noEmit` clean, production build green.

## Stack and Properties

- Next.js 15.5.31 (App Router), React 19, TypeScript, Tailwind CSS, Zod, Vitest.
- Deterministic and offline by default: no external API keys, no network calls, all actions simulated. Optional LLM claim-extraction/explanation paths exist behind `LLM_EXTRACT=1` / `LLM_EXPLAIN=1` environment flags, are off by default, never receive verified records, never output a decision, and fall back to the deterministic path on any failure. The UI and API do not use them.
- Fail-safe entry points never throw: malformed cases, unknown orders, unavailable sources, and invalid dates all return schema-valid `request_info`/`escalate` outputs with explicit flags.
