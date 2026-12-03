# ADR-0005: Triển khai Multi-tenant cấp Tỉnh (cách ly `coop`) & 2 Chế độ Lite/Full

- **Trạng thái:** Đã áp dụng
- **Ngày:** 2026-11-26 (cập nhật 2026-12-03)

## Bối cảnh

Mỗi hợp tác xã (HTX) làng nghề thường không có đội ngũ IT hay ngân sách thuê máy chủ lớn cho cụm Keycloak + Flowable + APISIX + PostgreSQL + MinIO + ClamAV (~3,5 GB RAM). Ngược lại, khi sinh viên hoặc ban giám khảo chạy thử trên laptop 8–16 GB RAM, việc bật cứng toàn bộ 12 container kèm ClamAV (tốn riêng ~1,5 GiB RAM nạp mẫu virus và cần vài phút khởi động) khiến trải nghiệm khởi chạy chậm và nặng nề.

## Quyết định kiến trúc

1. **Mô hình Multi-tenant dùng chung cấp Tỉnh / Liên minh HTX:**
   - Một cụm hạ tầng duy nhất phục vụ nhiều HTX và nhiều ngành nghề khác nhau.
   - Claim `coop` trong JWT Keycloak gắn chặt từng người dùng với HTX sở hữu (`htx-demo`, `htx-lua`, ...); mọi API truy vấn sản phẩm, hồ sơ OCOP, tệp đính kèm và số liệu IoT (`GET /api/trace/v1/iot/readings`) đều lọc theo `coop` và `config/access.json`.
   - Danh mục ngành nghề và hồ sơ nung/nhuộm cấu hình động từ `config/sectors.json` và `config/kiln-profiles.json` (có `schemas/*.schema.json`), giúp mở rộng sang nghề thứ 3 mà không sửa mã Frontend.
2. **Phân tách Docker Compose Profiles (`Lite` mặc định vs `--profile full`):**
   - **Chế độ mặc định (Lite):** Chỉ chạy 8 dịch vụ nền (`postgres`, `minio`, `keycloak`, `flowable`, `etcd`, `apisix`, `trace-api`, `frontend`) + `minio-init`, tắt 5 engine Flowable không dùng (`CMMN`, `DMN`, `FORM`, `CONTENT`, `APP`), đặt `mem_limit` và tinh chỉnh JVM/PostgreSQL.
   - Đưa dịch vụ nặng/chuyên biệt vào profile: `clamav` (`full`), `mosquitto` & `iot-mqtt-bridge` (`iot`, `full`), `caddy` (`prod`, `full`).
   - Bổ sung cơ chế phụ thuộc mềm `CLAMAV_REQUIRED`: mặc định `false` ở Lite (chấp nhận tải tệp kèm ghi rõ `avStatus: "skipped-lite-profile"` vào metadata/lịch sử, vẫn chặn `422` nếu phát hiện mã độc khi ClamAV chạy), và `true` khi chạy Full/Production (chặn `503` fail-closed nếu `clamd` không sẵn sàng).

## Hệ quả & Đánh đổi

- **Ưu điểm:**
  - Cụm Lite khởi động tới trạng thái healthy trong **~43 giây** và chỉ tiêu tốn **~1,03 GiB RAM** đo thực tế cho cả 8 container, dễ chạy demo trên mọi laptop phổ thông.
  - Khi triển khai chính thức chỉ cần bật `--profile full` + `CLAMAV_REQUIRED=true`, chia sẻ chi phí hạ tầng cho hàng chục HTX trong cùng một tỉnh.
- **Đánh đổi:**
  - Chế độ Lite không quét virus tệp tải lên; `scripts/prod-check.js` chủ động đánh dấu `CLAMAV_REQUIRED=false` là **lỗi không đạt** nếu dùng cho triển khai Internet thật.

## Kiểm chứng trong kho mã

- Profile & giới hạn bộ nhớ: [`docker-compose.yml`](../../docker-compose.yml)
- Chính sách quét mềm & kiểm thử đơn vị: [`services/trace-api/scan.js`](../../services/trace-api/scan.js), [`services/trace-api/test/scan.test.js`](../../services/trace-api/test/scan.test.js)
- Kiểm tra sẵn sàng triển khai thật: [`scripts/prod-check.js`](../../scripts/prod-check.js)
