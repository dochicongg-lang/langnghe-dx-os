# ADR-0001: Dùng MinIO Object Lock (WORM) + Chuỗi băm kiểm toán thay cho Blockchain

- **Trạng thái:** Đã áp dụng
- **Ngày:** 2026-11-14 (cập nhật 2026-12-03)

## Bối cảnh

Truy xuất nguồn gốc làng nghề và nhật ký xử lý hồ sơ OCOP yêu cầu bằng chứng cảm biến lò nung và lịch sử thao tác **không thể bị sửa hoặc xóa lén**, kể cả bởi người vận hành hệ thống thông thường. Một hướng phổ biến là dựng mạng Blockchain (Hyperledger Fabric / EVM private chain) để lưu hash giao dịch.

## Các phương án đã cân nhắc

1. **Dùng Private Blockchain:** Tăng thêm nhiều node/peer/orderer tiêu tốn RAM, khó triển khai gọn trên hạ tầng HTX/Liên minh HTX cấp tỉnh, và bản thân chuỗi khối không lưu trực tiếp đường cong nhiệt độ hàng nghìn điểm hay tệp PDF đính kèm.
2. **Chỉ dùng PostgreSQL thông thường:** Dễ bị chỉnh sửa trực tiếp bằng quyền DBA (`UPDATE`/`DELETE`), không phát hiện được việc cắt bớt các dòng cuối hoặc tính lại toàn bộ bảng.
3. **MinIO S3 Object Lock (WORM) + Bảng `audit_log` chuỗi băm SHA-256 + Neo định kỳ (Đã chọn):**
   - Dữ liệu cảm biến ghi vào bucket `dxos-iot` bật **Object Lock** (`IOT_RETENTION_DAYS=1825`); ghi đè chỉ tạo phiên bản mới, xóa thường chỉ tạo delete marker, `trace-api` đọc lại phiên bản ghi đầu tiên qua tài khoản chỉ-đọc `TRACE_S3_USER`.
   - `audit_log` trong PostgreSQL chặn `UPDATE/DELETE/TRUNCATE` bằng trigger và nối chuỗi `SHA-256(prev_hash + payload)` từ `GENESIS`.
   - Định kỳ `trace-api` ghi **bản neo** (`{id, hash, count, at}`) sang bucket WORM riêng `dxos-audit` bằng tài khoản `trace-anchor` (không có quyền xóa).

## Hệ quả & Đánh đổi

- **Ưu điểm:**
  - Nhẹ hơn nhiều so với Blockchain, giữ nguyên 100% chuẩn mở S3/SQL quen thuộc, quản trị sao lưu bằng `pg_dump` và `tar`.
  - Phát hiện tức thì 3 kiểu tấn công: ghi đè/xóa số liệu IoT (`object-overwritten`/`object-deleted`), sửa dòng giữa chuỗi kiểm toán, và cắt đuôi hoặc tính lại toàn bộ bảng kiểm toán.
- **Đánh đổi & giới hạn đã biết:**
  - Phiên bản MinIO đang dùng (`pgsty/minio`) cho phép bypass chế độ `GOVERNANCE` qua header `x-amz-bypass-governance-retention: true` nếu gọi thẳng vào MinIO (dù APISIX đã chặn header này ở route `s3`). Do đó môi trường Internet thật **bắt buộc** dùng `IOT_LOCK_MODE=COMPLIANCE` (không hoàn tác).

## Kiểm chứng trong kho mã

- Cơ chế chuỗi băm & bản neo: [`services/trace-api/audit.js`](../../services/trace-api/audit.js)
- Đối chứng S3 Object Lock & bypass guard: [`scripts/check-minio-lock-modes.js`](../../scripts/check-minio-lock-modes.js), [`scripts/check-iot-permissions.sh`](../../scripts/check-iot-permissions.sh)
- Đối chứng cắt đuôi / sửa chuỗi audit: [`scripts/check-audit-log.js`](../../scripts/check-audit-log.js), [`scripts/check-audit-anchor.js`](../../scripts/check-audit-anchor.js)
