# ADR-0003: Khóa kín Flowable REST bằng Route Nội bộ APISIX (`:9081`)

- **Trạng thái:** Đã áp dụng
- **Ngày:** 2026-11-14

## Bối cảnh

Quy trình hỗ trợ hồ sơ OCOP chạy trên **Flowable 7.0.1** (`flowable/flowable-rest`). Trong quá trình kiểm chứng an toàn, nhóm phát hiện Flowable REST **không hỗ trợ phân quyền mịn theo nghiệp vụ**: bất kỳ tài khoản nào có quyền `access-rest-api` đều có thể gọi API quản trị engine, tạo/xóa người dùng Flowable hoặc triển khai/xóa định nghĩa quy trình BPMN.

## Các phương án đã cân nhắc

1. **Cấp cho `trace-api` tài khoản admin hoặc "tài khoản ít quyền" của Flowable:** Không giải quyết được rủi ro vì "ít quyền" trong Flowable REST vẫn thao tác được endpoint quản trị; nếu `trace-api` bị lộ biến môi trường thì toàn bộ Flowable bị chiếm quyền.
2. **Đặt một lớp Proxy Allowlist tại cổng nội bộ APISIX (`:9081`) (Đã chọn):**
   - Container `flowable` **không publish cổng nào ra host**.
   - `docker-compose.yml` gỡ bỏ `FLOWABLE_USER` / `FLOWABLE_PASSWORD` khỏi môi trường của `trace-api`.
   - APISIX lắng nghe thêm cổng nội bộ `:9081` (chỉ trong mạng Docker `dxos-net`, cấu hình qua `apisix/config.yaml`) với route `flowable-internal` sinh bởi [`scripts/gen-flowable-route.js`](../../scripts/gen-flowable-route.js) và script Lua [`apisix/flowable-internal.lua`](../../apisix/flowable-internal.lua).
   - Route này xác thực `X-Internal-Key` (`FLOWABLE_PROXY_KEY`) rồi gắn header `Basic` của Flowable ở phía gateway, **chỉ cho phép đúng 3 thao tác** của quy trình `dxosOcopSupport`: (1) khởi tạo tiến trình, (2) xem task theo `processInstanceId` cụ thể, (3) hoàn thành task (`action=complete`). Mọi route quản trị khác trả `403`.

## Hệ quả & Đánh đổi

- **Ưu điểm:**
  - Nguyên tắc tối thiểu đặc quyền (*Least Privilege*) được thực thi ở biên hạ tầng: kể cả khi mã `trace-api` bị khai thác cũng không thể tạo user hay phá engine Flowable.
  - Trình duyệt người dùng không bao giờ gọi trực tiếp Flowable cho nghiệp vụ OCOP mà đi qua `trace-api` (khóa dòng DB + máy trạng thái trong [`services/trace-api/ocop.js`](../../services/trace-api/ocop.js)).
- **Đánh đổi:**
  - Route công khai `/api/workflow/*` dành riêng cho quản trị (`admin`/`editor`) trên trang Process vẫn phải giữ Basic auth phía APISIX để triển khai BPMN; đã được bảo vệ bằng JWT + Lua chặn `identity/*`, `management/*` và mọi phương thức ghi với user không phải quản trị.
  - Cần giữ `hosts: ["apisix"]` + `priority: 100` trên route nội bộ và restart APISIX khi cập nhật `apisix/config.yaml`.

## Kiểm chứng trong kho mã

- Khuôn Lua & sinh route: [`apisix/flowable-internal.lua`](../../apisix/flowable-internal.lua), [`scripts/gen-flowable-route.js`](../../scripts/gen-flowable-route.js)
- Kiểm thử đối chứng 25 kịch bản (gọi từ bên trong container `trace-api` & kiểm tra cổng `9080`/`9081`): [`scripts/check-flowable-internal.js`](../../scripts/check-flowable-internal.js)
