import { Decision } from "./schemas";

export function emitSimulatedAction(
  decision: Decision,
  missingFields: string[] = []
): string {
  switch (decision) {
    case "approve":
      return "refund_issued(simulated)";
    case "reject":
      return "send_rejection_notice(simulated)";
    case "request_info":
      return `request_info_sent(simulated, fields=[${missingFields.join(", ")}])`;
    case "escalate":
      return "escalated_to_human(simulated)";
  }
}
