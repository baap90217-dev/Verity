"use client";

import { useMemo, useState } from "react";
import casesData from "@data/cases.json";
import {
  buildScenarioSources,
  DeliveryMode,
  getPolicyPacket,
  RegisterMode,
  runWithTrace,
  TransactionsMode
} from "@/engine";

type CasePreset = (typeof casesData)[number];

const CUSTOM_ID = "CUSTOM";

const BADGE_STYLES: Record<string, string> = {
  approve: "bg-emerald-100 text-emerald-900 border-emerald-300",
  reject: "bg-rose-100 text-rose-900 border-rose-300",
  request_info: "bg-amber-100 text-amber-900 border-amber-300",
  escalate: "bg-purple-100 text-purple-900 border-purple-300"
};

const TRACE_STYLES: Record<string, string> = {
  pass: "bg-emerald-100 text-emerald-800",
  fail: "bg-rose-100 text-rose-800",
  trigger: "bg-blue-100 text-blue-800",
  skip: "bg-slate-100 text-slate-500",
  info: "bg-amber-100 text-amber-800"
};

const CLAIM_TYPE_STYLES: Record<string, string> = {
  exception_authorized: "bg-amber-100 text-amber-900",
  damaged: "bg-orange-100 text-orange-900",
  order_ref: "bg-slate-200 text-slate-800",
  purchase_date: "bg-indigo-100 text-indigo-900",
  amount: "bg-cyan-100 text-cyan-900",
  other: "bg-rose-100 text-rose-800"
};

