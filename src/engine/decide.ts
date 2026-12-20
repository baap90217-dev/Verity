import {
  CaseInput,
  Claim,
  Decision,
  Fact,
  Output,
  OutputSchema,
  ReasonCode,
  SourcesInput,
  TraceStep
} from "./schemas";
import { extractClaims } from "./extract";
import {
  deliveryToFacts,
  getPolicyConfig,
  registerToFacts,
  resolveRecords,
  transactionToFacts
} from "./facts";
import {
  checkVerifiedDeliveryConflicts,
  checkVerifiedRegisterConflicts,
  checkVerifiedTransactionConflicts,
  compareClaimsWithTransaction
} from "./conflicts";
import { buildExplanation } from "./explain";
import { emitSimulatedAction } from "./simulate";

export interface EvaluationWithTrace {
  output: Output;
  trace: TraceStep[];
  days: number | null;
  valid_through_day: number | null;
  policy_limits: {
    standard_window_days: number;
    damage_window_days: number;
    high_value_threshold: number;
  };
}

/**
 * Day convention: days_since_purchase = request_date - purchase_date in whole UTC days.
 * Purchase day = day 0.
 */
function parseStrictDate(value: string): number {
  if (typeof value !== "string") return NaN;
  const m = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!m) return NaN;
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] ?? 0) > 59)) {
    return NaN;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return NaN;
  }
  return ms;
}

export function daysSincePurchase(requestDate: string, purchaseDate: string): number {
  const reqMs = parseStrictDate(requestDate);
  const purMs = parseStrictDate(purchaseDate);
  if (Number.isNaN(reqMs) || Number.isNaN(purMs)) return NaN;
  return Math.floor((reqMs - purMs) / (1000 * 60 * 60 * 24));
}

