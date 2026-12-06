# Thành phần và thư viện bên thứ ba

Dự án phát hành theo **Apache-2.0** (xem `LICENSE`, `NOTICE`). Tệp này nêu rõ các thành phần bên thứ ba dự án dùng, giấy phép của từng
thành phần, và cách dự án dùng chúng. **Dự án không sao chép, không chỉnh sửa và không phát hành kèm mã nguồn của bất kỳ dự án nào khác
trong kho mã**: các thư viện được cài qua trình quản lý gói (`npm ci`) và các dịch vụ chạy từ ảnh Docker chính thức chưa sửa đổi.

## 1. Dịch vụ chạy trong Docker (chưa sửa đổi, chạy như tiến trình riêng, giao tiếp qua mạng)

| Thành phần | Ảnh (phiên bản) | Giấy phép | Vai trò |
|---|---|---|---|
| Keycloak | `quay.io/keycloak/keycloak:26.6.3` | Apache-2.0 | Đăng nhập một lần (SSO), JWT, OTP |
| Apache APISIX | `apache/apisix:3.9.0-debian` | Apache-2.0 | Cổng API, kiểm soát truy cập biên mạng |
| etcd | `quay.io/coreos/etcd:v3.5.14` | Apache-2.0 | Kho cấu hình của APISIX |
| Flowable REST | `flowable/flowable-rest:7.0.1` | Apache-2.0 | Động cơ quy trình BPMN |
| PostgreSQL | `postgres:16` | PostgreSQL License (kiểu BSD/MIT) | Dữ liệu có cấu trúc |
| MinIO | `pgsty/minio` (ghim theo mã băm trong `docker-compose.yml`) | **AGPL-3.0** | Lưu trữ đối tượng (tệp, số liệu cảm biến, kho lạnh) |
| ClamAV | `clamav/clamav:1.4` (ghim theo mã băm trong `docker-compose.yml`) | **GPL-2.0** | Quét mã độc tệp đính kèm tải lên (`clamd`) |
| Mailpit | `axllent/mailpit:v1.34.1` | MIT | Hộp thư cục bộ cho kiểm thử tài khoản (profile `account-test`) |
| Eclipse Mosquitto | `eclipse-mosquitto:2` | EPL-2.0 / EDL-1.0 (BSD-3-Clause) | Broker MQTT thu nhận dữ liệu cảm biến biên (ESP32) |
| Caddy | `caddy:2-alpine` | Apache-2.0 | Reverse proxy HTTPS tự động (profile `prod`) |
| Ollama | `ollama/ollama:0.5.7` | MIT | Máy chủ LLM mã nguồn mở cục bộ tùy chọn cho trợ lý RAG (profile `ai`) |
| Qwen2.5 0.5B | `qwen2.5:0.5b` | Apache-2.0 | Mô hình trợ lý cục bộ tải qua Ollama |

**Về MinIO (AGPL-3.0):** dự án chỉ chạy MinIO như một dịch vụ riêng, dùng ảnh Docker nguyên bản và giao tiếp qua giao thức S3 chuẩn.
Mã của dự án **không** nhúng, liên kết hay sửa đổi mã MinIO, nên giấy phép AGPL của MinIO không áp đặt lên mã của dự án. Ảnh chính thức
`minio/minio` đã bị gỡ khỏi Docker Hub; dự án dùng bản phân phối cộng đồng `pgsty/minio` và ghim theo mã băm để bản dựng lặp lại được.

**Về ClamAV (GPL-2.0):** dự án chạy ClamAV trong container riêng từ ảnh chính thức chưa sửa đổi và chỉ giao tiếp qua giao thức TCP nội bộ (`clamd:3310`).
Mã của dự án không nhúng, liên kết tĩnh/động hay sửa đổi mã nguồn ClamAV, nên điều khoản GPL-2.0 không lan sang mã Apache-2.0 của dự án.

**Về Docker:** Docker Engine và Docker Compose là mã nguồn mở (Apache-2.0). Docker Desktop (Windows/macOS) là phần mềm riêng của
Docker Inc., chỉ là cách tiện lợi để chạy Docker Engine; trên Linux dùng thẳng Docker Engine.

## 2. Thư viện Node.js dùng trực tiếp

Phiên bản chính xác nằm trong `package-lock.json` của từng thư mục; cài bằng `npm ci`.

**`frontend/` (giao diện Next.js)**

