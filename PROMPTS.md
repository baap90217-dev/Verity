# PROMPTS.md — Build Log

## 1. Initial Architecture & Implementation
- **Prompt:** Project brief for Verity (claim-verification decision engine for Northwind Retail) specifying deterministic rule evaluation, Zod schemas, paired test cases (A1/A2, B, C, D1-D3, E, F, G, H, I, J, K), live scenario toggles UI, and `/api/decide` route.
- **Implementation:** Built pure TypeScript engine under `src/engine/` (`schemas.ts`, `extract.ts`, `facts.ts`, `conflicts.ts`, `decide.ts`, `explain.ts`, `simulate.ts`, `index.ts`) shared by Vitest suites, API route, and Next.js UI.

## 2. Verification & Local Testing Log
- 2026-12-20 review pass: `npm test` 59/59 passed, but `npm run build` failed (tsconfig had no `target`, defaulting to ES5, so `matchAll` iteration in `extract.ts` failed type-checking; Vitest does not type-check). Probing also found: the API accepted caller-injected `body.sources` as verified records, invalid scenario modes discarded the case, damage synonyms ("faulty", "dented", "not only damaged") were missed, delivery-unavailable blocked a verified extension, sloppy datetimes (`2026-11-22T99:99:99`) parsed as valid, lowercase `order_id` was not found, and "$1,200" parsed as 1.
- Fixes applied (see `CHANGES-v3.0.1.md`): tsconfig `target: ES2020`, API ignores `body.sources`, scenario modes coerced, wider damage synonyms + negation exemptions, delivery-unavailable defers to the register path, strict ISO datetime validation, order-ID normalization, thousands-separator amounts, Next.js 14.2.25 -> 14.2.35 (security), shared `data/expected.json` for tests + /tests page, version 3.0.0.
- After fixes: `npm test` 70/70 passed (59 original + 11 regression), `npx tsc --noEmit` clean, `npm run build` passes, live smoke of `/`, `/tests`, and `POST /api/decide` (normal, injected-sources, and invalid-scenario requests) verified locally. Deployment verification: TODO after final push (paste deployed URL + commit hash in README).

## 3. Review pass: bugs found by probing, and fixes
- **Probe:** ran ad-hoc edge cases against the engine (dates, negated wording, unavailable sources).
- **Bug 1:** request dates before the purchase date, or impossible dates such as 2026-02-31, were approved as WITHIN_WINDOW. **Fix:** strict YYYY-MM-DD validation with a round-trip check; negative or invalid days now return `request_info` / `INVALID_REQUEST_DATE`.
- **Bug 2:** negated wording ("not damaged", "undamaged", "No manager approved this") created claims. **Fix:** negation check in `extract.ts`.
- **Bug 3:** with the register unavailable and no exception claimed, the output cited a fabricated `REG-NONE` ID. **Fix:** `REG-NONE` is only cited when the register was actually checked; otherwise a `register_unavailable` flag is emitted.
- **Tests:** added `tests/hardening.test.ts`; suite went from 14 to 22 passing.

## 4. Engine & UI Upgrade Pass (v2)
- **Prompt:** Asked to make the engine stronger and the UI more comprehensive while preserving all prior hardening bug fixes.
- **Engine upgrades:**
  - Policy thresholds (`14`, `30`, `500`) now read directly from `data/policy.json` via `getPolicyConfig()`.
  - Multi-match negation scanning in `extract.ts`, natural date parsing (`MM/DD/YYYY`, `Nov 15, 2026`), and diagnostic tagging of adversarial pressure spans (`type: "other"`, `verified: false`).
  - Added optional env-gated `extractClaimsAsync` (`LLM_EXTRACT=1`) and `rewriteExplanationAsync` (`LLM_EXPLAIN=1`) with Zod validation, timeouts, and automatic fallback.
  - Added verified-vs-verified conflict detection for delivery and exception register records, ambiguous multi-order-ID escalation, and honest handling of verified damage past day 30 (`damage_window_expired`).
  - Added `runWithTrace()` to expose a step-by-step deterministic evaluation trace without altering the strict `OutputSchema` contract.
- **UI upgrades:**
  - Added collapsible Policy Packet inspector, one-click adversarial wording stress-test presets, all 3 verified source toggles (Transactions, Register, Deliveries), visual Refund Window Timeline bar, step-by-step Deterministic Evaluation Trace, and live `POST /api/decide` verification with copyable JSON/`curl`.
  - Upgraded `/tests` into an interactive dashboard with Paired Diff & Invariance highlight cards, outcome filters, and expandable JSON drawers.

