# ADR-0002: Trợ lý tra cứu BM25 trích dẫn nguyên văn cấu hình thay cho LLM tự do

- **Trạng thái:** Đã áp dụng
- **Ngày:** 2026-11-15 (cập nhật 2026-12-04)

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

## Cập nhật Giai đoạn 2 (2026-12-04): Hybrid Zero-Trust RAG 3 nhân vật & Zero-Leakage Privacy Guard

Để nâng tầm mảng **Intelligence** mà vẫn giữ 100% cam kết **0% ảo giác** và **bảo mật tuyệt đối dữ liệu nghiệp vụ**, hệ thống trợ lý đã được mở rộng thành kiến trúc 3 nhân vật với phân quyền hoàn toàn ở phía máy chủ:

1. **Cô lập 3 nhân vật (`buildRoleIndexes` + `resolvePersona` + `assistant-context.js`):**
   - **Người mua công khai (`/verify/[code]`):** qua tuyến riêng `assistant-public` trên APISIX (`POST /api/public/trace/assistant/ask`, không cần JWT, giới hạn tần suất `rate: 2, burst: 5`), chỉ đọc dữ liệu công khai của đúng mã sản phẩm đang quét (ẩn `owner`, `coop`, `created_by`, `actor`) và chỉ dùng tập FAQ `buyer`.
   - **Chủ thể sản xuất (`/tro-ly`):** chỉ nạp hồ sơ OCOP thuộc `owner_username`, chỉ ra giấy tờ bắt buộc còn thiếu, lý do `needs_revision` và sản phẩm thiếu IoT; bị chặn mọi truy vấn `audit_log` / `archive` / `lake`.
   - **Quản trị & Cán bộ điều hành (`/tro-ly` & nhúng trực tiếp trong `/intelligence`):** tổng hợp phễu OCOP, hồ sơ sắp/quá hạn 15 ngày, đề xuất `agent_proposals` chờ duyệt và chất lượng mẻ nung 90 ngày; riêng số liệu kiểm toán & kho lưu trữ chỉ nạp khi JWT có quyền `audit.read` / `archive.manage`.
2. **Hiểu câu hỏi tự soạn tiếng Việt & hội thoại nhiều lượt:** bổ sung mở rộng từ đồng nghĩa/viết tắt (`expandTokens`) và gộp ngữ cảnh tối đa 3 lượt hội thoại gần nhất (`sanitizeHistory` / `mergeFollowupQuery`).
3. **Cửa chặn 3 lớp chống lộ lọt dữ liệu nghiệp vụ (`Zero-Leakage Privacy Guard`):**
   - Hỗ trợ cả **Ollama cục bộ siêu nhẹ** (`--profile ai`, mặc định `qwen2.5:0.5b` phù hợp máy 8 GB RAM) lẫn cổng **OpenAI-compatible** tùy chọn (`LLM_API_URL` / `LLM_API_KEY` / `LLM_MODEL`).
   - `isLocalLlmUrl` phân biệt URL nội bộ/LAN riêng tư với API công cộng bên ngoài: khi trỏ ra endpoint bên ngoài mạng nội bộ, máy chủ **cấm tuyệt đối** gửi dữ liệu/câu hỏi nội bộ của Chủ thể sản xuất và Quản trị ra ngoài (`privacyMode: "local-only"`), và chỉ cho phép gọi với dữ liệu công khai (Người mua) sau khi khử PII (`sanitizeForExternalLlm`) + gắn `store: false` + header `X-No-Store: true`.
