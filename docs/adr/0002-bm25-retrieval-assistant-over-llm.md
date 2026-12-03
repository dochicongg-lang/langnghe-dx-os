# ADR-0002: Trợ lý tra cứu BM25 trích dẫn nguyên văn cấu hình thay cho LLM tự do

- **Trạng thái:** Đã áp dụng
- **Ngày:** 2026-11-15 (cập nhật 2026-12-03)

## Bối cảnh

Nghệ nhân và cán bộ hợp tác xã thường cần hỏi nhanh quy định hồ sơ OCOP (thang điểm 100, ngưỡng sao 3–5, thời hạn sơ duyệt 15 ngày làm việc, danh mục giấy tờ theo nhóm sản phẩm, hiệu lực gia hạn 36 tháng) hoặc ngưỡng nhiệt của từng ngành nghề. Nếu gắn một mô hình sinh văn bản (LLM) gọi API ngoài hoặc sinh câu trả lời tự do, hệ thống đối mặt hai rủi ro lớn: **ảo giác số liệu pháp lý (hallucination)** và **phụ thuộc API đóng / chi phí vận hành** trái tinh thần Proof of Freedom.

## Các phương án đã cân nhắc

1. **Gọi Cloud LLM API (OpenAI / Gemini API):** Phụ thuộc kết nối Internet và khóa API thương mại, tăng chi phí định kỳ cho HTX, cần kiểm soát chặt prompt injection và ảo giác.
2. **Chạy Local LLM (Ollama 7B/8B):** Yêu cầu 8–16 GB RAM/VRAM riêng cho mô hình ngôn ngữ, vượt quá cấu hình laptop/server nhỏ 2–4 GB RAM của HTX.
3. **Trợ lý tra cứu BM25 trên kho tri thức sinh từ cấu hình đang chạy (Đã chọn):**
   - [`services/trace-api/assistant.js`](../../services/trace-api/assistant.js) tự động dựng các đoạn tri thức trực tiếp từ `config/ocop-profiles.json`, `config/kiln-profiles.json`, `config/access.json` và `config/assistant-faq.json`.
   - Chuẩn hóa bỏ dấu tiếng Việt (`NFD` + `đ -> d`) để tìm chính xác cả khi người dùng gõ có dấu hoặc không dấu; yêu cầu ngưỡng phủ trọng số IDF (`coverage >= 0.5`).
   - Khi không đủ độ khớp thì trả `matched: false` kèm gợi ý người có thẩm quyền (`referral`), tuyệt đối không đoán bừa.

## Hệ quả & Đánh đổi

- **Ưu điểm:**
  - **0% ảo giác số liệu:** Mọi con số trả lời đều lấy trực tiếp từ tệp cấu hình đang vận hành của hệ thống.
  - **100% Proof of Freedom & Offline-ready:** Không tốn chi phí API, chạy trong vài mili-giây trên CPU thường.
  - Đã có sẵn giao diện `/tro-ly` và API `POST /api/trace/v1/assistant/ask` làm tầng truy xuất nền (retriever), sẵn sàng gắn thêm bước tổng hợp bằng Ollama/RAG sau này nếu hạ tầng có GPU.
- **Đánh đổi:**
  - Không hỗ trợ hội thoại nhiều lượt linh hoạt hoặc suy luận tổng hợp ngoài kho tri thức cấu hình + FAQ.

## Kiểm chứng trong kho mã

- Thuật toán BM25 & trích nguồn: [`services/trace-api/assistant.js`](../../services/trace-api/assistant.js)
- Kiểm thử đơn vị & đối chứng thật: [`services/trace-api/test/assistant.test.js`](../../services/trace-api/test/assistant.test.js), [`scripts/check-assistant-agent.js`](../../scripts/check-assistant-agent.js)
