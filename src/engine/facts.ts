import policyData from "@data/policy.json";
import transactionsData from "@data/transactions.json";
import deliveriesData from "@data/deliveries.json";
import registerData from "@data/register.json";
import {
  DeliveryRecord,
  Fact,
  RegisterRecord,
  SourcesInput,
  TransactionRecord
} from "./schemas";

export interface PolicyRule {
  id: string;
  title: string;
  rule: string;
  max_days?: number;
  high_value_threshold?: number;
}

export interface PolicyPacket {
  company: string;
  day_convention: string;
  policies: PolicyRule[];
}

export interface PolicyConfig {
  standard_window_days: number;
  damage_window_days: number;
  high_value_threshold: number;
}

export function getPolicyPacket(): PolicyPacket {
  return policyData as PolicyPacket;
}

export function getPolicyConfig(): PolicyConfig {
  const packet = getPolicyPacket();
  const refundPol = packet.policies.find((p) => p.id === "POL-REFUND-1");
  const damagePol = packet.policies.find((p) => p.id === "POL-DAMAGE-1");
  const escalatePol = packet.policies.find((p) => p.id === "POL-ESCALATE-1");
  return {
    standard_window_days: refundPol?.max_days ?? 14,
    damage_window_days: damagePol?.max_days ?? 30,
    high_value_threshold: escalatePol?.high_value_threshold ?? 500
  };
}

export interface ResolvedRecords {
  transactions: TransactionRecord[];
  deliveries: DeliveryRecord[];
  register: RegisterRecord[];
}

export function loadDefaultRecords(): ResolvedRecords {
  return {
    transactions: transactionsData as TransactionRecord[],
    deliveries: deliveriesData as DeliveryRecord[],
    register: registerData as RegisterRecord[]
  };
}

export function resolveRecords(sources?: Partial<SourcesInput>): ResolvedRecords {
  const defaults = loadDefaultRecords();
  return {
    transactions: sources?.transactions ?? defaults.transactions,
    deliveries: sources?.deliveries ?? defaults.deliveries,
    register: sources?.register ?? defaults.register
  };
}

export function transactionToFacts(txn: TransactionRecord): Fact[] {
  return [
    { id: txn.id, record_type: "transaction", field: "order_id", value: txn.order_id, source: "verified" },
    { id: txn.id, record_type: "transaction", field: "purchase_date", value: txn.purchase_date, source: "verified" },
    { id: txn.id, record_type: "transaction", field: "amount", value: txn.amount, source: "verified" },
    { id: txn.id, record_type: "transaction", field: "fraud_flag", value: txn.fraud_flag, source: "verified" }
  ];
}

export function deliveryToFacts(del: DeliveryRecord): Fact[] {
  return [
    { id: del.id, record_type: "delivery", field: "order_id", value: del.order_id, source: "verified" },
    { id: del.id, record_type: "delivery", field: "delivered_date", value: del.delivered_date, source: "verified" },
    { id: del.id, record_type: "delivery", field: "damage_report", value: del.damage_report, source: "verified" }
  ];
}

export function registerToFacts(reg: RegisterRecord): Fact[] {
  return [
    { id: reg.id, record_type: "register", field: "order_id", value: reg.order_id, source: "verified" },
    { id: reg.id, record_type: "register", field: "valid_through_day", value: reg.valid_through_day, source: "verified" }
  ];
}
