# Architecture Decision Records (ADR)

Thư mục này ghi lại các quyết định kiến trúc trọng yếu của **Làng Nghề Số (`langnghe-dx-os`)** — lý do chọn giải pháp, các phương án đã cân nhắc, đánh đổi chấp nhận được, và bằng chứng kiểm chứng trong kho mã.

| Mã | Tiêu đề | Trạng thái | Tệp / Kiểm chứng liên quan |
|---|---|---|---|
| [ADR-0001](0001-minio-worm-audit-anchor-over-blockchain.md) | Dùng MinIO Object Lock (WORM) + Chuỗi băm kiểm toán thay cho Blockchain | Đã áp dụng | `services/trace-api/audit.js`, `scripts/check-audit-anchor.js` |
| [ADR-0002](0002-bm25-retrieval-assistant-over-llm.md) | Trợ lý tra cứu BM25 trích dẫn nguyên văn cấu hình thay cho LLM tự do | Đã áp dụng | `services/trace-api/assistant.js`, `scripts/check-assistant-agent.js` |
| [ADR-0003](0003-apisix-internal-proxy-for-flowable.md) | Khóa kín Flowable REST bằng Route Nội bộ APISIX (`:9081`) | Đã áp dụng | `apisix/flowable-internal.lua`, `scripts/check-flowable-internal.js` |
| [ADR-0004](0004-kiln-anti-fraud-heatwork-dtw-ed25519.md) | Chống gian lận IoT bằng Chữ ký Ed25519, Heat Work & Sakoe-Chiba DTW | Đã áp dụng | `services/trace-api/kiln.js`, `services/iot-mqtt-bridge/` |
| [ADR-0005](0005-provincial-multitenant-and-lite-full-profiles.md) | Triển khai Multi-tenant cấp Tỉnh (cách ly `coop`) & 2 Chế độ Lite/Full | Đã áp dụng | `docker-compose.yml`, `config/access.json`, `services/trace-api/access.js` |
