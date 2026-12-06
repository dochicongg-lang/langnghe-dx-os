# Đóng góp cho Làng Nghề Số

Cảm ơn bạn quan tâm đến dự án. Dự án phát hành theo giấy phép [Apache-2.0](LICENSE); khi gửi đóng góp, bạn đồng ý đóng góp của mình được phát hành theo cùng giấy phép và tuân thủ [Quy tắc ứng xử cộng đồng](CODE_OF_CONDUCT.md).

## Báo lỗi, đề xuất & bảo mật
- **Lỗi:** mở một [issue báo lỗi](https://github.com/dochicongg-lang/langnghe-dx-os/issues/new?template=bug_report.md), mô tả cách tái hiện, kết quả mong đợi và thực tế, phiên bản (xem `CHANGELOG.md`).
- **Đề xuất tính năng:** mở issue theo mẫu [Đề xuất tính năng](https://github.com/dochicongg-lang/langnghe-dx-os/issues/new?template=feature_request.md).
- **Mở rộng ngành nghề mới (Open-Core):** mở issue theo mẫu [Đề xuất mở rộng ngành nghề mới](https://github.com/dochicongg-lang/langnghe-dx-os/issues/new?template=sector_proposal.md) và tham khảo bộ cấu hình mẫu [Ngành Chè Tân Cương – Thái Nguyên](docs/examples/sector-che-thai-nguyen/README.md).
- **Lỗ hổng bảo mật:** **không** đăng công khai chi tiết khai thác lên issue; xem hướng dẫn báo cáo riêng tư tại [SECURITY.md](SECURITY.md).
- Các giới hạn đã biết của dự án được theo dõi tại [SECURITY.md](SECURITY.md) và các issue gắn nhãn `known-limitation`.

## Chạy dự án để phát triển
Xem mục "Chạy nhanh" và chi tiết từng bước tại [docs/HUONG-DAN-CHAY.md](docs/HUONG-DAN-CHAY.md) và [README.md](README.md). Tóm tắt:
```bash
bash scripts/upgrade.sh         # hạ tầng Docker chế độ Lite + cấu hình Keycloak/APISIX/MinIO
cd frontend && npm ci && npm run dev
```

## Trước khi gửi pull request
Chạy đầy đủ các bước kiểm tra tĩnh sau (CI trên GitHub Actions tự động chạy lại các bước kiểm tra tĩnh cùng với tích hợp Docker thật trên `ubuntu-latest`):
```bash
node scripts/add-license-headers.js --check                     # 1. Mọi tệp mã có dòng giấy phép SPDX
node scripts/validate-schemas.js                                # 2. JSON Schema cấu hình + OpenAPI 3.1 + ví dụ ngành thứ 3
node scripts/check-licenses.js                                  # 3. Đồng bộ giấy phép phụ thuộc & THIRD-PARTY-NOTICES.md
npm --prefix services/trace-api audit --omit=dev --audit-level=high  # 4. Quét lỗ hổng CVE phụ thuộc backend
npm --prefix frontend audit --omit=dev --audit-level=high            # 5. Quét lỗ hổng CVE phụ thuộc frontend
cd services/trace-api && npm test && cd ../..                   # 6. Test đơn vị backend (264 test)
cd frontend && npx next typegen && npx tsc --noEmit && npx eslint src && cd ..  # 7. Kiểu và lint frontend
bash scripts/tests/test-env-sync.sh                             # 8. Script đồng bộ .env
bash scripts/make-release-archive.sh --check                    # 9. Kiểm tra gói phát hành sạch CRLF & mục cấm
```
Khi chạy kèm hạ tầng Docker, kiểm chứng thêm các kịch bản chạy thật:
```bash
node scripts/demo-zero-trust.js                                 # Zero-Trust đa HTX
bash scripts/check-iot-permissions.sh                           # Phân quyền MinIO & APISIX S3
node scripts/check-ocop-flow.js                                 # Quy trình OCOP thật qua Flowable
node scripts/check-audit-log.js                                 # Toàn vẹn chuỗi băm nhật ký kiểm toán
```
Việc thay đổi phân quyền, cổng gác hay dữ liệu cần thêm kiểm tra chạy thật **có đối chứng dương** (chứng minh phép thử bắt được lỗi) vào các script `scripts/check-*`.

## Quy trình nhánh & review cho nhóm phát triển
1. Thiết lập đúng danh tính tác giả trước khi commit (`git config --global user.name "<Tên thật>"` và `user.email`).
2. Luôn tách nhánh mới từ `main` (ví dụ `feat/...`, `fix/...`, `docs/...`), **không** push thẳng các thay đổi lớn lên `main`.
3. Điền đầy đủ checklist trong [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md) khi mở Pull Request và nhờ thành viên khác trong nhóm review chéo.
4. **Không** commit `.env`, `docker-compose.override.yml`, khóa bí mật, tài liệu nội bộ (`noi-dung-bao-cao/`) hay dòng `Co-Authored-By:` không liên quan vào lịch sử Git.

## Quy ước mã nguồn
- Tệp mã mới phải có dòng `SPDX-License-Identifier: Apache-2.0` ở đầu (chạy `node scripts/add-license-headers.js`) và dùng kết thúc dòng **LF** (`\n`).
- Quyền truy cập được khai báo ở **một nơi**: `config/access.json`; không ghi cứng tên vai trò ở nơi khác.
- Tầng 1 không có giao diện: mọi giao diện nằm ở `frontend/`.
- Mỗi thay đổi đáng chú ý ghi vào `CHANGELOG.md`, mục "Chưa phát hành".
