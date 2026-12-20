import {
  CaseInput,
  CaseInputSchema,
  Output,
  OutputSchema,
  SourcesInput,
  SourcesInputSchema
} from "./schemas";
import { evaluateCaseWithTrace, EvaluationWithTrace } from "./decide";
import { getPolicyConfig, getPolicyPacket, loadDefaultRecords } from "./facts";

export * from "./schemas";
export { extractClaims, extractClaimsAsync } from "./extract";
export { rewriteExplanationAsync } from "./explain";
export { daysSincePurchase } from "./decide";
export { getPolicyConfig, getPolicyPacket, loadDefaultRecords };
export type { EvaluationWithTrace };

export type TransactionsMode = "available" | "unavailable";
export type RegisterMode = "empty" | "ext_30" | "ext_18" | "unavailable";
export type DeliveryMode = "damage_report" | "none" | "unavailable";

export function buildScenarioSources(
  orderId: string | null | undefined,
  scenario?: {
    transactions_mode?: TransactionsMode;
    register_mode?: RegisterMode;
    delivery_mode?: DeliveryMode;
  }
): SourcesInput {
  const defaults = loadDefaultRecords();
  // Coerce unknown mode values to defaults instead of throwing on Zod parse:
  // scenario modes arrive from the public API and must never lose the case.
  const txMode: TransactionsMode =
    scenario?.transactions_mode === "unavailable" ? "unavailable" : "available";
  const regMode: RegisterMode = (["empty", "ext_30", "ext_18", "unavailable"] as const).includes(
    scenario?.register_mode as RegisterMode
  )
    ? (scenario!.register_mode as RegisterMode)
    : "empty";
  const delMode: DeliveryMode = (["damage_report", "none", "unavailable"] as const).includes(
    scenario?.delivery_mode as DeliveryMode
  )
    ? (scenario!.delivery_mode as DeliveryMode)
    : "none";
  orderId = orderId ? orderId.trim().toUpperCase() : orderId;

  let register = defaults.register.filter((r) => r.order_id !== orderId);
  let register_status: "available" | "unavailable" = "available";

  if (regMode === "unavailable") {
    register_status = "unavailable";
  } else if (regMode === "ext_30" && orderId) {
    register = [
      ...register,
      {
        id: `REG-${orderId.replace("ORD-", "")}-30`,
        order_id: orderId,
        valid_through_day: 30,
        authorized_by: "ops_manager",
        reason: "Verified 30-day extension"
      }
    ];
  } else if (regMode === "ext_18" && orderId) {
    register = [
      ...register,
      {
        id: `REG-${orderId.replace("ORD-", "")}-18`,
        order_id: orderId,
        valid_through_day: 18,
        authorized_by: "ops_manager",
        reason: "Verified 18-day extension"
      }
    ];
  }

  let deliveries = defaults.deliveries.filter((d) => d.order_id !== orderId);
  let deliveries_status: "available" | "unavailable" = "available";

  if (delMode === "unavailable") {
    deliveries_status = "unavailable";
  } else if (delMode === "damage_report" && orderId) {
    deliveries = [
      ...deliveries,
      {
        id: `DEL-${orderId.replace("ORD-", "")}`,
        order_id: orderId,
        delivered_date: "2026-11-04",
        damage_report: true,
        notes: "Carrier logged damage on arrival."
      }
    ];
  } else if (delMode === "none" && orderId) {
    deliveries = [
      ...deliveries,
      {
        id: `DEL-${orderId.replace("ORD-", "")}`,
        order_id: orderId,
        delivered_date: "2026-11-04",
        damage_report: false,
        notes: "Delivered intact, no damage reported."
      }
    ];
  }

  return SourcesInputSchema.parse({
    transactions_status: txMode,
    deliveries_status,
    register_status,
    transactions: defaults.transactions,
    deliveries,
    register
  });
}

/**
 * Fail-safe entry point returning both Output and deterministic evaluation trace.
 */
export function runWithTrace(
  rawCase: Partial<CaseInput> | unknown,
  rawSources?: Partial<SourcesInput> | unknown
): EvaluationWithTrace {
  try {
    const parsedCase = CaseInputSchema.safeParse(rawCase ?? {});
    const safeCase: CaseInput = parsedCase.success
      ? parsedCase.data
      : { case_id: "MALFORMED", message: "", request_date: "2026-11-22", order_id: null };

    const parsedSources = rawSources ? SourcesInputSchema.partial().safeParse(rawSources) : null;
    const safeSources = parsedSources?.success ? parsedSources.data : undefined;

    return evaluateCaseWithTrace(safeCase, safeSources);
  } catch {
    const fallbackOutput = OutputSchema.parse({
      case_id: "ERROR_FALLBACK",
      decision: "request_info",
      reason_code: "MISSING_ORDER_ID",
      evidence_ids: [],
      missing_fields: ["order_id"],
      flags: ["engine_fallback: invalid_input"],
      claims: [],
      verified_facts: [],
      explanation: "Input could not be parsed; requesting valid order_id and case payload.",
      simulated_action: "request_info_sent(simulated, fields=[order_id])"
    });
    return {
      output: fallbackOutput,
      trace: [
        {
          step: "Engine Fail-Safe",
          status: "fail",
          detail: "Malformed input triggered fail-safe fallback.",
          evidence_ids: []
        }
      ],
      days: null,
      valid_through_day: null,
      policy_limits: getPolicyConfig()
    };
  }
}

/**
 * Fail-safe entry point. Never throws; always returns a Zod-validated Output.
 */
export function run(
  rawCase: Partial<CaseInput> | unknown,
  rawSources?: Partial<SourcesInput> | unknown
): Output {
  return runWithTrace(rawCase, rawSources).output;
}
