-- SPDX-License-Identifier: Apache-2.0
-- Copyright 2026 The Làng Nghề Số contributors
-- Sổ thu chi xưởng cho chủ thể sản xuất (TT 152/2025/TT-BTC) & ghi nhận lượt quan tâm QR ẩn danh phục vụ phân tích xu hướng.

CREATE TABLE IF NOT EXISTS ledger_entries (
  id               SERIAL PRIMARY KEY,
  seed_ref         TEXT UNIQUE,
  owner_username   TEXT NOT NULL,
  coop_id          INTEGER REFERENCES cooperatives(id),
  sector           TEXT NOT NULL,
  entry_type       TEXT NOT NULL CHECK (entry_type IN ('income', 'expense')),
  book_code        TEXT NOT NULL DEFAULT 'S1a-HKD' CHECK (book_code IN ('S1a-HKD', 'S3-HKD')),
  product_code     TEXT,
  product_category TEXT NOT NULL DEFAULT '',
  category_key     TEXT NOT NULL DEFAULT 'khac',
  channel          TEXT,
  counterparty_name TEXT NOT NULL DEFAULT '',
  quantity         INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  defective_qty    INTEGER NOT NULL DEFAULT 0 CHECK (defective_qty >= 0),
  unit_price_vnd   BIGINT NOT NULL DEFAULT 0 CHECK (unit_price_vnd >= 0),
  amount_vnd       BIGINT NOT NULL CHECK (amount_vnd >= 0),
  paid_amount_vnd  BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_vnd >= 0),
  payment_method   TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'other')),
  due_date         DATE,
  occurred_on      DATE NOT NULL DEFAULT CURRENT_DATE,
  note             TEXT NOT NULL DEFAULT '',
  source_kind      TEXT NOT NULL DEFAULT 'manual' CHECK (source_kind IN ('manual', 'einvoice_xml', 'einvoice_qr', 'bank_csv', 'vietqr', 'qr_dispatch')),
  external_ref     TEXT,
  reconcile_code   TEXT,
  invoice_meta     JSONB,
  voided_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ledger_owner_date ON ledger_entries(owner_username, occurred_on DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_coop_sector_date ON ledger_entries(coop_id, sector, occurred_on);
CREATE INDEX IF NOT EXISTS idx_ledger_product_code ON ledger_entries(product_code) WHERE product_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_owner_extref ON ledger_entries(owner_username, external_ref) WHERE external_ref IS NOT NULL AND voided_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_reconcile_code ON ledger_entries(reconcile_code) WHERE reconcile_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS public_engagement_daily (
  day              DATE NOT NULL,
  product_code     TEXT NOT NULL,
  product_category TEXT NOT NULL DEFAULT '',
  sector           TEXT NOT NULL,
  coop_id          INTEGER REFERENCES cooperatives(id),
  event_type       TEXT NOT NULL CHECK (event_type IN ('verify_scan', 'directory_view')),
  hit_count        INTEGER NOT NULL DEFAULT 0 CHECK (hit_count >= 0),
  PRIMARY KEY (day, product_code, event_type)
);

CREATE INDEX IF NOT EXISTS idx_engagement_coop_sector_day ON public_engagement_daily(coop_id, sector, day);