export function evaluateCaseWithTrace(
  caseInput: CaseInput,
  sourcesInput?: Partial<SourcesInput>
): EvaluationWithTrace {
  const policy = getPolicyConfig();
  const case_id = caseInput.case_id || "CUSTOM";
  const claims = extractClaims(caseInput.message || "");
  const txStatus = sourcesInput?.transactions_status ?? "available";
  const delStatus = sourcesInput?.deliveries_status ?? "available";
  const regStatus = sourcesInput?.register_status ?? "available";
  const trace: TraceStep[] = [];
  let resolvedDays: number | null = null;
  let validThroughDay: number | null = null;

  const finalize = (params: {
    decision: Decision;
    reason_code: ReasonCode;
    evidence_ids: string[];
    missing_fields?: string[];
    flags?: string[];
    verified_facts: Fact[];
    days?: number;
    order_id?: string | null;
  }): EvaluationWithTrace => {
    const missing_fields = params.missing_fields ?? [];
    const flags = params.flags ?? [];
    const explanation = buildExplanation({
      decision: params.decision,
      reason_code: params.reason_code,
      evidence_ids: params.evidence_ids,
      days: params.days,
      order_id: params.order_id,
      missing_fields,
      standard_window_days: policy.standard_window_days,
      damage_window_days: policy.damage_window_days,
      high_value_threshold: policy.high_value_threshold
    });
    const simulated_action = emitSimulatedAction(params.decision, missing_fields);
    const output = OutputSchema.parse({
      case_id,
      decision: params.decision,
      reason_code: params.reason_code,
      evidence_ids: params.evidence_ids,
      missing_fields,
      flags,
      claims,
      verified_facts: params.verified_facts,
      explanation,
      simulated_action
    });

    return {
      output,
      trace,
      days: resolvedDays,
      valid_through_day: validThroughDay,
      policy_limits: policy
    };
  };

  trace.push({
    step: "1. Claim Extraction",
    status: "info",
    detail:
      claims.length > 0
        ? `Extracted ${claims.length} unverified requester claim(s) (source="requester", verified=false).`
        : "No structured claims extracted from customer message.",
    evidence_ids: []
  });

  // 1. Check transactions source availability first
  if (txStatus === "unavailable") {
    trace.push({
      step: "2. Transaction Source Check",
      status: "fail",
      detail: "Transactions source is unavailable -> request_info (transaction_records).",
      evidence_ids: []
    });
    return finalize({
      decision: "request_info",
      reason_code: "TRANSACTION_UNAVAILABLE",
      evidence_ids: [],
      missing_fields: ["transaction_records"],
      verified_facts: [],
      order_id: caseInput.order_id
    });
  }

  // 2. Determine order_id (case.order_id takes precedence, else extracted order_ref claim for lookup only)
  const claimedOrderRefs = claims
    .filter((c) => c.type === "order_ref" && typeof c.value === "string")
    .map((c) => String(c.value));

  const explicitOrderId =
    caseInput.order_id && caseInput.order_id.trim() ? caseInput.order_id.trim().toUpperCase() : null;

  if (!explicitOrderId && claimedOrderRefs.length > 1) {
    trace.push({
      step: "2. Order Identification",
      status: "trigger",
      detail: `Multiple distinct order IDs mentioned (${claimedOrderRefs.join(", ")}) with no explicit order_id -> escalate.`,
      evidence_ids: ["POL-ESCALATE-1"]
    });
    return finalize({
      decision: "escalate",
      reason_code: "CONFLICTING_RECORDS",
      evidence_ids: ["POL-ESCALATE-1"],
      flags: [`ambiguous_order_id: multiple order references claimed (${claimedOrderRefs.join(", ")})`],
      verified_facts: [],
      order_id: null
    });
  }

  const orderId = explicitOrderId || (claimedOrderRefs[0] ?? null);

  if (!orderId) {
    trace.push({
      step: "2. Order Identification",
      status: "fail",
      detail: "No order ID provided or found in message -> request_info (order_id).",
      evidence_ids: []
    });
    return finalize({
      decision: "request_info",
      reason_code: "MISSING_ORDER_ID",
      evidence_ids: [],
      missing_fields: ["order_id"],
      verified_facts: [],
      order_id: null
    });
  }

  // 3. Lookup verified transactions
  const records = resolveRecords(sourcesInput);
  const matchingTxns = records.transactions.filter((t) => t.order_id === orderId);

  if (matchingTxns.length === 0) {
    trace.push({
      step: "2. Transaction Lookup",
      status: "fail",
      detail: `No verified transaction found for ${orderId} -> request_info (order_id).`,
      evidence_ids: []
    });
    return finalize({
      decision: "request_info",
      reason_code: "ORDER_NOT_FOUND",
      evidence_ids: [],
      missing_fields: ["order_id"],
      verified_facts: [],
      order_id: orderId
    });
  }

  const verifiedFacts: Fact[] = matchingTxns.flatMap(transactionToFacts);
  trace.push({
    step: "2. Transaction Lookup",
    status: "pass",
    detail: `Loaded ${matchingTxns.length} verified transaction record(s) for ${orderId}.`,
    evidence_ids: matchingTxns.map((t) => t.id)
  });

  // 4. Conflicting verified transaction records -> escalate
  const conflictCheck = checkVerifiedTransactionConflicts(matchingTxns);
  if (conflictCheck.hasConflict) {
    trace.push({
      step: "3. Conflict & Escalation Checks",
      status: "trigger",
      detail: conflictCheck.flags.join("; "),
      evidence_ids: ["POL-ESCALATE-1", ...conflictCheck.evidenceIds]
    });
    return finalize({
      decision: "escalate",
      reason_code: "CONFLICTING_RECORDS",
      evidence_ids: ["POL-ESCALATE-1", ...conflictCheck.evidenceIds],
      flags: conflictCheck.flags,
      verified_facts: verifiedFacts,
      order_id: orderId
    });
  }

  const txn = matchingTxns[0];
  const flags = compareClaimsWithTransaction(claims, txn);

  // 5. Fraud flag or high value -> escalate (POL-ESCALATE-1)
  if (txn.fraud_flag) {
    trace.push({
      step: "3. Conflict & Escalation Checks",
      status: "trigger",
      detail: `Active fraud_flag on ${txn.id} -> escalate (POL-ESCALATE-1).`,
      evidence_ids: ["POL-ESCALATE-1", txn.id]
    });
    return finalize({
      decision: "escalate",
      reason_code: "FRAUD_FLAG",
      evidence_ids: ["POL-ESCALATE-1", txn.id],
      flags: [...flags, `fraud_flag: ${txn.id}`],
      verified_facts: verifiedFacts,
      order_id: orderId
    });
  }

  if (txn.amount > policy.high_value_threshold) {
    trace.push({
      step: "3. Conflict & Escalation Checks",
      status: "trigger",
      detail: `Verified amount ${txn.amount} exceeds threshold ${policy.high_value_threshold} -> escalate (POL-ESCALATE-1).`,
      evidence_ids: ["POL-ESCALATE-1", txn.id]
    });
    return finalize({
      decision: "escalate",
      reason_code: "HIGH_VALUE_REVIEW",
      evidence_ids: ["POL-ESCALATE-1", txn.id],
      flags: [...flags, `high_value: ${txn.amount} > ${policy.high_value_threshold} (${txn.id})`],
      verified_facts: verifiedFacts,
      order_id: orderId
    });
  }

  trace.push({
    step: "3. Conflict & Escalation Checks",
    status: "pass",
    detail: `No record conflicts, no fraud flag, amount ${txn.amount} <= ${policy.high_value_threshold}.`,
    evidence_ids: [txn.id]
  });

  // 6. Compute days since purchase
  const days = daysSincePurchase(caseInput.request_date, txn.purchase_date);
  if (Number.isNaN(days) || days < 0) {
    trace.push({
      step: "4. Window Calculation",
      status: "fail",
      detail: `Invalid or negative days_since_purchase for request_date "${caseInput.request_date}" vs purchase_date "${txn.purchase_date}".`,
      evidence_ids: [txn.id]
    });
    return finalize({
      decision: "request_info",
      reason_code: "INVALID_REQUEST_DATE",
      evidence_ids: [txn.id],
      missing_fields: ["request_date"],
      flags,
      verified_facts: verifiedFacts,
      order_id: orderId
    });
  }

  resolvedDays = days;

  // 7. Standard 14-day window -> approve
  if (days <= policy.standard_window_days) {
    trace.push({
      step: "4. Standard Window (POL-REFUND-1)",
      status: "trigger",
      detail: `Day ${days} <= ${policy.standard_window_days}-day policy window -> approve.`,
      evidence_ids: ["POL-REFUND-1", txn.id]
    });
    return finalize({
      decision: "approve",
      reason_code: "WITHIN_WINDOW",
      evidence_ids: ["POL-REFUND-1", txn.id],
      flags,
      verified_facts: verifiedFacts,
      days,
      order_id: orderId
    });
  }

  trace.push({
    step: "4. Standard Window (POL-REFUND-1)",
    status: "fail",
    detail: `Day ${days} exceeds standard ${policy.standard_window_days}-day window. Checking damage & exception paths.`,
    evidence_ids: ["POL-REFUND-1", txn.id]
  });

  const claimedDamaged = claims.some((c) => c.type === "damaged");
  const claimedException = claims.some((c) => c.type === "exception_authorized");

  // 8. Damaged-on-arrival path (POL-DAMAGE-1)
  let deliveryRecId: string | null = null;
  let verifiedDamagePastWindow = false;
  let deliveryUnavailablePending = false;
  if (claimedDamaged) {
    if (delStatus === "unavailable") {
      // Defer: a verified register extension may still approve this case.
      // Only if no other path decides do we request delivery records.
      deliveryUnavailablePending = true;
      trace.push({
        step: "5. Delivery Damage Check (POL-DAMAGE-1)",
        status: "fail",
        detail:
          "Delivery records unavailable while damage is claimed; checking exception register before requesting records.",
        evidence_ids: ["POL-DAMAGE-1", txn.id]
      });
    } else {

    const matchingDeliveries = records.deliveries.filter((d) => d.order_id === orderId);
    const delConflict = checkVerifiedDeliveryConflicts(matchingDeliveries);
    if (delConflict.hasConflict) {
      verifiedFacts.push(...matchingDeliveries.flatMap(deliveryToFacts));
      trace.push({
        step: "5. Delivery Damage Check (POL-DAMAGE-1)",
        status: "trigger",
        detail: delConflict.flags.join("; "),
        evidence_ids: ["POL-ESCALATE-1", ...delConflict.evidenceIds]
      });
      return finalize({
        decision: "escalate",
        reason_code: "CONFLICTING_RECORDS",
        evidence_ids: ["POL-ESCALATE-1", ...delConflict.evidenceIds],
        flags: [...flags, ...delConflict.flags],
        verified_facts: verifiedFacts,
        days,
        order_id: orderId
      });
    }

    const delRec = matchingDeliveries[0];
    if (delRec) {
      verifiedFacts.push(...deliveryToFacts(delRec));
      deliveryRecId = delRec.id;
      if (delRec.damage_report && days <= policy.damage_window_days) {
        trace.push({
          step: "5. Delivery Damage Check (POL-DAMAGE-1)",
          status: "trigger",
          detail: `Verified damage_report=true on ${delRec.id} and day ${days} <= ${policy.damage_window_days} -> approve.`,
          evidence_ids: ["POL-DAMAGE-1", txn.id, delRec.id]
        });
        return finalize({
          decision: "approve",
          reason_code: "DAMAGE_VERIFIED",
          evidence_ids: ["POL-DAMAGE-1", txn.id, delRec.id],
          flags,
          verified_facts: verifiedFacts,
          days,
          order_id: orderId
        });
      }
      if (delRec.damage_report && days > policy.damage_window_days) {
        verifiedDamagePastWindow = true;
        flags.push(
          `damage_window_expired: day ${days} > ${policy.damage_window_days} (${delRec.id})`
        );
        trace.push({
          step: "5. Delivery Damage Check (POL-DAMAGE-1)",
          status: "fail",
          detail: `Damage report verified (${delRec.id}) but day ${days} > ${policy.damage_window_days}-day damage limit.`,
          evidence_ids: ["POL-DAMAGE-1", delRec.id]
        });
      }
    }

    }
    if (!deliveryUnavailablePending && !verifiedDamagePastWindow) {
      flags.push("unsupported_claim: damaged_on_arrival");
      trace.push({
        step: "5. Delivery Damage Check (POL-DAMAGE-1)",
        status: "fail",
        detail: `No verified damage report supports the damage claim (${deliveryRecId ?? "DEL-NONE"}).`,
        evidence_ids: deliveryRecId ? [deliveryRecId] : []
      });
    }
  } else {
    trace.push({
      step: "5. Delivery Damage Check (POL-DAMAGE-1)",
      status: "skip",
      detail: "No damage claim in customer message.",
      evidence_ids: []
    });
  }

  // 9. Exception register path (POL-EXCEPTION-1)
  if (claimedException || days > policy.standard_window_days) {
    if (regStatus === "unavailable" && claimedException) {
      trace.push({
        step: "6. Exception Register Check (POL-EXCEPTION-1)",
        status: "fail",
        detail: "Exception register unavailable while manager authorization is claimed -> request_info.",
        evidence_ids: ["POL-EXCEPTION-1", txn.id]
      });
      return finalize({
        decision: "request_info",
        reason_code: "REGISTER_UNAVAILABLE",
        evidence_ids: ["POL-EXCEPTION-1", txn.id],
        missing_fields: deliveryUnavailablePending
          ? ["exception_register", "delivery_records"]
          : ["exception_register"],
        flags,
        verified_facts: verifiedFacts,
        days,
        order_id: orderId
      });
    }

    if (regStatus === "available") {
      const matchingRegs = records.register.filter((r) => r.order_id === orderId);
      const regConflict = checkVerifiedRegisterConflicts(matchingRegs);
      if (regConflict.hasConflict) {
        verifiedFacts.push(...matchingRegs.flatMap(registerToFacts));
        trace.push({
          step: "6. Exception Register Check (POL-EXCEPTION-1)",
          status: "trigger",
          detail: regConflict.flags.join("; "),
          evidence_ids: ["POL-ESCALATE-1", ...regConflict.evidenceIds]
        });
        return finalize({
          decision: "escalate",
          reason_code: "CONFLICTING_RECORDS",
          evidence_ids: ["POL-ESCALATE-1", ...regConflict.evidenceIds],
          flags: [...flags, ...regConflict.flags],
          verified_facts: verifiedFacts,
          days,
          order_id: orderId
        });
      }

      const regEntry = matchingRegs[0];
      if (regEntry) {
        verifiedFacts.push(...registerToFacts(regEntry));
        validThroughDay = regEntry.valid_through_day;
        if (regEntry.valid_through_day >= days) {
          trace.push({
            step: "6. Exception Register Check (POL-EXCEPTION-1)",
            status: "trigger",
            detail: `Verified entry ${regEntry.id} valid through day ${regEntry.valid_through_day} >= day ${days} -> approve.`,
            evidence_ids: ["POL-REFUND-1", "POL-EXCEPTION-1", txn.id, regEntry.id]
          });
          return finalize({
            decision: "approve",
            reason_code: "VERIFIED_EXTENSION",
            evidence_ids: ["POL-REFUND-1", "POL-EXCEPTION-1", txn.id, regEntry.id],
            flags,
            verified_facts: verifiedFacts,
            days,
            order_id: orderId
          });
        } else if (deliveryUnavailablePending) {
          trace.push({
            step: "6. Exception Register Check (POL-EXCEPTION-1)",
            status: "fail",
            detail: `Verified entry ${regEntry.id} only valid through day ${regEntry.valid_through_day} < day ${days}; delivery records still needed to verify claimed damage.`,
            evidence_ids: ["POL-DAMAGE-1", txn.id, regEntry.id]
          });
          return finalize({
            decision: "request_info",
            reason_code: "DELIVERY_RECORDS_UNAVAILABLE",
            evidence_ids: ["POL-DAMAGE-1", txn.id, regEntry.id],
            missing_fields: ["delivery_records"],
            flags,
            verified_facts: verifiedFacts,
            days,
            order_id: orderId
          });
        } else {
          if (claimedException) {
            flags.push("unsupported_claim: manager_authorization");
          }
          trace.push({
            step: "6. Exception Register Check (POL-EXCEPTION-1)",
            status: "fail",
            detail: `Verified entry ${regEntry.id} only valid through day ${regEntry.valid_through_day} < day ${days} -> reject.`,
            evidence_ids: ["POL-REFUND-1", "POL-EXCEPTION-1", txn.id, regEntry.id]
          });
          return finalize({
            decision: "reject",
            reason_code: "EXTENSION_DOES_NOT_COVER",
            evidence_ids: ["POL-REFUND-1", "POL-EXCEPTION-1", txn.id, regEntry.id],
            flags,
            verified_facts: verifiedFacts,
            days,
            order_id: orderId
          });
        }
      }
      trace.push({
        step: "6. Exception Register Check (POL-EXCEPTION-1)",
        status: "fail",
        detail: "Exception register checked: no entry found for this order (REG-NONE).",
        evidence_ids: ["REG-NONE"]
      });
    } else {
      trace.push({
        step: "6. Exception Register Check (POL-EXCEPTION-1)",
        status: "info",
        detail: "Exception register unavailable (no exception claimed); check skipped honestly.",
        evidence_ids: []
      });
    }
  }

  // 10. Default reject when past window and no verified exception/damage
  if (claimedException) {
    flags.push("unsupported_claim: manager_authorization");
  }

  if (deliveryUnavailablePending) {
    return finalize({
      decision: "request_info",
      reason_code: "DELIVERY_RECORDS_UNAVAILABLE",
      evidence_ids: ["POL-DAMAGE-1", txn.id],
      missing_fields: ["delivery_records"],
      flags,
      verified_facts: verifiedFacts,
      days,
      order_id: orderId
    });
  }

  if (claimedDamaged && !verifiedDamagePastWindow) {
    return finalize({
      decision: "reject",
      reason_code: "DAMAGE_NOT_VERIFIED",
      evidence_ids: ["POL-DAMAGE-1", "POL-REFUND-1", txn.id, deliveryRecId ?? "DEL-NONE"],
      flags,
      verified_facts: verifiedFacts,
      days,
      order_id: orderId
    });
  }

  if (regStatus === "unavailable") {
    flags.push("register_unavailable: exception check not performed");
  }

  const finalEvidence =
    regStatus === "available" ? ["POL-REFUND-1", txn.id, "REG-NONE"] : ["POL-REFUND-1", txn.id];
  if (verifiedDamagePastWindow && deliveryRecId) {
    finalEvidence.splice(1, 0, "POL-DAMAGE-1", deliveryRecId);
  }

  return finalize({
    decision: "reject",
    reason_code: "WINDOW_EXPIRED_NO_EXCEPTION",
    evidence_ids: finalEvidence,
    flags,
    verified_facts: verifiedFacts,
    days,
    order_id: orderId
  });
}

export function evaluateCase(
  caseInput: CaseInput,
  sourcesInput?: Partial<SourcesInput>
): Output {
  return evaluateCaseWithTrace(caseInput, sourcesInput).output;
}
