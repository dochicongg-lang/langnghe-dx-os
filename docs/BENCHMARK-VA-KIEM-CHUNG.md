# Báo cáo Đo đạc Hạ tầng & Kiểm chứng Đối kháng (`BENCHMARK-VA-KIEM-CHUNG.md`)

Tài liệu này tổng hợp các số liệu đo đạc thực tế trên môi trường chạy thật và ma trận các kịch bản tấn công đối kháng đã được mã hóa thành script kiểm chứng tự động trong kho mã.

---

## 1. Đo đạc Tài nguyên Hạ tầng (`docker stats --no-stream`)

- **Môi trường đo:** Windows 11 + Docker Desktop `29.9.3` (WSL2 Linux engine), chế độ mặc định **Lite** (8 container nền, bỏ ClamAV).
- **Thời gian khởi động từ trạng thái dừng tới lúc toàn bộ dịch vụ lõi `healthy`:** ~**43 giây** (đo ngày 2026-11-30).
- **Tổng bộ nhớ RAM đo trực tiếp (`docker stats --no-stream`, 2026-11-29):** **~1.053 MiB (~1,03 GiB)**.

| Container | Vai trò | RAM đo thực tế | Giới hạn cấu hình (`mem_limit`) | Tỷ lệ sử dụng |
|---|---|---|---|---|
| `dxos-keycloak` | Identity / OIDC / MFA / STS | `343,1 MiB` | `512 MiB` | `67,00%` |
| `dxos-flowable` | Workflow Engine (đã tắt 5 engine thừa) | `225,1 MiB` | `512 MiB` | `43,97%` |
| `dxos-minio` | Object Storage WORM / Lake / Docs | `161,1 MiB` | `384 MiB` | `41,96%` |
| `dxos-apisix` | API Gateway + Lua Zero-Trust | `120,9 MiB` | `256 MiB` | `47,21%` |
| `dxos-postgres` | Hot DB + Audit Chain + Flowable DB | `66,35 MiB` | `256 MiB` | `25,92%` |
| `dxos-frontend` | Next.js 16 Standalone UI | `49,46 MiB` | `384 MiB` | `12,88%` |
| `dxos-etcd` | Cấu hình động APISIX | `44,04 MiB` | `192 MiB` | `22,93%` |
| `dxos-trace-api` | Domain API Tầng 3 + DuckDB | `43,23 MiB` | `256 MiB` | `16,89%` |
| **Tổng cộng (Lite)** | **8 container nền** | **~1.053 MiB (~1,03 GiB)** | **2.752 MiB** | **~38,3%** |

> **Lưu ý về chế độ Full (`--profile full`):** Khi bật thêm dịch vụ quét mã độc `dxos-clamav` (`clamav/clamav:1.4`), riêng container ClamAV chiếm **`~1,538 GiB`** RAM khi nạp cơ sở dữ liệu chữ ký virus (đo thực tế qua `docker stats` ngày 2026-11-29). Nhờ tách vào `--profile full` và hỗ trợ `CLAMAV_REQUIRED=false` (`avStatus: "skipped-lite-profile"`), người chấm và sinh viên có thể chạy trơn tru cụm lõi trên laptop 8–16 GB RAM mà vẫn giữ nguyên cấu hình triển khai đầy đủ khi đưa ra sản xuất.

---

## 2. Ma trận Kiểm chứng Đối kháng (Adversarial Verification Matrix)

Thay vì kiểm tra đơn thuần "chức năng chạy được khi nhập đúng", các script trong `scripts/` trực tiếp **đóng vai kẻ tấn công hoặc lỗi vận hành** và chỉ xác nhận đạt khi hệ thống chặn đúng:

