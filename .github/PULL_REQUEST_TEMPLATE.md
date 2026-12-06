## Mô tả thay đổi
<!-- Tóm tắt ngắn gọn thay đổi này giải quyết vấn đề gì và thuộc phần nào (docs / config / infra / trace-api / frontend / tests) -->

## Kiểm tra đã chạy
- [ ] `node scripts/add-license-headers.js --check` (mọi tệp mã mới/sửa đều có `SPDX-License-Identifier: Apache-2.0`)
- [ ] `node scripts/check-licenses.js` (phụ thuộc tương thích Apache-2.0 & đồng bộ `THIRD-PARTY-NOTICES.md`)
- [ ] `node scripts/validate-schemas.js` (nếu có chỉnh `config/*.json`, `schemas/*.json` hoặc `openapi.yaml`)
- [ ] `cd services/trace-api && npm test`
- [ ] `cd frontend && npx tsc --noEmit && npx eslint src`

## Cam kết vệ sinh kho mã & bảo mật
- [ ] Không chứa tệp nhạy cảm hoặc tệp cục bộ máy cá nhân (`.env`, khóa bí mật Ed25519, `docker-compose.override.yml`, `.claude/`, `noi-dung-bao-cao/`).
- [ ] Mọi tệp mới/sửa sử dụng kết thúc dòng **LF (`\n`)** (không CRLF).
- [ ] Không tạo dữ liệu giả bằng LLM; mọi số liệu cấu hình tham khảo giữ nguyên `"verified": false` cho tới khi có xác nhận chính thức.
