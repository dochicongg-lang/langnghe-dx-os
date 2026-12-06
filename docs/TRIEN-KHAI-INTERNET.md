# Triển khai lên Internet

Tài liệu này là danh sách việc và các lệnh để đưa hệ thống ra Internet an toàn bằng **VPS Linux + Tên miền thật + Caddy HTTPS** (tự động cấp chứng chỉ Let's Encrypt).

Đầu ra chính của việc kiểm tra mức sẵn sàng là công cụ rà soát:

```bash
node scripts/prod-check.js                      # rà soát .env hiện tại, docker-compose.prod.yml (nếu có) và Keycloak
node scripts/prod-check.js --env .env.production  # rà soát một tệp cấu hình sẽ dùng khi triển khai
```

Nó liệt kê mục **ĐẠT**, **LƯU Ý** và **KHÔNG ĐẠT** (thoát mã 1 nếu còn mục không đạt), không sửa gì. Chạy trên máy phát triển sẽ báo nhiều mục không đạt: đó là đúng, vì máy phát triển cố ý dùng mật khẩu mẫu, `start-dev` và tài khoản thử.

## 0. Triển khai nhanh trên VPS Ubuntu 24.04 (P.A Việt Nam / Cloud Server)

1. **Chuẩn bị VPS & DNS:**
   - Gói tối thiểu: **4 GB RAM / 2+ vCPU / 40+ GB SSD** kèm **4 GB swap** (Cloud Server #2) chạy được cả chế độ gọn lẫn chế độ đầy đủ có ClamAV quét virus (`--mode demo --full --seed`, nhờ `deploy-vps.sh` build image trước rồi mới bật ClamAV); chọn **8 GB RAM** (Cloud Server #4) nếu cần thêm dư địa chịu tải nhiều người dùng hoặc bật Ollama AI.
   - Trên trang quản trị tên miền (P.A Việt Nam), trỏ bản ghi DNS `A` của tên miền (ví dụ `langngheso.id.vn` hoặc `truyxuat.example.vn`) về IPv4 public của VPS.
   - Mở tường lửa chỉ 3 cổng cần thiết (`22` SSH, `80` HTTP cấp SSL, `443` HTTPS):
     ```bash
     sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
     ```
   - *(Bắt buộc nếu VPS có 4 GB RAM)* tạo thêm 4 GB swap trước khi chạy script để tránh tràn RAM lúc build và khi ClamAV nạp mẫu virus:
     ```bash
     sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
     echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
     ```
2. **Cài Docker & chạy 1 lệnh triển khai tự động ([`scripts/deploy-vps.sh`](../scripts/deploy-vps.sh)):**
   ```bash
   git clone https://github.com/dochicongg-lang/langnghe-dx-os.git && cd langnghe-dx-os
   # Bản trình diễn / chấm thi ĐẦY ĐỦ (có ClamAV quét mã độc + MQTT Ed25519 + dữ liệu mẫu + HTTPS):
   bash scripts/deploy-vps.sh langngheso.id.vn --mode demo --full --seed

   # Hoặc bản trình diễn gọn (tắt ClamAV để nhẹ RAM tối đa):
   bash scripts/deploy-vps.sh langngheso.id.vn --mode demo --seed

   # HOẶC bản vận hành thật (COMPLIANCE + bắt buộc ClamAV + khóa cổng nội bộ):
   bash scripts/deploy-vps.sh truyxuat.example.vn --mode prod --full
   ```
   Script sẽ tự đồng bộ `.env`, sinh mật khẩu mạnh ngẫu nhiên, ghi `COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml` (chuyển Keycloak sang `start` và khóa cổng `3000`/`8080`/`9080`/`9180` về `127.0.0.1`), dựng container, cập nhật Keycloak redirect URI & APISIX CORS, bật Caddy HTTPS và chạy kiểm tra cuối.

## 1. Chuẩn bị thủ công (chi tiết cấu hình)

- Máy chủ Linux có Docker Engine và Docker Compose v2, tối thiểu khoảng 4 GB RAM (ClamAV dùng 1 đến 2 GB), đĩa đủ cho dữ liệu và bản sao lưu.
- Tên miền và bản ghi DNS trỏ về máy chủ (ví dụ `truyxuat.example.vn` cho giao diện, `dangnhap.example.vn` cho Keycloak, một tên cho cổng gác API nếu tách riêng).
- Tường lửa: chỉ mở cổng **80** (cấp chứng chỉ) và **443**. Không mở 5432 (PostgreSQL), 9180 (Admin API của cổng gác), 8080 và 9080 ra Internet: để proxy HTTPS đứng trước.
- Không bao giờ chạy `seed-demo.js`, các script `check-*` và `demo-*` ở môi trường thật: chúng tạo dữ liệu thử và đăng nhập bằng tài khoản thử.

## 2. Bí mật

1. Tạo `.env` mới trên máy chủ từ `.env.example`, **đặt tay các mật khẩu quản trị TRƯỚC lần khởi động đầu tiên**: `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD`, `FLOWABLE_ADMIN_PASSWORD`. Sinh chuỗi ngẫu nhiên: `openssl rand -hex 24`.
2. Các khóa còn lại bắt đầu bằng `change_me_` sẽ được `bash scripts/upgrade.sh` tự thay bằng chuỗi ngẫu nhiên 48 ký tự ở lần chạy đầu.
3. Đổi tên đăng nhập quản trị Keycloak khác `admin` (`KEYCLOAK_ADMIN`).
4. Đổi mật khẩu **sau khi đã có dữ liệu** (PostgreSQL, MinIO, Keycloak) là thao tác riêng cho từng dịch vụ, không chỉ sửa `.env`; vì vậy nên làm đúng ngay từ đầu.
5. `.env` và thư mục `backups/` chứa bí mật: chỉ chủ máy đọc được (`chmod 600 .env`), không đưa lên git.

## 3. Khóa dữ liệu: bắt buộc COMPLIANCE

Bản MinIO đang dùng cho phép tài khoản chỉ-xem gỡ khóa **Governance** khi đi thẳng vào MinIO. Chế độ **COMPLIANCE** chặn được (đã kiểm chứng bằng `node scripts/check-minio-lock-modes.js --yes`). Trong `.env` của máy chủ thật đặt:

```
IOT_LOCK_MODE=COMPLIANCE
IOT_LOCK_CONFIRM_COMPLIANCE=yes
IOT_RETENTION_DAYS=1825
```

COMPLIANCE **không hoàn tác**: tệp đã ghi không ai xóa được trước khi hết hạn, kể cả quản trị. Đó là mục đích của nó, nhưng nghĩa là không dùng dữ liệu thử ở môi trường này.

## 4. HTTPS và địa chỉ công khai

Hệ thống đã kèm sẵn cấu hình ghi đè [`docker-compose.prod.yml`](../docker-compose.prod.yml) và proxy HTTPS **Caddy** (tự cấp chứng chỉ Let's Encrypt) tại [`caddy/Caddyfile`](../caddy/Caddyfile) (bật qua `--profile prod` hoặc `--profile full`, đặt `CADDY_DOMAIN` trong `.env`). Caddy chuyển thẳng `/realms/<realm>/*` và `/resources/*` sang `keycloak:8080`, còn lại trỏ tới `frontend:3000`, đồng thời khóa cổng nội bộ `3000`, `8080`, `9080`, `9180` về `127.0.0.1`. Nếu cần tách tên miền riêng cho giao diện, Keycloak và APISIX, có thể cấu hình thêm Caddy theo mẫu:

```
truyxuat.example.vn { reverse_proxy frontend:3000 }
dangnhap.example.vn { reverse_proxy keycloak:8080 }
api.example.vn      { reverse_proxy apisix:9080 }
```

Những thay đổi cấu hình phải làm cùng lúc:

| Việc | Cách làm |
|---|---|
| Địa chỉ công khai của Keycloak | đặt `KC_HOSTNAME_URL=https://<tên-miền>` trong `.env` (đã tham số hóa trong `docker-compose.yml` và kèm `KC_PROXY_HEADERS=xforwarded`, `KC_HTTP_ENABLED=true` trong `docker-compose.prod.yml`) |
| Client đăng nhập của giao diện | `bash scripts/set-public-urls.sh https://truyxuat.example.vn` (cập nhật đường dẫn quay lại, nguồn được phép gọi, đường dẫn sau đăng xuất; đã kiểm chứng chạy đúng và đảo ngược được) |
| CORS của cổng gác | đặt `FRONTEND_ORIGIN=https://truyxuat.example.vn` trong `.env`, rồi `bash scripts/setup-apisix-routes.sh` |
| Địa chỉ cho giao diện (khi tách tên miền) | đặt các biến `NEXT_PUBLIC_KEYCLOAK_URL`, `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_PUBLIC_BASE_URL` (nội dung mã QR) rồi dựng lại container `dxos-frontend` (`docker compose --profile prod up -d --build`) |
| Chế độ chạy của Keycloak | `docker-compose.prod.yml` đã thay `start-dev` bằng `start --import-realm` kèm proxy HTTPS và tên miền |

### Việc còn cần cấu hình trước khi lên Internet thật

1. **Vận hành thật vs Demo:** dùng `docker-compose.prod.yml` để chạy Keycloak ở chế độ `start` và khóa cổng nội bộ; nếu là **hệ thống thật** cần đặt `IOT_LOCK_MODE=COMPLIANCE` (`IOT_LOCK_CONFIRM_COMPLIANCE=yes`), bật ClamAV (`--profile full`, `CLAMAV_REQUIRED=true`), thay toàn bộ mật khẩu mẫu và xóa tài khoản thử (`node scripts/prod-check.js --env .env` không còn mục KHÔNG ĐẠT). (`scripts/deploy-vps.sh <tên-miền> --mode prod --full` tự làm các bước này.)
2. **Máy chủ thư (SMTP):** nếu cần tính năng quên mật khẩu hoặc gửi cảnh báo qua email cho nghệ nhân/cán bộ.
3. **Quan sát & kiểm thử tải:** chưa gắn giám sát bên ngoài (metrics/alerting tập trung) và chưa chạy kiểm thử tải thực tế theo quy mô địa phương.
4. Trong realm Keycloak, địa chỉ `localhost` còn lại chỉ dùng cho cài đặt phát triển hoặc console MinIO vốn mặc định đã tắt (`docker-compose.console.yml`).

## 5. Tài khoản

- Xóa các tài khoản thử (`admin`, `gom`, `lua`, `htxgom`, `htxlua`, `ocop`, `viewer`) hoặc đặt mật khẩu mạnh riêng; tạo tài khoản thật và gán vai trò + thuộc tính hợp tác xã (`coop`).
- Vai trò `coop-officer` bắt buộc OTP khi đăng nhập trình duyệt. Muốn bật cho vai trò khác: `"mfa": true` trong `config/access.json` (hiện hỗ trợ một vai trò).
- Tài khoản quản trị Keycloak và quản trị MinIO chỉ dùng khi cần; không dùng hằng ngày.
- Chức năng "Quên mật khẩu" chưa bật (cần máy chủ SMTP); quy trình đặt lại hiện do quản trị làm.

## 6. Vận hành

- **Sao lưu định kỳ (cron hàng ngày lúc 02:30):** `30 2 * * * cd /root/langnghe-dx-os && bash scripts/backup.sh --keep 7 >> /var/log/dxos-backup.log 2>&1` (đưa bản sao lưu ra khỏi máy chủ vì có chứa `.env`, thử khôi phục định kỳ trên máy khác).
- **Tự phục hồi (cron mỗi 5 phút):** `*/5 * * * * cd /root/langnghe-dx-os && bash scripts/heal.sh >> /var/log/dxos-heal.log 2>&1` (xem [`docs/HUONG-DAN-CHAY.md`](HUONG-DAN-CHAY.md), mục 13).
- **Nhật ký kiểm toán:** đã chống sửa lén và được neo định kỳ vào bucket có khóa; kiểm tra toàn vẹn ở trang Data.
- **Nâng cấp:** `git pull`, rồi `bash scripts/upgrade.sh` (an toàn chạy lại; tự restart cổng gác để nhận cấu hình mới).

## 7. Kiểm tra cuối

```bash
node scripts/prod-check.js --env .env       # không còn mục KHÔNG ĐẠT
docker compose ps                           # mọi dịch vụ running/healthy
```

Sau khi lên mạng: thử đăng nhập từ bên ngoài, tải một tệp đính kèm (bị quét mã độc), mở trang công khai `/verify/<mã>` bằng điện thoại 4G (kiểm tra chứng chỉ HTTPS và mã QR).