## 5. Expanded Case Catalog (v3)
- **Prompt:** Add more cases and different situations across the catalog, UI, and test suite.
- **Changes:**
  - Expanded `data/transactions.json` with exact `$500` threshold order (`ORD-108`) and amount-conflicting records (`ORD-109` / `TXN-109A` vs `TXN-109B`).
  - Expanded `data/cases.json` from 12 to 29 cases covering same-day Day 0 (`J0`), Day 14/15 boundaries (`J14`/`J15`), adversarial wording invariance (`G1`/`G2`), exact `$500` threshold (`P1`), missing/unknown/unavailable sources (`K1`/`K2`/`K3`), invalid earlier request date (`L1`), negated vs multi-clause damage (`M1`/`M2`), Day 30/35 damage boundaries (`N1`/`N2`), ambiguous multi-order message (`O1`), and honest register-unavailable rejection (`Q1`).
  - Wired `transactions_mode` into the UI preset picker and `/tests` dashboard, and added `tests/cases-catalog.test.ts` to verify all 29 cases in Vitest.

## 6. Judging-criteria pass: live deploy + fresh cases
- **Criteria received:** live reachable host required (README-only demo does not count); qualifying cases up to 50 pts, fresh live cases up to 20, judges up to 10 each for product judgment, prompting skill, polish/deploy.
- **Steering decision:** because fresh cases reward wording robustness, probed 12 manager-claim phrasings and 12 damage phrasings the catalog never uses. Result: 9/12 authorization phrasings missed (e.g. "customer care assured me", "pre-approved", "granted me extra time", "told I have 30 days") — which flips register-unavailable cases from request_info to reject — and 4/12 damage phrasings missed ("doesn't turn on", "a dent", "a scratch", "in pieces").
- **Fix:** targeted extra authorization patterns (with a guard so "told I have 14 days" is NOT an exception claim) and wider damage synonyms, each with regression tests. Rejected the broader alternative of enabling the LLM extractor for the live API: deterministic behavior is the product claim, and an env-gated model would make fresh-case results non-reproducible.
- **Result:** 70/70 tests passing. Also added a "Custom case — write your own" option to the workbench (blank case, editable Case ID, valid-order hint, copy-curl now uses the live origin) so judges can write and test a fresh case directly on the site. Deploy target: Vercel (connect account, deploy this repo, verify `/`, `/tests`, and `POST /api/decide` on the live URL, then paste URL + commit hash into README).

## 7. Amplify deployment fix: Next.js upgrade
- **Failure:** first AWS Amplify deploy failed in `@aws-amplifygen3/adapter-nextjs`: "Next.js 14.2.35 is below the supported range (>=15.5.15 <16 || >=16.2.0). Upgrade Next.js."
- **Fix:** upgraded `next` 14.2.35 -> 15.5.31 (latest 15.5.x, inside the adapter's supported range) with React 18 -> 19 and matching `@types/react(-dom)` 19. No code changes were needed: no async request APIs, no `output: 'export'`, route handler unchanged.
- **Verified locally before pushing:** `tsc --noEmit` clean, 70/70 tests, production build green, live smoke of `/`, `/tests`, and `POST /api/decide` on the Next 15 build.

## 8. UI pass: guided custom sessions
- **Prompt:** make the UI better and custom sessions easier and more understandable.
- **Changes:** three-step guided flow (pick/write a case → set what the records prove → read the decision); Preset/Custom tabs with a custom-case guide and one-click example cases (plain refund, manager promise, arrived damaged, threats); plain-language labels throughout ("What the customer says — not trusted", "No extension on file", "Damage report on file"); order picker with verified purchase summary; Day 10/14/15/21/30 jump shortcuts; plain-English verdict ("Reject the refund — past 14 days, and no verified exception on file") with the reason code kept as a technical tag. Engine and API unchanged; 70/70 tests still passing. Follow-up: the customer description is editable in every case (preset or custom) as a draft; editing marks the shown decision as stale with a banner, and the **Re-evaluate case** button (or Ctrl+Enter) applies the new description through the same engine requirements — claims still unverified, verified facts and policy unchanged. Presets, examples, and wording stress-tests apply immediately.
