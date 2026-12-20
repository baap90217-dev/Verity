# Verity — Claim-Verification Decision Engine

Deterministic refund decision engine for **Northwind Retail** (fictional). Separates unverified requester claims (`source="requester"`, `verified=false`) from verified records (`source="verified"`), evaluates policy strictly in TypeScript, and returns a Zod-validated decision.

## Live Demo
> **TODO before submission:** Paste the live Vercel URL here after deploying (a README-only demo does not count).

## Deployed Commit Hash
> **TODO before submission:** Run `git rev-parse HEAD` after your final push and paste the commit hash here.

## Quick Start (No API Key Required)
```bash
npm install
npm test
npm run dev
```

## Deploy (Vercel)
No environment variables or API keys are needed.
1. Push this folder to a GitHub repo (root of the repo = this folder, so `package.json` is at the top level).
2. On [vercel.com](https://vercel.com): **Add New → Project → Import** that repo. Framework preset: **Next.js** (auto-detected). Leave build/output settings at defaults and click **Deploy**.
3. After it goes live, paste the production URL into **Live Demo** above and the deployed commit hash (`git rev-parse HEAD`) into **Deployed Commit Hash**, then push that README update (Vercel redeploys automatically).
4. Verify the live deployment:
   - Open `/` (Decision Workbench) and `/tests` (should show all cases PASS).
   - `curl -X POST https://<your-app>.vercel.app/api/decide -H "Content-Type: application/json" -d '{"case_id":"A1","message":"manager approved ORD-102","request_date":"2026-11-22","order_id":"ORD-102","scenario":{"register_mode":"empty","delivery_mode":"none"}}'`
     Expected: `"decision":"reject"`, `"reason_code":"WINDOW_EXPIRED_NO_EXCEPTION"`.

## Day Convention
`days_since_purchase = request_date - purchase_date` in whole UTC days (`purchase_date` = day 0).
- Day 14: **approve** (`WITHIN_WINDOW`)
- Day 15: **reject** (`WINDOW_EXPIRED_NO_EXCEPTION`) unless covered by a verified exception or verified damage report.

## API Contract (`POST /api/decide`)
Always returns HTTP `200` with a Zod-validated `Output` JSON object:
- **Input:** `{ case_id, message, request_date, order_id, scenario?: { register_mode, delivery_mode } }`
- **Output:** `{ case_id, decision, reason_code, evidence_ids, missing_fields, flags, claims, verified_facts, explanation, simulated_action }`

## Disclosures
- Built with Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, Zod, and Vitest.
- No external API keys or network calls are required; all actions are simulated. (Optional LLM extract/explain paths exist behind `LLM_EXTRACT=1` / `LLM_EXPLAIN=1` env flags and are off by default; the UI and API do not use them.)
- Verified records come only from the server-side data packet. Caller-supplied `sources` in an API request body are ignored; only the documented `scenario` toggles shape the verified sources.
