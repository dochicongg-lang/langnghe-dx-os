# Làng Nghề Số — Giao diện Web (`frontend`)

Ứng dụng giao diện người dùng (Tầng 2) của nền tảng **Làng Nghề Số (`langnghe-dx-os`)**, xây dựng bằng **Next.js 16 (App Router)**, **React 19**, **Tailwind CSS 4** và xác thực **Keycloak OIDC PKCE** (`keycloak-js`).

## Khởi chạy & kiểm tra cục bộ

```bash
npm ci                 # Cài đặt phụ thuộc
npm run dev            # Chạy chế độ phát triển tại http://localhost:3000
npx next typegen       # Sinh kiểu route Next.js
npx tsc --noEmit       # Kiểm tra kiểu TypeScript
npx eslint src         # Kiểm tra quy tắc mã nguồn ESLint
```

> Khi chạy toàn hệ thống bằng Docker Compose (`bash scripts/upgrade.sh` hoặc `docker compose up -d`), giao diện được đóng gói dạng **Next.js standalone** trong container `dxos-frontend` và chuyển tiếp `/realms/*` sang Keycloak cùng gốc.

Xem tài liệu đầy đủ tại [`../README.md`](../README.md) và [`../docs/HUONG-DAN-CHAY.md`](../docs/HUONG-DAN-CHAY.md).