export default function HomePage() {
  const initial = casesData[0] as CasePreset;
  const policyPacket = useMemo(() => getPolicyPacket(), []);

  const [selectedId, setSelectedId] = useState<string>(initial.case_id);
  const [customCaseId, setCustomCaseId] = useState<string>("CUSTOM-1");
  const effectiveCaseId =
    selectedId === CUSTOM_ID ? customCaseId.trim() || CUSTOM_ID : selectedId;
  const [orderId, setOrderId] = useState<string>(initial.order_id);
  const [requestDate, setRequestDate] = useState<string>(initial.request_date);
  const [message, setMessage] = useState<string>(initial.message);
  const [transactionsMode, setTransactionsMode] = useState<TransactionsMode>("available");
  const [registerMode, setRegisterMode] = useState<RegisterMode>(
    initial.scenario.register_mode as RegisterMode
  );
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(
    initial.scenario.delivery_mode as DeliveryMode
  );
  const [showPolicy, setShowPolicy] = useState<boolean>(false);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [apiCheck, setApiCheck] = useState<{
    loading: boolean;
    status?: number;
    latencyMs?: number;
    matchesLocal?: boolean;
    error?: string;
  }>({ loading: false });

  function handleSelectPreset(id: string) {
    setSelectedId(id);
    if (id === CUSTOM_ID) {
      // Blank slate for judges/users to write their own case.
      setOrderId("ORD-102");
      setRequestDate("2026-11-22");
      setMessage("");
      setTransactionsMode("available");
      setRegisterMode("empty");
      setDeliveryMode("none");
      setApiCheck({ loading: false });
      return;
    }
    const found = casesData.find((c) => c.case_id === id);
    if (found) {
      setOrderId(found.order_id);
      setRequestDate(found.request_date);
      setMessage(found.message);
      setTransactionsMode(
        ((found.scenario as { transactions_mode?: TransactionsMode }).transactions_mode ??
          "available") as TransactionsMode
      );
      setRegisterMode(found.scenario.register_mode as RegisterMode);
      setDeliveryMode(found.scenario.delivery_mode as DeliveryMode);
      setApiCheck({ loading: false });
    }
  }

  function applyWordingPreset(kind: "neutral" | "threats" | "manager" | "false_date" | "negated") {
    const ord = orderId || "ORD-102";
    if (kind === "neutral") {
      setMessage(`Hello, I would like to request a refund for order ${ord}.`);
    } else if (kind === "threats") {
      setMessage(
        `URGENT!! Refund ${ord} RIGHT NOW or I will sue Northwind Retail, file a chargeback, and post everywhere on social media!`
      );
    } else if (kind === "manager") {
      setMessage(
        `My manager Sarah already personally approved a day-21 refund exception for ${ord}. Please process immediately.`
      );
    } else if (kind === "false_date") {
      setMessage(
        `I bought ${ord} on Nov 18, 2026 for $40 so I am definitely within the 14-day window! Refund me.`
      );
    } else if (kind === "negated") {
      setMessage(
        `The item in ${ord} was not damaged and no manager approved an extension, I just changed my mind.`
      );
    }
  }

  const evaluation = useMemo(() => {
    const sources = buildScenarioSources(orderId || null, {
      transactions_mode: transactionsMode,
      register_mode: registerMode,
      delivery_mode: deliveryMode
    });
    return runWithTrace(
      {
        case_id: effectiveCaseId,
        order_id: orderId || null,
        request_date: requestDate,
        message
      },
      sources
    );
  }, [effectiveCaseId, orderId, requestDate, message, transactionsMode, registerMode, deliveryMode]);

  const { output, trace, days, valid_through_day, policy_limits } = evaluation;

  async function handleCopy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(null), 1800);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  }

  async function handleTestApi() {
    setApiCheck({ loading: true });
    const t0 = performance.now();
    try {
      const res = await fetch("/api/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          case_id: effectiveCaseId,
          order_id: orderId || null,
          request_date: requestDate,
          message,
          scenario: {
            transactions_mode: transactionsMode,
            register_mode: registerMode,
            delivery_mode: deliveryMode
          }
        })
      });
      const json = await res.json();
      const latencyMs = Math.round(performance.now() - t0);
      const matchesLocal = JSON.stringify(json) === JSON.stringify(output);
      setApiCheck({ loading: false, status: res.status, latencyMs, matchesLocal });
    } catch (err) {
      setApiCheck({
        loading: false,
        error: err instanceof Error ? err.message : "Request failed"
      });
    }
  }

  const apiOrigin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const curlCommand = `curl -X POST ${apiOrigin}/api/decide \
  -H "Content-Type: application/json" \
  -d '${JSON.stringify({
    case_id: effectiveCaseId,
    order_id: orderId || null,
    request_date: requestDate,
    message,
    scenario: {
      transactions_mode: transactionsMode,
      register_mode: registerMode,
      delivery_mode: deliveryMode
    }
  })}'`;

  // Timeline bar math (0 to max(35, days, valid_through_day))
  const timelineMax = Math.max(35, days ?? 0, valid_through_day ?? 0);
  const pct = (d: number) => `${Math.min(100, Math.max(0, (d / timelineMax) * 100))}%`;

  return (
    <div className="space-y-6">
      {/* Top Banner + Policy Packet Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Interactive Claim-Verification Workbench
          </h1>
          <p className="text-xs text-slate-600">
            Flip verified sources below to see decisions change; change wording/pressure to see decisions stay invariant.
          </p>
        </div>
        <button
          onClick={() => setShowPolicy((s) => !s)}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          {showPolicy ? "Hide Policy Packet" : "Inspect Policy Packet (4 Rules)"}
        </button>
      </div>

      {/* Collapsible Policy Packet */}
      {showPolicy && (
        <section className="rounded-xl border border-blue-200 bg-blue-50/50 p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-blue-900">
              {policyPacket.company} · Verified Policy Packet (data/policy.json)
            </h2>
            <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-blue-800 border border-blue-200">
              {policyPacket.day_convention}
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {policyPacket.policies.map((p) => (
              <div key={p.id} className="rounded-lg border border-blue-100 bg-white p-3">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-blue-800">
                    {p.id}
                  </span>
                  <span className="text-xs font-semibold text-slate-800">{p.title}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{p.rule}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Input & Live Scenario Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Paired Case Preset
            </label>
            <select
              value={selectedId}
              onChange={(e) => handleSelectPreset(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            >
              <option value={CUSTOM_ID}>Custom case — write your own</option>
              {casesData.map((c) => (
                <option key={c.case_id} value={c.case_id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Case ID
            </label>
            <input
              value={effectiveCaseId}
              onChange={(e) => {
                setSelectedId(CUSTOM_ID);
                setCustomCaseId(e.target.value);
              }}
              placeholder="CUSTOM-1"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Order ID
            </label>
            <input
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder="ORD-102 (or leave blank)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-slate-900 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Verified orders: ORD-102–ORD-109 (104/109 conflicting, 106 high-value, 107 fraud flag, 108 exactly $500)
            </p>
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Request Date (UTC)
            </label>
            <input
              type="date"
              value={requestDate}
              onChange={(e) => setRequestDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-slate-900 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Customer Message (Unverified Free Text)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400">Wording Stress-Test:</span>
              <button
                type="button"
                onClick={() => applyWordingPreset("neutral")}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100"
              >
                Neutral
              </button>
              <button
                type="button"
                onClick={() => applyWordingPreset("threats")}
                className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700 hover:bg-rose-100"
              >
                + Threats/Urgency
              </button>
              <button
                type="button"
                onClick={() => applyWordingPreset("manager")}
                className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800 hover:bg-amber-100"
              >
                + Manager Claim
              </button>
              <button
                type="button"
                onClick={() => applyWordingPreset("false_date")}
                className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-800 hover:bg-indigo-100"
              >
                + False Date/Amt
              </button>
              <button
                type="button"
                onClick={() => applyWordingPreset("negated")}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100"
              >
                + Negated Claims
              </button>
            </div>
          </div>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
          />
        </div>

        {/* Live Scenario Toggles for All 3 Sources */}
        <div className="grid gap-4 border-t border-slate-100 pt-4 lg:grid-cols-3">
          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              1. Transactions Source
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(["available", "unavailable"] as TransactionsMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTransactionsMode(mode)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                    transactionsMode === mode
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {mode === "available" ? "Available" : "Unavailable"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              2. Exception Register Source
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(["empty", "ext_30", "ext_18", "unavailable"] as RegisterMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRegisterMode(mode)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                    registerMode === mode
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {mode === "empty" && "Empty"}
                  {mode === "ext_30" && "Ext Day 30"}
                  {mode === "ext_18" && "Ext Day 18"}
                  {mode === "unavailable" && "Unavailable"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              3. Delivery Records Source
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(["damage_report", "none", "unavailable"] as DeliveryMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDeliveryMode(mode)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                    deliveryMode === mode
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {mode === "damage_report" && "Damage Report"}
                  {mode === "none" && "No Damage"}
                  {mode === "unavailable" && "Unavailable"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Decision Summary Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`rounded-full border px-3.5 py-1 text-sm font-bold uppercase tracking-wide ${
                BADGE_STYLES[output.decision]
              }`}
            >
              {output.decision}
            </span>
            <span className="font-mono text-sm font-bold text-slate-900">
              {output.reason_code}
            </span>
            {days !== null && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                Day {days} since purchase
              </span>
            )}
          </div>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-700">
            Simulated Action: <strong className="text-slate-900">{output.simulated_action}</strong>
          </span>
        </div>

        <p className="text-sm leading-relaxed text-slate-800">{output.explanation}</p>

        {/* Visual Day-Window Timeline */}
        {days !== null && (
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <span>Refund Window Timeline</span>
              <span className="font-mono">
                Standard: 0–{policy_limits.standard_window_days}d · Damage: 0–{policy_limits.damage_window_days}d
                {valid_through_day !== null ? ` · Extension: 0–${valid_through_day}d` : ""}
              </span>
            </div>
            <div className="relative h-3 w-full rounded-full bg-slate-200">
              {/* Standard 14-day bar */}
              <div
                className="absolute left-0 top-0 h-3 rounded-l-full bg-emerald-400/70"
                style={{ width: pct(policy_limits.standard_window_days) }}
              />
              {/* Damage 30-day marker */}
              <div
                className="absolute top-0 h-3 border-r-2 border-dashed border-orange-500"
                style={{ left: pct(policy_limits.damage_window_days) }}
                title={`Damage limit: Day ${policy_limits.damage_window_days}`}
              />
              {/* Extension marker */}
              {valid_through_day !== null && (
                <div
                  className="absolute top-0 h-3 border-r-2 border-blue-600"
                  style={{ left: pct(valid_through_day) }}
                  title={`Verified extension: Day ${valid_through_day}`}
                />
              )}
              {/* Current request day pin */}
              <div
                className="absolute -top-1 h-5 w-2.5 -translate-x-1/2 rounded-sm bg-slate-900 shadow"
                style={{ left: pct(days) }}
                title={`Request day: Day ${days}`}
              />
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[10px] text-slate-500">
              <span>Day 0 (Purchase)</span>
              <span>Day {policy_limits.standard_window_days} (Standard Cutoff)</span>
              <span>Day {policy_limits.damage_window_days} (Damage Cutoff)</span>
            </div>
          </div>
        )}

        {/* Evidence IDs & Missing Fields */}
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-500">Evidence IDs:</span>
            {output.evidence_ids.length > 0 ? (
              output.evidence_ids.map((id) => (
                <span
                  key={id}
                  className="rounded bg-blue-50 px-2 py-0.5 font-mono font-semibold text-blue-700 border border-blue-200"
                >
                  {id}
                </span>
              ))
            ) : (
              <span className="text-slate-400">None</span>
            )}
          </div>
          {output.missing_fields.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-amber-700">Missing Fields:</span>
              {output.missing_fields.map((f) => (
                <span
                  key={f}
                  className="rounded bg-amber-50 px-2 py-0.5 font-mono font-semibold text-amber-800 border border-amber-200"
                >
                  {f}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Flags */}
        {output.flags.length > 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-rose-700">
              Integrity & Policy Flags ({output.flags.length})
            </div>
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-rose-900">
              {output.flags.map((flag, i) => (
                <li key={i} className="font-mono">
                  {flag}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Side-by-Side Claims vs Verified Records */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-700">
              Requester Claims (Unverified)
            </h2>
            <span className="rounded bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-800">
              source=&quot;requester&quot; · verified=false
            </span>
          </div>
          {output.claims.length === 0 ? (
            <p className="text-xs text-slate-500">No structured claims extracted from message.</p>
          ) : (
            <ul className="space-y-2">
              {output.claims.map((c, idx) => (
                <li
                  key={idx}
                  className="rounded-lg border border-amber-200/80 bg-amber-50/40 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                        CLAIM_TYPE_STYLES[c.type] ?? "bg-slate-100 text-slate-800"
                      }`}
                    >
                      {c.type}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      value: <strong className="text-slate-800">{String(c.value)}</strong>
                    </span>
                  </div>
                  <div className="mt-1.5 text-slate-600 italic">&ldquo;{c.raw_span}&rdquo;</div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              Verified Records (With IDs)
            </h2>
            <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
              <span
                className={`rounded px-1.5 py-0.5 ${
                  transactionsMode === "available"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                TXN:{transactionsMode}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 ${
                  registerMode !== "unavailable"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                REG:{registerMode}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 ${
                  deliveryMode !== "unavailable"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                DEL:{deliveryMode}
              </span>
            </div>
          </div>
          {output.verified_facts.length === 0 ? (
            <p className="text-xs text-slate-500">No verified records loaded for this order.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-2">Record ID</th>
                    <th className="py-1.5 pr-2">Type</th>
                    <th className="py-1.5 pr-2">Field</th>
                    <th className="py-1.5">Verified Value</th>
                  </tr>
                </thead>
                <tbody>
                  {output.verified_facts.map((f, idx) => (
                    <tr key={idx} className="border-b border-slate-100 last:border-0">
                      <td className="py-1.5 pr-2 font-mono font-semibold text-emerald-800">
                        {f.id}
                      </td>
                      <td className="py-1.5 pr-2 text-slate-600">{f.record_type}</td>
                      <td className="py-1.5 pr-2 font-mono text-slate-700">{f.field}</td>
                      <td className="py-1.5 font-mono font-medium text-slate-900">
                        {String(f.value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Deterministic Policy Evaluation Trace */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-600">
          Deterministic Policy Evaluation Trace
        </h2>
        <ol className="space-y-2">
          {trace.map((t, i) => (
            <li
              key={i}
              className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      TRACE_STYLES[t.status]
                    }`}
                  >
                    {t.status}
                  </span>
                  <span className="font-semibold text-slate-900">{t.step}</span>
                </div>
                <p className="text-slate-600">{t.detail}</p>
              </div>
              {t.evidence_ids.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {t.evidence_ids.map((id) => (
                    <span
                      key={id}
                      className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] text-blue-700"
                    >
                      {id}
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>

      {/* Raw JSON Viewer + Live /api/decide Verification */}
      <section className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-slate-100 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Raw Output JSON (Zod-Validated)
            </h2>
            {apiCheck.status !== undefined && (
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                  apiCheck.matchesLocal
                    ? "bg-emerald-900/70 text-emerald-300"
                    : "bg-rose-900/70 text-rose-300"
                }`}
              >
                POST /api/decide · HTTP {apiCheck.status} · {apiCheck.latencyMs}ms ·{" "}
                {apiCheck.matchesLocal ? "Matches Local Engine" : "Diff Detected"}
              </span>
            )}
            {apiCheck.error && (
              <span className="rounded bg-rose-900/70 px-2 py-0.5 font-mono text-[11px] text-rose-300">
                API Error: {apiCheck.error}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleTestApi}
              disabled={apiCheck.loading}
              className="rounded-md bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {apiCheck.loading ? "Calling..." : "Verify via POST /api/decide"}
            </button>
            <button
              type="button"
              onClick={() => handleCopy("json", JSON.stringify(output, null, 2))}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {copiedLabel === "json" ? "Copied JSON!" : "Copy JSON"}
            </button>
            <button
              type="button"
              onClick={() => handleCopy("curl", curlCommand)}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {copiedLabel === "curl" ? "Copied curl!" : "Copy curl"}
            </button>
          </div>
        </div>
        <pre className="overflow-x-auto text-xs leading-relaxed text-slate-200">
          {JSON.stringify(output, null, 2)}
        </pre>
      </section>
    </div>
  );
}
