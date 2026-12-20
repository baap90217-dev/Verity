# Changes in this corrected zip (v3.0.1 review fixes, 2026-12-20)

Blockers
- tsconfig.json: added "target": "ES2020" — production build now passes (was failing on matchAll iteration).
- src/app/api/decide/route.ts: caller-supplied `body.sources` are ignored; verified records come only from the server-side data packet + documented scenario toggles. No-scenario requests still use server defaults.
- next 14.2.25 -> 14.2.35 (security), then 15.5.31 + React 19 for AWS Amplify adapter support (>=15.5.15), package-lock.json refreshed.

Probe bugs
- Invalid scenario modes are coerced to defaults instead of throwing and losing case_id.
- Damage extraction: added faulty/dented/torn/leaking/scratched/malfunctioning/dead on arrival/not working (+ variants); "not only damaged" no longer treated as negated.
- Delivery-records-unavailable now defers to the exception-register path: a covering verified extension approves; otherwise request_info as before.
- request_date validation: only plain YYYY-MM-DD or a real ISO datetime (2026-11-22T99:99:99 and trailing garbage rejected).
- Explicit order_id is normalized to uppercase (ord-102 resolves).
- Amounts with thousands separators parse correctly ($1,200 = 1200).

Hygiene
- package.json version 1.0.0 -> 3.0.0.
- Expected catalog outcomes live once in data/expected.json, shared by tests and the /tests page; a case with no expected entry now counts as FAIL there.
- README disclosure corrected re optional env-gated LLM paths; PROMPTS.md verification log filled with real results.
- Workbench: "Custom case — write your own" preset with editable Case ID and valid-order hint; copy-curl uses the current origin.
- Added tests/review-fixes.test.ts (11 regression tests). Suite: 70/70 passing; tsc clean; build passes.

Still yours to do before submitting
- Push, deploy, then paste the deployed commit hash into README (TODO left in place) and verify the live URL.
