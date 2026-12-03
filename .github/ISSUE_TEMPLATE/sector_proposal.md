---
name: Đề xuất mở rộng ngành nghề mới
about: Đóng góp cấu hình JSON cho một làng nghề hoặc đặc sản mới theo chuẩn Open-Core
title: "[Ngành mới] "
labels: enhancement, data, help wanted
---

**Tên ngành nghề & Địa phương**
Ví dụ: *Nước mắm Phú Quốc*, *Nón lá Chuông*, *Chiếu cói Nga Sơn*...

**Chuỗi công đoạn đề xuất (5–7 bước)**
1. …
2. …
3. …
4. …
5. …

**Công đoạn có cảm biến / tiêu chuẩn nhiệt-ẩm cần giám sát**
- Công đoạn gắn cảm biến (`sensorStage`):
- Thông số đo (nhiệt độ, độ ẩm, thời gian ủ/sấy/nung...) & ngưỡng an toàn dự kiến:
- Trạng thái xác nhận chuyên gia (`verified: true/false`):

**Nhóm sản phẩm OCOP tương ứng**
Khóa trong `config/ocop-profiles.json` (ví dụ: `thu-cong-my-nghe`, `thuc-pham`, `do-uong`...).

**Danh sách kiểm tra (nếu gửi kèm PR cấu hình JSON)**
- [ ] Cấu hình ngành khớp `schemas/sectors.schema.json`
- [ ] Hồ sơ ngưỡng cảm biến khớp `schemas/kiln-profiles.schema.json`
- [ ] Tham khảo bộ mẫu chuẩn tại `docs/examples/sector-che-thai-nguyen/`
- [ ] Đã chạy `node scripts/validate-schemas.js` không báo lỗi