| # | Kịch bản tấn công / Sai lệch giả lập | Cơ chế phòng vệ mục tiêu | Script / Test kiểm chứng | Kết quả kỳ vọng |
|---|---|---|---|---|
| 1 | Cán bộ HTX `lua` (`htx-lua`) cố đọc/sửa sản phẩm hoặc số liệu IoT của HTX Gốm (`htx-demo`) | APISIX JWT + `access.js` lọc theo claim `coop` + `TRACE_S3_USER` chỉ đọc | `node scripts/demo-zero-trust.js`<br>`bash scripts/check-iot-permissions.sh` | Trả `404`/`403`, không lộ dữ liệu HTX khác |
| 2 | Client tự chèn tiêu đề giả `X-Audit-User: tester` để đổ lỗi hoặc giả danh | Lua pha `rewrite` trên APISIX ép reset và ghi đè từ JWT; route không Lua đánh dấu `verified = false` | `node scripts/check-audit-log.js`<br>`services/trace-api/test/audit.test.js` | Danh tính giả bị loại bỏ hoặc gắn `verified = false` |
| 3 | Tắt trigger SQL rồi sửa lén nội dung 1 dòng giữa, hoặc cắt bớt dòng cuối bảng `audit_log` | Chuỗi băm SHA-256 + bản neo định kỳ vào bucket WORM `dxos-audit` | `node scripts/check-audit-log.js`<br>`node scripts/check-audit-anchor.js` | `GET /audit/verify` trả `ok: false` và chỉ đúng vị trí sai lệch |
| 4 | Dùng tài khoản chỉ-đọc (`viewer`) gửi header `x-amz-bypass-governance-retention: true` gỡ khóa WORM | Lua ở route `s3` của APISIX chặn `?retention`, `?legal-hold`, `?object-lock` & header bypass; `COMPLIANCE` khóa ở MinIO | `node scripts/check-minio-lock-modes.js --yes`<br>`bash scripts/check-iot-permissions.sh` | APISIX chặn `403`; chế độ `COMPLIANCE` chặn cả gọi thẳng MinIO |
| 5 | Gọi trực tiếp từ bên trong `trace-api` tới API quản trị Flowable (tạo user, xóa deployment) | Flowable chỉ mở cổng nội bộ APISIX `:9081` với Lua allowlist đúng 3 thao tác OCOP | `node scripts/check-flowable-internal.js` | 20 phép thử trái phép bị `403`; cổng `9081` không mở ra host |
| 6 | Gọi STS lấy token MinIO rồi đọc thẳng bucket tệp hồ sơ `dxos-docs` / `dxos-audit` / `dxos-lake` | MinIO IAM policy sinh từ `config/access.json` + override `readonly` | `node scripts/check-minio-direct.js` | Toàn bộ bị MinIO `AccessDenied`, kể cả không đi qua APISIX |
| 7 | Tải lên ảnh/PDF giả đuôi hoặc chứa chữ ký mã độc `DXOS-SELFTEST-MALWARE-MARKER` | Magic bytes check (`attachments.js`) + ClamAV `INSTREAM` (`scan.js`) | `node scripts/check-malware-scan.js`<br>`services/trace-api/test/scan.test.js` | Tệp sai định dạng / nhiễm mã độc bị `422` và không lưu |
| 8 | Gửi telemetry IoT qua MQTT với chữ ký **Ed25519** giả mạo | `services/iot-mqtt-bridge/` kiểm chữ ký Ed25519 theo `config/iot-devices.json` | `services/trace-api/test/iot-signing.test.js`<br>`node scripts/simulate-esp32-mqtt.js` | Gói tin sai chữ ký bị loại ngay ở tầng biên |
| 9 | Lấy đường cong nhiệt cũ tịnh tiến thời gian (`curve-replay`) hoặc dữ liệu tổng hợp quá mịn (`synthetic-smooth`) | Sakoe-Chiba DTW + kiểm tra bước nhảy lượng tử hóa nhiễu nhiệt | `services/trace-api/test/kiln.test.js` | Hệ thống gắn cờ cảnh báo gian lận và chuyển đề xuất duyệt tay |
| 10 | Kiểm tra bộ lọc chuẩn bị triển khai Internet thật | Kiểm mật khẩu yếu, `GOVERNANCE`, `CLAMAV_REQUIRED=false`, HTTP, `start-dev`, user thử | `node scripts/prod-check.js --env .env` | Bắt đủ các mục chưa đạt trước khi lên Internet |

---

## 3. Kiểm thử Tự động Cục bộ & CI

Lệnh kiểm chứng hiện tại (đã chạy đạt trên commit trước khi mở PR):
- **Backend Unit Tests:** `cd services/trace-api && npm test` — **264 / 264 bài test đạt** (259 bài ngoài `scan.test.js` + 5 bài trong `scan.test.js`).
- **Frontend TypeScript & Lint:** `cd frontend && npx tsc --noEmit && npx eslint src` — **0 lỗi**.
- **Proof of Freedom & Chuẩn mở:**
  - `node scripts/add-license-headers.js --check` — 100% tệp mã có `SPDX-License-Identifier: Apache-2.0`.
  - `node scripts/check-licenses.js` — kiểm tra đồng bộ **11 Docker images**, **3 phông chữ** (`Cormorant Garamond`, `Be Vietnam Pro`, `Geist Mono`), **30 phụ thuộc `trace-api`** và **384 phụ thuộc `frontend`**.
  - `node scripts/validate-schemas.js` — toàn bộ `config/*.json` và ví dụ mở rộng ngành thứ 3 (`docs/examples/sector-che-thai-nguyen/`) khớp `schemas/*.schema.json`, và `openapi.yaml` (`3.1.0`) hợp lệ.
  - `bash scripts/make-release-archive.sh --check` — kiểm tra gói phát hành sạch CRLF và không chứa tệp cấm.
- **CI Ubuntu Linux (`ubuntu-latest`):** Cả job kiểm tra tĩnh (`checks`) và job `Kiểm thử tích hợp Docker thật (Zero-Trust, OCOP BPMN, Audit, Sổ thu chi, Trợ lý AI)` đều tự động dựng Compose trên GitHub Actions (chạy `demo-zero-trust.js`, `check-ocop-flow.js`, `check-audit-log.js`, `seed-demo.js`, `check-ledger-trends.js`, `check-assistant-agent.js`) và PASS.
- **Supply Chain Security:** Xuất tự động **CycloneDX SBOM** (`npm sbom --sbom-format=cyclonedx --omit=dev`), kiểm tra lỗ hổng **CVE** (`npm audit --omit=dev --audit-level=high` — 0 lỗ hổng mức high/critical ở cả `trace-api` và `frontend`), và cấu hình **Dependabot** hàng tuần.
