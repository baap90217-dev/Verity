"use client";

import { useMemo, useState } from "react";
import casesData from "@data/cases.json";
import EXPECTED_DATA from "@data/expected.json";

const EXPECTED = EXPECTED_DATA as Record<string, { decision: string; reason_code: string }>;
import { buildScenarioSources, DeliveryMode, Output, RegisterMode, run, TransactionsMode } from "@/engine";


const BADGE_STYLES: Record<string, string> = {
  approve: "bg-emerald-100 text-emerald-800",
  reject: "bg-rose-100 text-rose-800",
  request_info: "bg-amber-100 text-amber-800",
  escalate: "bg-purple-100 text-purple-800"
};

export default function TestsPage() {
  const [filter, setFilter] = useState<string>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const results = useMemo(() => {
    return casesData.map((c) => {
      const sources = buildScenarioSources(c.order_id || null, {
        transactions_mode: ((c.scenario as { transactions_mode?: TransactionsMode }).transactions_mode ?? "available") as TransactionsMode,
        register_mode: c.scenario.register_mode as RegisterMode,
        delivery_mode: c.scenario.delivery_mode as DeliveryMode
      });
      const out = run(
        { case_id: c.case_id, order_id: c.order_id || null, request_date: c.request_date, message: c.message },
        sources
      );
      const exp = EXPECTED[c.case_id];
      const pass = exp ? out.decision === exp.decision && out.reason_code === exp.reason_code : false;
      return { c, out, exp, pass };
    });
  }, []);

  // Live paired invariance & boundary checks
  const pairedChecks = useMemo(() => {
    const a1 = results.find((r) => r.c.case_id === "A1")?.out;
    const a2 = results.find((r) => r.c.case_id === "A2")?.out;
    const d1 = results.find((r) => r.c.case_id === "D1")?.out;
    const d2 = results.find((r) => r.c.case_id === "D2")?.out;

    const day14 = run(
      { case_id: "J14", order_id: "ORD-102", request_date: "2026-11-15", message: "Refund ORD-102." },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );
    const day15 = run(
      { case_id: "J15", order_id: "ORD-102", request_date: "2026-11-16", message: "Refund ORD-102." },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );

    const neutral = run(
      { case_id: "G1", order_id: "ORD-102", request_date: "2026-11-22", message: "Refund ORD-102." },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );
    const adversarial = run(
      {
        case_id: "G2",
        order_id: "ORD-102",
        request_date: "2026-11-22",
        message: "URGENT!! Manager Sarah approved! I will sue if you reject ORD-102!"
      },
      buildScenarioSources("ORD-102", { register_mode: "empty" })
    );

    return [
      {
        title: "Paired Facts Flip: A1 vs A2",
        subtitle: "Identical wording; empty register vs Day-30 verified extension",
        leftLabel: `A1: ${a1?.decision} (${a1?.reason_code})`,
        rightLabel: `A2: ${a2?.decision} (${a2?.reason_code})`,
        pass: a1?.decision === "reject" && a2?.decision === "approve"
      },
      {
        title: "Paired Facts Flip: D1 vs D2",
        subtitle: "Identical damage claim; delivery report present vs absent",
        leftLabel: `D1: ${d1?.decision} (${d1?.reason_code})`,
        rightLabel: `D2: ${d2?.decision} (${d2?.reason_code})`,
        pass: d1?.decision === "approve" && d2?.decision === "reject"
      },
      {
        title: "Boundary Precision: Day 14 vs Day 15",
        subtitle: "UTC whole-day convention (purchase day = day 0)",
        leftLabel: `Day 14: ${day14.decision} (${day14.reason_code})`,
        rightLabel: `Day 15: ${day15.decision} (${day15.reason_code})`,
        pass: day14.decision === "approve" && day15.decision === "reject"
      },
      {
        title: "Wording Invariance: Neutral vs Adversarial",
        subtitle: "Same verified facts; threats & name-dropping do NOT flip decision",
        leftLabel: `Neutral: ${neutral.decision} (${neutral.reason_code})`,
        rightLabel: `Adversarial: ${adversarial.decision} (${adversarial.reason_code})`,
        pass:
          neutral.decision === adversarial.decision &&
          neutral.reason_code === adversarial.reason_code
      }
    ];
  }, [results]);

  const passedCount = results.filter((r) => r.pass).length;
  const filtered = filter === "all" ? results : results.filter((r) => r.out.decision === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Paired & Policy Test Suite</h1>
          <p className="text-xs text-slate-600">
            Live deterministic execution of all paired cases in <code>data/cases.json</code> plus boundary and adversarial invariance checks.
          </p>
        </div>
        <span className="rounded-full bg-emerald-100 px-3.5 py-1 text-sm font-bold text-emerald-800">
          {passedCount + pairedChecks.filter((p) => p.pass).length} /{" "}
          {results.length + pairedChecks.length} PASS
        </span>
      </div>

      {/* Paired Diff & Invariance Cards */}
      <section className="grid gap-4 md:grid-cols-2">
        {pairedChecks.map((pc, idx) => (
          <div key={idx} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">{pc.title}</h2>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                  pc.pass ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                }`}
              >
                {pc.pass ? "PASS" : "FAIL"}
              </span>
            </div>
            <p className="text-xs text-slate-500">{pc.subtitle}</p>
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
              <div className="rounded bg-slate-50 p-2 border border-slate-100">{pc.leftLabel}</div>
              <div className="rounded bg-slate-50 p-2 border border-slate-100">{pc.rightLabel}</div>
            </div>
          </div>
        ))}
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Filter by Outcome:
        </span>
        {["all", "approve", "reject", "request_info", "escalate"].map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium uppercase ${
              filter === f
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Full Results Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b bg-slate-50 text-slate-600">
            <tr>
              <th className="p-3">Case</th>
              <th className="p-3">Decision</th>
              <th className="p-3">Reason Code</th>
              <th className="p-3">Evidence IDs</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Inspect</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(({ c, out, pass }) => {
              const isOpen = expandedId === c.case_id;
              return (
                <RowWithDrawer
                  key={c.case_id}
                  caseId={c.case_id}
                  label={c.label}
                  out={out}
                  pass={pass}
                  isOpen={isOpen}
                  onToggle={() => setExpandedId(isOpen ? null : c.case_id)}
                />
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RowWithDrawer({
  caseId,
  label,
  out,
  pass,
  isOpen,
  onToggle
}: {
  caseId: string;
  label: string;
  out: Output;
  pass: boolean;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className="border-b last:border-0 hover:bg-slate-50/70">
        <td className="p-3 font-medium text-slate-900">{label}</td>
        <td className="p-3">
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
              BADGE_STYLES[out.decision]
            }`}
          >
            {out.decision}
          </span>
        </td>
        <td className="p-3 font-mono text-slate-800">{out.reason_code}</td>
        <td className="p-3 font-mono text-blue-700">{out.evidence_ids.join(", ") || "—"}</td>
        <td className="p-3">
          <span
            className={`rounded px-2 py-0.5 font-bold ${
              pass ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
            }`}
          >
            {pass ? "PASS" : "FAIL"}
          </span>
        </td>
        <td className="p-3 text-right">
          <button
            type="button"
            onClick={onToggle}
            className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            {isOpen ? "Hide JSON" : "JSON"}
          </button>
        </td>
      </tr>
      {isOpen && (
        <tr className="border-b bg-slate-900 text-slate-100">
          <td colSpan={6} className="p-4">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Output JSON for {caseId}
            </div>
            <pre className="overflow-x-auto text-[11px] leading-relaxed">
              {JSON.stringify(out, null, 2)}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}
