import { Claim, DeliveryRecord, RegisterRecord, TransactionRecord } from "./schemas";

export interface ConflictCheck {
  hasConflict: boolean;
  flags: string[];
  evidenceIds: string[];
}

/**
 * Checks whether multiple verified transaction records for the same order disagree
 * on purchase_date, amount, or fraud_flag.
 */
export function checkVerifiedTransactionConflicts(txns: TransactionRecord[]): ConflictCheck {
  if (txns.length <= 1) {
    return { hasConflict: false, flags: [], evidenceIds: [] };
  }

  const flags: string[] = [];
  const evidenceIds = txns.map((t) => t.id);
  const first = txns[0];

  for (let i = 1; i < txns.length; i++) {
    const other = txns[i];
    if (first.purchase_date !== other.purchase_date) {
      flags.push(
        `conflict: purchase_date disagrees between ${first.id} (${first.purchase_date}) and ${other.id} (${other.purchase_date})`
      );
    }
    if (first.amount !== other.amount) {
      flags.push(
        `conflict: amount disagrees between ${first.id} (${first.amount}) and ${other.id} (${other.amount})`
      );
    }
    if (first.fraud_flag !== other.fraud_flag) {
      flags.push(
        `conflict: fraud_flag disagrees between ${first.id} (${first.fraud_flag}) and ${other.id} (${other.fraud_flag})`
      );
    }
  }

  return {
    hasConflict: flags.length > 0,
    flags,
    evidenceIds: flags.length > 0 ? evidenceIds : []
  };
}

/**
 * Checks whether multiple verified delivery records for the same order disagree on damage_report.
 */
export function checkVerifiedDeliveryConflicts(deliveries: DeliveryRecord[]): ConflictCheck {
  if (deliveries.length <= 1) {
    return { hasConflict: false, flags: [], evidenceIds: [] };
  }

  const flags: string[] = [];
  const evidenceIds = deliveries.map((d) => d.id);
  const first = deliveries[0];

  for (let i = 1; i < deliveries.length; i++) {
    const other = deliveries[i];
    if (first.damage_report !== other.damage_report) {
      flags.push(
        `conflict: damage_report disagrees between ${first.id} (${first.damage_report}) and ${other.id} (${other.damage_report})`
      );
    }
  }

  return {
    hasConflict: flags.length > 0,
    flags,
    evidenceIds: flags.length > 0 ? evidenceIds : []
  };
}

/**
 * Checks whether multiple verified register entries for the same order disagree on valid_through_day.
 */
export function checkVerifiedRegisterConflicts(entries: RegisterRecord[]): ConflictCheck {
  if (entries.length <= 1) {
    return { hasConflict: false, flags: [], evidenceIds: [] };
  }

  const flags: string[] = [];
  const evidenceIds = entries.map((r) => r.id);
  const first = entries[0];

  for (let i = 1; i < entries.length; i++) {
    const other = entries[i];
    if (first.valid_through_day !== other.valid_through_day) {
      flags.push(
        `conflict: valid_through_day disagrees between ${first.id} (${first.valid_through_day}) and ${other.id} (${other.valid_through_day})`
      );
    }
  }

  return {
    hasConflict: flags.length > 0,
    flags,
    evidenceIds: flags.length > 0 ? evidenceIds : []
  };
}

/**
 * Compares requester claims against verified transaction facts.
 * Flags mismatches without ever altering verified facts.
 */
export function compareClaimsWithTransaction(
  claims: Claim[],
  txn: TransactionRecord
): string[] {
  const flags: string[] = [];

  for (const claim of claims) {
    if (claim.type === "purchase_date" && claim.value && claim.value !== txn.purchase_date) {
      flags.push(
        `mismatch: purchase_date claimed ${claim.value}, verified ${txn.purchase_date} (${txn.id})`
      );
    }
    if (claim.type === "amount" && typeof claim.value === "number" && claim.value !== txn.amount) {
      flags.push(
        `mismatch: amount claimed ${claim.value}, verified ${txn.amount} (${txn.id})`
      );
    }
    if (claim.type === "order_ref" && claim.value && claim.value !== txn.order_id) {
      flags.push(
        `mismatch: order_id claimed ${claim.value}, verified ${txn.order_id} (${txn.id})`
      );
    }
  }

  return flags;
}
