# Ví dụ Mở rộng Ngành nghề thứ 3: Chè Tân Cương (Thái Nguyên)

Thư mục này minh họa khả năng mở rộng **Open-Core / Zero-FE-Code-Change** của `langnghe-dx-os`: thêm một ngành nghề mới (ngoài *Gốm sứ* và *Lụa và dệt*) chỉ bằng cấu hình JSON có kiểm chuẩn bởi `schemas/*.schema.json`.

---

## Tệp đi kèm
1. [`sector-entry.json`](sector-entry.json): Định nghĩa ngành `che`, 7 công đoạn chế biến chè truyền thống (công đoạn gắn cảm biến `sao-len-huong`), thiết bị mặc định `roaster-01` và nhóm OCOP `do-uong`.
2. [`kiln-profile-entry.json`](kiln-profile-entry.json): Hồ sơ phân tích đường cong nhiệt cho máy/chảo sao chè (`che-sao-huong`, đặt `"verified": false` — số liệu minh họa tham khảo, cần nghệ nhân/kỹ sư chè xác nhận trước khi dùng thật).

---

## Cách tích hợp thử (3 bước, không sửa 1 dòng Frontend/Backend)

1. **Ghép cấu hình:**
   - Thêm đối tượng trong [`sector-entry.json`](sector-entry.json) vào mảng `"sectors"` của [`config/sectors.json`](../../../config/sectors.json).
   - Thêm khối `"che-sao-huong"` trong [`kiln-profile-entry.json`](kiln-profile-entry.json) vào `"profiles"` (và ánh xạ `"byCategory"` / `"byKeyword"` nếu cần) trong [`config/kiln-profiles.json`](../../../config/kiln-profiles.json).
   - *(Nếu cần giả lập hoặc thu nhận IoT cho thiết bị `roaster-01`)*: khai báo thêm `roaster-01` trong [`config/iot-devices.json`](../../../config/iot-devices.json).
2. **Kiểm chuẩn JSON Schema:**
   ```bash
   node scripts/validate-schemas.js
   ```
3. **Nạp lại `trace-api`:**
   ```bash
   docker compose restart trace-api
   ```
   Sau khi khởi động lại, giao diện giám sát, đường cong chuẩn và chuỗi 7 công đoạn chè tự động hiển thị qua API `GET /api/trace/v1/sectors` mà không cần sửa hoặc build lại mã Frontend.
