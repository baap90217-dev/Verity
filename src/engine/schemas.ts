import { z } from "zod";

export const ClaimTypeSchema = z.enum([
  "exception_authorized",
  "damaged",
  "order_ref",
  "purchase_date",
  "amount",
  "other"
]);

export const ClaimSchema = z.object({
  type: ClaimTypeSchema,
  value: z.union([z.string(), z.number(), z.null()]),
  source: z.literal("requester"),
  verified: z.literal(false),
  raw_span: z.string()
});

export type Claim = z.infer<typeof ClaimSchema>;

export const FactSchema = z.object({
  id: z.string(),
  record_type: z.enum(["transaction", "register", "delivery", "policy"]),
  field: z.string(),
  value: z.any(),
  source: z.literal("verified")
});

export type Fact = z.infer<typeof FactSchema>;

export const DecisionSchema = z.enum([
  "approve",
  "reject",
  "request_info",
  "escalate"
]);

export type Decision = z.infer<typeof DecisionSchema>;

export const ReasonCodeSchema = z.enum([
  "WITHIN_WINDOW",
  "VERIFIED_EXTENSION",
  "DAMAGE_VERIFIED",
  "WINDOW_EXPIRED_NO_EXCEPTION",
  "EXTENSION_DOES_NOT_COVER",
  "DAMAGE_NOT_VERIFIED",
  "REGISTER_UNAVAILABLE",
  "DELIVERY_RECORDS_UNAVAILABLE",
  "TRANSACTION_UNAVAILABLE",
  "MISSING_ORDER_ID",
  "INVALID_REQUEST_DATE",
  "ORDER_NOT_FOUND",
  "CONFLICTING_RECORDS",
  "FRAUD_FLAG",
  "HIGH_VALUE_REVIEW"
]);

export type ReasonCode = z.infer<typeof ReasonCodeSchema>;

export const OutputSchema = z.object({
  case_id: z.string(),
  decision: DecisionSchema,
  reason_code: ReasonCodeSchema,
  evidence_ids: z.array(z.string()),
  missing_fields: z.array(z.string()),
  flags: z.array(z.string()),
  claims: z.array(ClaimSchema),
  verified_facts: z.array(FactSchema),
  explanation: z.string(),
  simulated_action: z.string()
});

export type Output = z.infer<typeof OutputSchema>;

export const TraceStepSchema = z.object({
  step: z.string(),
  status: z.enum(["pass", "fail", "trigger", "skip", "info"]),
  detail: z.string(),
  evidence_ids: z.array(z.string()).default([])
});

export type TraceStep = z.infer<typeof TraceStepSchema>;

export const SourceStatusSchema = z.enum(["available", "unavailable"]);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

export const TransactionRecordSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  purchase_date: z.string(),
  amount: z.number(),
  currency: z.string().default("USD"),
  fraud_flag: z.boolean().default(false)
});
export type TransactionRecord = z.infer<typeof TransactionRecordSchema>;

export const DeliveryRecordSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  delivered_date: z.string(),
  damage_report: z.boolean(),
  notes: z.string().optional()
});
export type DeliveryRecord = z.infer<typeof DeliveryRecordSchema>;

export const RegisterRecordSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  valid_through_day: z.number(),
  authorized_by: z.string().optional(),
  reason: z.string().optional()
});
export type RegisterRecord = z.infer<typeof RegisterRecordSchema>;

export const SourcesInputSchema = z.object({
  transactions_status: SourceStatusSchema.default("available"),
  deliveries_status: SourceStatusSchema.default("available"),
  register_status: SourceStatusSchema.default("available"),
  transactions: z.array(TransactionRecordSchema).optional(),
  deliveries: z.array(DeliveryRecordSchema).optional(),
  register: z.array(RegisterRecordSchema).optional()
});
export type SourcesInput = z.infer<typeof SourcesInputSchema>;

export const CaseInputSchema = z.object({
  case_id: z.string().default("CUSTOM"),
  message: z.string().default(""),
  request_date: z.string().default("2026-11-22"),
  order_id: z.string().nullable().optional()
});
export type CaseInput = z.infer<typeof CaseInputSchema>;
