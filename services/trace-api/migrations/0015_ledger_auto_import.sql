-- SPDX-License-Identifier: Apache-2.0
-- Copyright 2026 The Làng Nghề Số contributors
-- Bổ sung cột đối soát tự động (XML QĐ 1450 / QR / Sao kê CSV / VietQR / QR xuất hàng) cho bảng ledger_entries.

ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS source_kind TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS external_ref TEXT;
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS reconcile_code TEXT;
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS invoice_meta JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_owner_extref
  ON ledger_entries(owner_username, external_ref)
  WHERE external_ref IS NOT NULL AND voided_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_reconcile_code
  ON ledger_entries(reconcile_code)
  WHERE reconcile_code IS NOT NULL;
