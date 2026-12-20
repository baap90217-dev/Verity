import { Decision, Output, ReasonCode } from "./schemas";

export function buildExplanation(params: {
  decision: Decision;
  reason_code: ReasonCode;
  evidence_ids: string[];
  days?: number;
  order_id?: string | null;
  missing_fields?: string[];
  standard_window_days?: number;
  damage_window_days?: number;
  high_value_threshold?: number;
}): string {
  const {
    decision,
    reason_code,
    evidence_ids,
    days,
    order_id,
    missing_fields,
    standard_window_days = 14,
    damage_window_days = 30,
    high_value_threshold = 500
  } = params;
  const cite = evidence_ids.length > 0 ? ` [${evidence_ids.join(", ")}]` : "";
  const ord = order_id ? ` for ${order_id}` : "";

  switch (reason_code) {
    case "WITHIN_WINDOW":
      return `Refund approved${ord}: request is on day ${days}, within the ${standard_window_days}-day policy window.${cite}`;
    case "VERIFIED_EXTENSION":
      return `Refund approved${ord}: verified exception register entry covers day ${days}.${cite}`;
    case "DAMAGE_VERIFIED":
      return `Refund approved${ord}: delivery record confirms damage on arrival within the ${damage_window_days}-day window (day ${days}).${cite}`;
    case "WINDOW_EXPIRED_NO_EXCEPTION":
      return `Refund rejected${ord}: request is on day ${days} (past the ${standard_window_days}-day window) with no verified exception entry.${cite}`;
    case "EXTENSION_DOES_NOT_COVER":
      return `Refund rejected${ord}: verified exception extension does not cover day ${days}.${cite}`;
    case "DAMAGE_NOT_VERIFIED":
      return `Refund rejected${ord}: claimed damage is not supported by delivery records and the ${standard_window_days}-day window has expired (day ${days}).${cite}`;
    case "REGISTER_UNAVAILABLE":
      return `Cannot verify claimed exception${ord} because the exception register is currently unavailable; requesting ${missing_fields?.join(", ") || "exception_register"}.${cite}`;
    case "DELIVERY_RECORDS_UNAVAILABLE":
      return `Cannot verify claimed damage${ord} because delivery records are currently unavailable; requesting ${missing_fields?.join(", ") || "delivery_records"}.${cite}`;
    case "TRANSACTION_UNAVAILABLE":
      return `Cannot evaluate refund${ord} because transaction records are currently unavailable.${cite}`;
    case "MISSING_ORDER_ID":
      return `Cannot evaluate refund: no valid order ID was provided; requesting order_id.${cite}`;
    case "INVALID_REQUEST_DATE":
      return `Cannot evaluate refund${ord}: request_date is missing, malformed, or earlier than the verified purchase date; requesting a valid request_date.${cite}`;
    case "ORDER_NOT_FOUND":
      return `Cannot evaluate refund${ord}: no verified transaction record was found; requesting valid order_id.${cite}`;
    case "CONFLICTING_RECORDS":
      return `Escalated to human review${ord}: verified records conflict or multiple order IDs are ambiguous.${cite}`;
    case "FRAUD_FLAG":
      return `Escalated to human review${ord}: verified transaction record has an active fraud flag.${cite}`;
    case "HIGH_VALUE_REVIEW":
      return `Escalated to human review${ord}: refund amount exceeds the ${high_value_threshold} policy threshold.${cite}`;
    default:
      return `Decision ${decision} (${reason_code})${ord}.${cite}`;
  }
}

/**
 * Optional LLM rewrite gated behind LLM_EXPLAIN=1.
 * Only rewrites from the finalized Output and verifies that every evidence_id
 * remains cited; falls back to the deterministic template on any failure.
 */
export async function rewriteExplanationAsync(output: Output): Promise<string> {
  if (process.env.LLM_EXPLAIN !== "1" || !process.env.LLM_API_KEY) {
    return output.explanation;
  }

  const endpoint = process.env.LLM_API_URL || "https://api.openai.com/v1/chat/completions";
  const model = process.env.LLM_MODEL || "gpt-4o-mini";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.LLM_API_KEY}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "Rewrite this customer support decision explanation in 1-2 clear sentences. You MUST keep the exact decision outcome and cite every evidence ID verbatim."
          },
          {
            role: "user",
            content: JSON.stringify({
              decision: output.decision,
              reason_code: output.reason_code,
              evidence_ids: output.evidence_ids,
              template: output.explanation
            })
          }
        ]
      }),
      signal: controller.signal
    });

    if (!res.ok) return output.explanation;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const rewritten = data?.choices?.[0]?.message?.content?.trim();
    if (!rewritten) return output.explanation;

    // Guardrail: every evidence ID must remain verbatim in the rewritten explanation
    const allIdsPresent = output.evidence_ids.every((id) => rewritten.includes(id));
    return allIdsPresent ? rewritten : output.explanation;
  } catch {
    return output.explanation;
  } finally {
    clearTimeout(timeout);
  }
}
