# ADR-0004: Chống gian lận IoT bằng Chữ ký Ed25519, Heat Work & Sakoe-Chiba DTW

- **Trạng thái:** Đã áp dụng
- **Ngày:** 2026-11-26

## Bối cảnh

Khóa dữ liệu WORM trên MinIO chỉ đảm bảo dữ liệu **sau khi đã ghi lên server không bị sửa**, nhưng chưa đủ để chống hai kiểu gian lận phổ biến ngoài thực tế:
1. Ai đó giả mạo thiết bị bơm dữ liệu giả qua HTTP nếu lộ thông tin kết nối.
2. Lấy nguyên đường cong nhiệt độ của một mẻ nung đạt chuẩn trong quá khứ, dịch thời gian sang hôm nay để nộp lại (**replay attack**) hoặc dùng hàm toán học trơn tru tạo đường cong giả (**synthetic smoothing**).

## Quyết định kiến trúc

Kết hợp 3 lớp phòng vệ từ tầng biên cảm biến đến tầng phân tích trên máy chủ:

1. **Xác thực phần cứng tại tầng biên MQTT bằng Ed25519:**
   - Thiết bị (ví dụ ESP32) gửi gói tin qua Eclipse Mosquitto (`services/iot-mqtt-bridge/`).
   - `iot-mqtt-bridge` xác thực chữ ký **Ed25519** đối chiếu khóa công khai đăng ký trong `config/iot-devices.json` ([`services/trace-api/iot-signing.js`](../../services/trace-api/iot-signing.js)) trước khi đổi token Keycloak `dxos-iot` và ghi WORM vào thư mục riêng của gateway trên MinIO.
2. **Phân tích vật lý quá trình nung bằng Heat Work (°C·giờ):**
   - Trong [`services/trace-api/kiln.js`](../../services/trace-api/kiln.js), thay vì chỉ nhìn đỉnh nhiệt (`peak`), máy chủ tích phân hình thang diện tích nhiệt tích lũy trên ngưỡng giữ (`heatWorkCh`) để phản ánh đúng năng lượng thực tế truyền vào sản phẩm.
3. **So khớp hình dạng & Phát hiện đường cong giả (`Sakoe-Chiba DTW`, `curve-replay`, `synthetic-smooth`):**
   - Dùng **Dynamic Time Warping với dải Sakoe-Chiba** để so khớp hình dạng đường cong kể cả khi tốc độ gia nhiệt/giữ nhiệt co giãn nhẹ.
   - Phát hiện **`curve-replay`**: đối chiếu tương quan hình dạng và độ lệch giữa mẻ mới và các mẻ cũ cùng thiết bị để bắt lỗi phát lại đường cong cũ.
   - Phát hiện **`synthetic-smooth`**: phân tích độ lượng tử hóa bước nhảy nhiễu nhiệt thực tế (nhiễu cảm biến thật không phẳng tuyệt đối như hàm nội suy).

## Hệ quả & Đánh đổi

- **Ưu điểm:** Giải quyết đồng thời tính xác thực nguồn phát (biên MQTT), tính bất biến lưu trữ (WORM), và tính chân thực vật lý của đường cong nhiệt.
- **Đánh đổi:** Ngưỡng nhiệt & `heatWork` trong `config/kiln-profiles.json` hiện mang tính tham khảo minh họa (`"verified": false`); khi triển khai ở từng làng nghề cụ thể cần nghệ nhân/chuyên gia hiệu chỉnh theo loại men, kích thước lò và cảm biến thực tế.

## Kiểm chứng trong kho mã

- Chữ ký Ed25519 & cầu nối MQTT: [`services/trace-api/iot-signing.js`](../../services/trace-api/iot-signing.js), [`services/iot-mqtt-bridge/bridge.js`](../../services/iot-mqtt-bridge/bridge.js), [`scripts/simulate-esp32-mqtt.js`](../../scripts/simulate-esp32-mqtt.js)
- Phân tích Heat Work, DTW & chống giả lập: [`services/trace-api/kiln.js`](../../services/trace-api/kiln.js), [`services/trace-api/test/kiln.test.js`](../../services/trace-api/test/kiln.test.js)
