# Chính sách Bảo mật (`SECURITY.md`)

Cộng đồng và nhóm phát triển **Làng Nghề Số (`langnghe-dx-os`)** coi an toàn dữ liệu và tính toàn vẹn truy xuất nguồn gốc là yêu cầu cốt lõi của nền tảng.

---

## 1. Phiên bản được hỗ trợ

| Nhánh / Phiên bản | Trạng thái hỗ trợ |
|---|---|
| `main` (mới nhất) | Được hỗ trợ cập nhật bảo mật |
| `1.0.x` | Được hỗ trợ cập nhật bảo mật (bản phát hành chính thức) |
| `< 1.0.0` | Ngừng hỗ trợ (vui lòng nâng cấp lên bản mới nhất kèm LF/Zero-Trust fixes) |

---

## 2. Báo cáo lỗ hổng có trách nhiệm (Responsible Disclosure)

Nếu bạn phát hiện lỗ hổng bảo mật (vượt quyền HTX, rò rỉ khóa/secret, giả mạo dữ liệu IoT, XSS/injection, hoặc bypass Object Lock), **vui lòng không mở GitHub Issue công khai**. Hãy báo cáo riêng tư theo một trong hai kênh:

1. **GitHub Private Vulnerability Reporting / Security Advisory:** Sử dụng tab **Security → Advisories → Report a vulnerability** trên kho GitHub `dochicongg-lang/langnghe-dx-os`.
2. **Liên hệ trực tiếp người duy trì dự án** kèm mô tả bước tái hiện tối thiểu (PoC), phạm vi ảnh hưởng và đề xuất khắc phục (nếu có).

**Cam kết phản hồi:** Xác nhận tiếp nhận trong vòng **48 giờ**, đánh giá mức độ và phản hồi kế hoạch xử lý trong **7 ngày làm việc**.

---

## 3. Mô hình Đe dọa & Lớp phòng vệ Zero-Trust (Threat Model)

| Bề mặt tấn công | Cơ chế phòng vệ | Tài liệu / Mã kiểm chứng |
|---|---|---|
| **Đọc chéo dữ liệu giữa các HTX (`coop` isolation)** | Mọi API nghiệp vụ đi qua **Apache APISIX + Keycloak JWT**; `trace-api` xác thực claim `coop` và `config/access.json`, trả `404` nếu ngoài phạm vi sở hữu. | [`services/trace-api/access.js`](services/trace-api/access.js), [`scripts/demo-zero-trust.js`](scripts/demo-zero-trust.js) |
| **Giả mạo tiêu đề danh tính (`X-Audit-User`, `X-DXOS-*`)** | Plugin Lua chạy ở pha `rewrite` trên APISIX luôn ghi đè tiêu đề do client tự đặt; các route không xác thực (`s3`, `public`) đánh dấu `verified = false`. | [`scripts/gen-access.js`](scripts/gen-access.js), [`services/trace-api/audit.js`](services/trace-api/audit.js) |
| **Truy cập trái phép Flowable REST** | Flowable không mở cổng ra host; `trace-api` chỉ gọi được đúng 3 thao tác quy trình OCOP qua cổng nội bộ `:9081` + `FLOWABLE_PROXY_KEY`. | [`apisix/flowable-internal.lua`](apisix/flowable-internal.lua), [`scripts/check-flowable-internal.js`](scripts/check-flowable-internal.js) |
| **Xóa/sửa nhật ký kiểm toán & số liệu cảm biến** | Nhật ký `audit_log` dùng trigger chặn `UPDATE/DELETE/TRUNCATE`, chuỗi băm SHA-256 nối từ `GENESIS`, và neo định kỳ vào bucket WORM `dxos-audit`. | [`services/trace-api/audit.js`](services/trace-api/audit.js), [`scripts/check-audit-anchor.js`](scripts/check-audit-anchor.js) |
| **Giả mạo số liệu IoT từ biên hoặc phát lại đường cong cũ** | `iot-mqtt-bridge` xác thực chữ ký **Ed25519** theo khóa công khai thiết bị; `kiln.js` tính Heat Work, Sakoe-Chiba DTW và phát hiện `curve-replay` / `synthetic-smooth`. | [`services/trace-api/iot-signing.js`](services/trace-api/iot-signing.js), [`services/trace-api/kiln.js`](services/trace-api/kiln.js) |
| **Tệp đính kèm chứa mã độc / giả mạo định dạng** | Kiểm tra magic bytes nội dung, giới hạn kích thước, quét **ClamAV 1.4** (`INSTREAM` TCP) và lưu tách biệt tại bucket `dxos-docs` không xóa. | [`services/trace-api/attachments.js`](services/trace-api/attachments.js), [`services/trace-api/scan.js`](services/trace-api/scan.js) |

---

## 4. Ranh giới an toàn bắt buộc trước khi triển khai Internet thật

Dự án công bố minh bạch các giới hạn của cấu hình phát triển mặc định:

1. **Khóa Object Lock phải dùng `COMPLIANCE`:** Phiên bản MinIO đang dùng cho phép gỡ khóa `GOVERNANCE` qua header `x-amz-bypass-governance-retention: true` nếu gọi thẳng vào MinIO (dù APISIX đã chặn ở route `s3`). Triển khai thật **bắt buộc** đặt `IOT_LOCK_MODE=COMPLIANCE` và `IOT_LOCK_CONFIRM_COMPLIANCE=yes` (không hoàn tác).
2. **Bật bắt buộc quét mã độc:** Chế độ **Lite** mặc định đặt `CLAMAV_REQUIRED=false` (ghi nhận `avStatus: "skipped-lite-profile"`) để giảm RAM trên máy cấu hình thấp. Triển khai thật **bắt buộc** chạy profile `full` với `CLAMAV_REQUIRED=true`.
3. **Bắt buộc thay bí mật & HTTPS:** Đổi toàn bộ mật khẩu mặc định, xóa tài khoản thử (`admin`, `gom`, `lua`, `htxgom`, `htxlua`, `ocop`, `viewer`), chuyển Keycloak sang chế độ `start` sau reverse proxy HTTPS, và chạy vượt qua toàn bộ kiểm tra của `node scripts/prod-check.js --env .env` (xem [`docs/TRIEN-KHAI-INTERNET.md`](docs/TRIEN-KHAI-INTERNET.md)).
