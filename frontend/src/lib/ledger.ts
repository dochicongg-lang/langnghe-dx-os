// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors

export interface LedgerChannel {
  key: string;
  label: string;
}

export interface LedgerProfile {
  key: string;
  name: string;
  effectiveFrom: string;
  verified: boolean;
  sourceNote?: string;
  legalBasis?: string[];
  books: { key: "S1a-HKD" | "S3-HKD"; label: string; entryType: "income" | "expense" }[];
  channels: LedgerChannel[];
  paymentMethods: { key: "cash" | "bank_transfer" | "other"; label: string }[];
  thresholds: {
    annualRevenueTaxNoticeVnd: number;
    annualRevenueWarnRatio: number;
    nonCashExpenseMinVnd: number;
    receivableWarnDays: number;
  };
  privacy: {
    trendMinProducers: number;
  };
}

export interface BankInfo {
  bin: string;
  code: string;
  name: string;
}

export interface LedgerProfileMeta {
  key: string;
  name: string;
  verified: boolean;
}

export interface ImportPreviewRow {
  preview_id: string;
  action: "create" | "settle_receivable";
  matched_receivable_id?: number | null;
  matched_receivable_label?: string | null;
  entry_type: "income" | "expense";
  book_code: "S1a-HKD" | "S3-HKD";
  sector: string;
  product_code?: string | null;
  category_key: string;
  channel: string | null;
  counterparty_name: string;
  quantity: number;
  unit_price_vnd: number;
  amount_vnd: number;
  paid_amount_vnd: number;
  payment_method: "cash" | "bank_transfer" | "other";
  occurred_on: string;
  note: string;
  external_ref: string;
  duplicate: boolean;
  non_cash_warning: boolean;
  confidence: "high" | "medium" | "low";
  classify_reason: string;
  invoice_meta?: Record<string, unknown>;
}

export interface ImportPreviewResult {
  source_kind: "einvoice_xml" | "einvoice_qr" | "bank_csv";
  sample_used?: boolean;
  warnings: string[];
  rows: ImportPreviewRow[];
}

export type VietQrIntentStatus = "pending" | "paid" | "partial" | "expired" | "cancelled";

export interface VietQrResult {
  payload: string;
  reconcile_code: string;
  bank: BankInfo | null;
  amount_vnd: number;
  add_info: string;
  intent_id?: number;
  status?: VietQrIntentStatus;
  expires_at?: string;
}

export interface VietQrIntent {
  id: number;
  reconcile_code: string;
  product_code: string | null;
  amount_vnd: number;
  paid_amount_vnd: number;
  add_info: string;
  status: VietQrIntentStatus;
  ledger_entry_id: number | null;
  expires_at: string;
  paid_at: string | null;
  created_at: string;
}

export interface LedgerEntry {
  id: number;
  owner_username: string;
  coop: string | null;
  sector: string;
  entry_type: "income" | "expense";
  book_code: "S1a-HKD" | "S3-HKD";
  product_code: string | null;
  product_category: string;
  category_key: string;
  channel: string | null;
  counterparty_name: string;
  quantity: number;
  defective_qty: number;
  unit_price_vnd: number;
  amount_vnd: number;
  paid_amount_vnd: number;
  payment_method: "cash" | "bank_transfer" | "other";
  due_date: string | null;
  occurred_on: string;
  note: string;
  source_kind?: string;
  reconcile_code?: string | null;
  voided_at: string | null;
}

export interface LedgerSummary {
  entries_count: number;
  automation_rate_pct?: number;
  source_breakdown?: Record<string, number>;
  total_income_vnd: number;
  total_expense_vnd: number;
  net_profit_vnd: number;
  profit_margin_pct: number;
  outstanding_receivable_vnd: number;
  overdue_receivable_count: number;
  non_cash_warning_count: number;
  annual_revenue_vnd: number;
  tax_threshold_vnd: number;
  tax_threshold_ratio: number;
  tax_notice_level: "ok" | "approaching" | "reached";
  by_channel: { channel: string; revenue_vnd: number; orders: number; units_sold: number; share_pct: number }[];
  by_product: {
    product_code: string;
    product_category: string;
    income_vnd: number;
    expense_vnd: number;
    net_cashflow_vnd: number;
    received_vnd: number;
    paid_vnd: number;
    units_sold: number;
    kiln_verdict: string | null;
    kiln_note: string | null;
    valuation_note?: string;
  }[];
  by_month: { month: string; income_vnd: number; expense_vnd: number; net_profit_vnd: number }[];
}

export function fmtVnd(amount: number, masked = false): string {
  if (masked) return "••• ••• đ";
  return `${Math.round(Number(amount || 0)).toLocaleString("vi-VN")} đ`;
}

const CHANNEL_FALLBACK_LABELS: Record<string, string> = {
  "hoi-cho-ocop": "Hội chợ OCOP",
  "tai-xuong": "Tại xưởng / Khách du lịch",
  "dai-ly": "Đại lý / Khách sỉ",
  "online": "Bán trực tuyến",
  "livestream": "Livestream / Mạng xã hội",
};

export function channelLabel(profile: LedgerProfile | null, key: string | null): string {
  if (!key) return "—";
  return profile?.channels.find((c) => c.key === key)?.label ?? CHANNEL_FALLBACK_LABELS[key] ?? key;
}

export function paymentLabel(profile: LedgerProfile | null, key: string): string {
  return profile?.paymentMethods.find((p) => p.key === key)?.label ?? key;
}

const SOURCE_KIND_LABELS: Record<string, string> = {
  einvoice_xml: "HĐĐT QĐ 1450",
  einvoice_qr: "QR HĐĐT",
  bank_csv: "Sao kê tự khớp",
  vietqr: "VietQR",
  qr_dispatch: "QR xuất hàng",
  manual: "Nhập tay",
};

export function sourceKindLabel(kind?: string): string {
  return SOURCE_KIND_LABELS[kind ?? "manual"] ?? kind ?? "Nhập tay";
}
