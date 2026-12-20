import { NextRequest, NextResponse } from "next/server";
import { buildScenarioSources, OutputSchema, run } from "@/engine";

export async function POST(req: NextRequest) {
  let caseInput = {
    case_id: "MALFORMED_JSON",
    message: "",
    request_date: "2026-11-22",
    order_id: null as string | null
  };
  try {
    const body = await req.json();
    const safeBody = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    caseInput = {
      case_id: typeof safeBody.case_id === "string" ? safeBody.case_id : "API",
      message: typeof safeBody.message === "string" ? safeBody.message : "",
      request_date:
        typeof safeBody.request_date === "string" ? safeBody.request_date : "2026-11-22",
      order_id: typeof safeBody.order_id === "string" ? safeBody.order_id : null
    };

    // Trust boundary: verified records come only from the server-side data
    // packet, shaped by the documented scenario toggles. Any caller-supplied
    // `sources` in the request body are ignored — a requester must never be
    // able to inject their own "verified" transaction/register/delivery rows.
    // With no scenario, the engine uses the server-side default records.
    const scenario =
      safeBody.scenario && typeof safeBody.scenario === "object" && !Array.isArray(safeBody.scenario)
        ? safeBody.scenario
        : undefined;
    const sources = scenario ? buildScenarioSources(caseInput.order_id, scenario) : undefined;

    const output = run(caseInput, sources);
    return NextResponse.json(OutputSchema.parse(output), { status: 200 });
  } catch {
    const fallback = run({ case_id: caseInput.case_id, message: "", order_id: null });
    return NextResponse.json(fallback, { status: 200 });
  }
}