| Thư viện | Phiên bản | Giấy phép | Dùng để |
|---|---|---|---|
| next | 16.4.6 | MIT | Khung ứng dụng web |
| react, react-dom | 19.3.0 | MIT | Thư viện giao diện |
| keycloak-js | 26.2.5 | Apache-2.0 | Đăng nhập PKCE với Keycloak |
| qrcode | 1.5.4 | MIT | Sinh mã QR |
| tailwindcss, @tailwindcss/turbopack | 4.3.3 | MIT | Kiểu dáng (khi build) |
| typescript | 5.9.3 | Apache-2.0 | Kiểm tra kiểu (khi phát triển) |
| eslint, eslint-config-next, @types/* | 9.39.5 / 16.4.6 / các bản | MIT | Kiểm tra mã, khai báo kiểu (khi phát triển) |

**`services/trace-api/` (API Tầng 3)**

| Thư viện | Phiên bản | Giấy phép | Dùng để |
|---|---|---|---|
| pg | 8.23.1 | MIT | Kết nối PostgreSQL |
| pdfkit | ^0.21.0 | MIT | Xuất sổ thu chi (S1a/S3-HKD) và biên bản OCOP dạng PDF hỗ trợ tiếng Việt có dấu |
| @duckdb/node-api | 2.0.0-r.1 | MIT | Ghi/đọc tệp Parquet và truy vấn phân tích (DuckDB) cho kho dữ liệu; kéo theo các gói nhị phân `@duckdb/node-bindings-*` (MIT) theo hệ điều hành |

Phần còn lại của `trace-api` chỉ dùng thư viện chuẩn của Node.js (không phụ thuộc thêm).

## 3. Tóm tắt giấy phép của toàn bộ cây phụ thuộc (kể cả gián tiếp)

Kiểm tra tự động qua `node scripts/check-licenses.js` (cập nhật ngày 06/12/2026) xác nhận toàn bộ cây phụ thuộc đều tương thích Apache-2.0 (0 gói không tương thích):

- **`frontend/` (384 gói trực tiếp & gián tiếp):** MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, MPL-2.0, CC-BY-4.0 (`caniuse-lite`), CC0-1.0, 0BSD, BlueOak-1.0.0, Python-2.0 (`argparse`, chỉ lúc phát triển), cùng các gói nhị phân tùy chọn `@img/sharp-*` (`LGPL-3.0-or-later`, `Apache-2.0 AND LGPL-3.0-or-later [AND MIT]`, không sửa đổi và không phát hành kèm mã nguồn).
- **`services/trace-api/` (30 gói trực tiếp & gián tiếp):** MIT, ISC, Apache-2.0 (`detect-libc`) (gồm PostgreSQL, DuckDB và `pdfkit`).

Tất cả đều là giấy phép tự do, tương thích với việc phát hành mã của dự án theo Apache-2.0. Dự án không sửa đổi mã của bất kỳ thư viện nào.

## 4. Phông chữ và tài nguyên

| Tài nguyên | Giấy phép | Cách dùng |
|---|---|---|
| Cormorant Garamond | SIL Open Font License 1.1 | Phông tiêu đề (`h1`–`h2`) và menu, nạp lúc build qua `next/font/google` và lưu cục bộ trong theme đăng nhập Keycloak |
| Be Vietnam Pro | SIL Open Font License 1.1 | Phông nội dung, nhãn, nút, bảng biểu, nạp lúc build qua `next/font/google` và lưu cục bộ trong theme đăng nhập Keycloak |
| Geist Mono | SIL Open Font License 1.1 | Phông cho mã và khóa, nạp lúc build qua `next/font/google` (không lưu trong kho mã) |
| PatternFly (trong theme đăng nhập Keycloak) | MIT | Theme đăng nhập `keycloak/themes/dxos` **kế thừa** theme `keycloak.v2` có sẵn của Keycloak; dự án chỉ thêm tệp CSS và bản dịch của riêng mình |

## 5. Tài liệu tham khảo và nội dung do dự án tự viết

- Toàn bộ mã, kịch bản, cấu hình, tài liệu và quy trình BPMN trong kho mã này do nhóm dự án viết, phát hành theo Apache-2.0.
- Bộ khung OCOP trong `config/ocop-profiles.json` (`hanoi-2026`) đã đối chiếu khung Quyết định 26/2026/QĐ-TTg & Quyết định 3488/QĐ-UBND (`verified: true`, trừ tham số vận hành `reminders`/`attachments`); các ngưỡng kỹ thuật trong `config/kiln-profiles.json` và mẫu sổ trong `config/ledger-profiles.json` giữ `verified: false` để đơn vị vận hành xác nhận tại địa phương trước khi áp dụng chính thức.
