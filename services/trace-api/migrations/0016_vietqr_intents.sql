-- SPDX-License-Identifier: Apache-2.0
-- Copyright 2026 The Làng Nghề Số contributors
-- Tách riêng phiên chờ thanh toán VietQR (vietqr_intents) khỏi sổ doanh thu thật (ledger_entries)
-- để quét mã nhưng chưa chuyển khoản không làm tăng doanh thu, và lưu khóa chống trùng callback ngân hàng.

CREATE TABLE IF NOT EXISTS vietqr_intents (
  id BIGSERIAL PRIMARY KEY,
  reconcile_code TEXT NOT NULL UNIQUE,
  owner_username TEXT NOT NULL,
  coop_id INT REFERENCES cooperatives(id) ON DELETE SET NULL,
  sector TEXT NOT NULL DEFAULT 'gom',
  product_code TEXT,
  product_category TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT 'tai-xuong',
  bank_bin TEXT NOT NULL,
  account_no TEXT NOT NULL,
  amount_vnd BIGINT NOT NULL CHECK (amount_vnd >= 0),
  add_info TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'partial', 'expired', 'cancelled')),
  paid_amount_vnd BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_vnd >= 0),
  ledger_entry_id BIGINT REFERENCES ledger_entries(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vietqr_intents_owner_created
  ON vietqr_intents(owner_username, created_at DESC);

CREATE TABLE IF NOT EXISTS vietqr_callback_txs (
  provider_tx_id TEXT PRIMARY KEY,
  reconcile_code TEXT,
  intent_id BIGINT REFERENCES vietqr_intents(id) ON DELETE SET NULL,
  ledger_entry_id BIGINT REFERENCES ledger_entries(id) ON DELETE SET NULL,
  amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
  bank_account TEXT NOT NULL DEFAULT '',
  raw_content TEXT NOT NULL DEFAULT '',
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
