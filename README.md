# Làng Nghề Số (`langnghe-dx-os`)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/dochicongg-lang/langnghe-dx-os?color=orange)](https://github.com/dochicongg-lang/langnghe-dx-os/releases)
[![CI](https://github.com/dochicongg-lang/langnghe-dx-os/actions/workflows/ci.yml/badge.svg)](https://github.com/dochicongg-lang/langnghe-dx-os/actions/workflows/ci.yml)
[![OpenAPI 3.1](https://img.shields.io/badge/OpenAPI-3.1.0-6BA539.svg)](openapi.yaml)
[![Standards: GS1 Digital Link · EPCIS 2.0](https://img.shields.io/badge/Standards-GS1%20Digital%20Link%20%C2%B7%20EPCIS%202.0-0055A4.svg)](services/trace-api/gs1.js)
[![PoF: SPDX Verified](https://img.shields.io/badge/Proof%20of%20Freedom-SPDX%20Verified-brightgreen.svg)](THIRD-PARTY-NOTICES.md)

Nền tảng chuyển đổi số **mã nguồn mở thuần túy (100% Open-Core / Proof of Freedom)** cho hệ sinh thái **làng nghề và hồ sơ OCOP**, giải quyết trực tiếp **3 nút thắt thực tế**: (1) **người mua** khó kiểm chứng nguồn gốc chống giả khi quét QR, (2) **hợp tác xã và Hội đồng OCOP** thiếu công cụ số hóa quy trình lập–duyệt–lưu vết hồ sơ theo chuẩn **BPMN 2.0**, và (3) **nghệ nhân** cần sổ thu chi riêng tư kèm xu hướng thị trường ẩn danh. Hệ thống xây dựng theo kiến trúc **DX-OS 3 tầng** kết hợp **Zero-Trust API Gateway**, **chuẩn truy xuất TCVN 13274 / GS1 Digital Link & EPCIS 2.0**, và **chống gian lận dữ liệu IoT bằng chữ ký số Ed25519 + phân tích đường cong nhiệt (Heat Work / DTW)**.

> **Live Demo trên Internet (Tailscale Funnel — mở 100% qua HTTPS):**
> - **Địa chỉ trực tiếp:** `https://langngheso.taila6a8ac.ts.net` *(hỗ trợ quét QR trực tiếp bằng điện thoại 4G)*
> - **Trang công khai:** [`/gioi-thieu`](https://langngheso.taila6a8ac.ts.net/gioi-thieu) · [`/san-pham`](https://langngheso.taila6a8ac.ts.net/san-pham) · [`/ho-so`](https://langngheso.taila6a8ac.ts.net/ho-so) · [`/verify/GOM-BT-0001`](https://langngheso.taila6a8ac.ts.net/verify/GOM-BT-0001) · [GS1 Digital Link](https://langngheso.taila6a8ac.ts.net/01/08936756350132/10/GOM-BT-0001) · [OpenAPI Scalar Docs](https://langngheso.taila6a8ac.ts.net/api/public/trace/docs)
> - **Tài khoản thử nhanh:** `gom` / `gom` *(Nghệ nhân Gốm Bát Tràng — đầy đủ Sổ thu chi, VietQR, hồ sơ OCOP & Trợ lý AI)* · `lua` / `lua` *(Nghệ nhân Lụa Vạn Phúc — dùng đối chứng cách ly dữ liệu HTX; các tài khoản cán bộ/quản trị `admin`, `htxgom`, `htxlua`, `ocop` dùng mật khẩu ngẫu nhiên trong `.env` và OTP)*

**Mục lục:** [1. Multi-tenant](#1-mô-hình-triển-khai-multi-tenant-cấp-tỉnh--liên-minh-htx) · [2. Khởi chạy Lite/Full](#2-khởi-chạy-nhanh-2-chế-độ-lite-vs-full) · [3. Kiến trúc Zero-Trust](#3-kiến-trúc-zero-trust--dòng-dữ-liệu) · [4. Điểm khác biệt kỹ thuật](#4-điểm-khác-biệt-kỹ-thuật) · [5. Giao diện](#5-giao-diện-hệ-thống-docsscreenshots) · [6. Kiểm thử & Triển khai](#6-kiểm-thử--lưu-ý-triển-khai) · [7. Lộ trình cộng đồng](#7-lộ-trình-phát-triển-cộng-đồng-roadmap) · [Quản trị & Giấy phép](#kiến-trúc-quản-trị--giấy-phép)

---

## 1. Mô hình triển khai Multi-tenant (Cấp Tỉnh / Liên minh HTX)

Hệ thống được thiết kế để triển khai **một cụm hạ tầng dùng chung ở cấp Tỉnh hoặc Liên minh Hợp tác xã (HTX)**, phục vụ đồng thời nhiều HTX và nhiều ngành nghề khác nhau mà vẫn cách ly nghiêm ngặt dữ liệu:

- **Cách ly theo Hợp tác xã (`coop` claim trong JWT Keycloak):** Mọi truy vấn sản phẩm, hồ sơ OCOP, tài liệu đính kèm và dữ liệu cảm biến IoT (`/api/trace/v1/iot/readings`) đều bắt buộc đi qua **Apache APISIX + Keycloak JWT**, đối chiếu vai trò từ [`config/access.json`](config/access.json) và lọc theo đúng `coop` của người dùng (`htx-demo`, `htx-lua`, ...).
- **Mở rộng ngành nghề bằng cấu hình động (Zero-FE-Code-Change):** Danh mục ngành nghề, công đoạn sản xuất và ngưỡng giám sát lò/bể nằm hoàn toàn trong [`config/sectors.json`](config/sectors.json) và [`config/kiln-profiles.json`](config/kiln-profiles.json) (được kiểm tra bởi [`schemas/`](schemas/)). Thêm ngành nghề thứ 3 vào JSON là giao diện giám sát, đường cong chuẩn và quy trình OCOP tự động hiển thị mà **không cần sửa mã Frontend**.

---

## 2. Khởi chạy nhanh 2 chế độ (Lite vs Full)

Cần: **Docker Engine / Docker Compose v2**, **Node.js 20+** (khuyến nghị 22), **Git Bash** (trên Windows).

### So sánh 2 chế độ triển khai

| Chế độ | Lệnh khởi chạy | Dịch vụ chạy | RAM cấu hình / mục tiêu | Mục đích sử dụng |
|---|---|---|---|---|
| **Mặc định (Lite)** | `bash scripts/upgrade.sh` *(hoặc `docker compose up -d`)* | **8 dịch vụ chạy nền** (`postgres`, `minio`, `keycloak`, `flowable`, `etcd`, `apisix`, `trace-api`, `frontend`) + `minio-init` | **~1,03 GiB RAM** đo thực tế (~43s healthy; xem [Báo cáo đo đạc](docs/BENCHMARK-VA-KIEM-CHUNG.md)) | Demo trên laptop 8–16 GB RAM, phát triển & chấm thi nhanh. `CLAMAV_REQUIRED=false` ghi nhận `avStatus: "skipped-lite-profile"`. |
| **Đầy đủ (Full)** | `CLAMAV_REQUIRED=true docker compose --profile full up -d --build` | **Tất cả 12 dịch vụ** (thêm `clamav`, `mosquitto`, `iot-mqtt-bridge`, `caddy`) | ~3,2–3,8 GB RAM *(ClamAV 1.4 nạp CSDL mẫu virus)* | Triển khai đầy đủ: quét mã độc bắt buộc, thu nhận IoT MQTT + Ed25519 và Caddy HTTPS reverse proxy. |

> Có thể bật lẻ từng nhóm dịch vụ bằng `--profile iot` (chỉ thêm `mosquitto` + `iot-mqtt-bridge`) hoặc `--profile prod` (thêm `caddy`). Trước khi đưa ra Internet thật, đặt `CLAMAV_REQUIRED=true`, dùng MinIO Object Lock `COMPLIANCE` và kiểm tra bằng `node scripts/prod-check.js`.

### Nạp dữ liệu mẫu & Tài khoản trình diễn

```bash
bash scripts/upgrade.sh       # Dựng hạ tầng Lite mặc định, cấu hình Keycloak/APISIX/MinIO/Flowable
node scripts/seed-demo.js     # Nạp dữ liệu mẫu gốm & lụa (an toàn khi chạy lặp lại)
```

- **Tài khoản thử** *(chỉ dùng cho môi trường dev/demo; `gom` và `lua` dùng mật khẩu đơn giản trùng tên đăng nhập để thử nhanh sổ thu chi, các tài khoản quản trị/cán bộ khác sinh ngẫu nhiên trong `.env` qua `bash scripts/setup-demo-users.sh`; đổi hoặc xóa trước khi vận hành thật)*:

| Tài khoản | Vai trò | HTX (`coop`) | Ghi chú |
|---|---|---|---|
| `admin` | Quản trị (`admin`) | Toàn hệ thống | Quản trị, cấu hình & duyệt cảnh báo |
| `gom` | Nghệ nhân (`producer`) | `htx-demo` (Gốm) | Lập sản phẩm, sổ thu chi xưởng & hồ sơ OCOP *(mật khẩu mặc định `gom`)* |
| `lua` | Nghệ nhân (`producer`) | `htx-lua` (Lụa) | Cách ly hoàn toàn khỏi `htx-demo` *(mật khẩu mặc định `lua`)* |
| `htxgom` | Cán bộ HTX (`coop-officer`) | `htx-demo` (Gốm) | Sơ duyệt hồ sơ HTX Gốm *(bắt buộc OTP khi đăng nhập trình duyệt; chạy `bash scripts/reset-otp.sh htxgom` khi cần test CLI)* |
| `htxlua` | Cán bộ HTX (`coop-officer`) | `htx-lua` (Lụa) | Sơ duyệt hồ sơ HTX Lụa *(bắt buộc OTP trên trình duyệt; chạy `bash scripts/reset-otp.sh htxlua` khi cần test CLI)* |
| `ocop` | Cán bộ đầu mối OCOP (`ocop-officer`) | Toàn tỉnh (`all`) | Theo dõi liên HTX, ghi kết quả Hội đồng OCOP |

> Tài khoản `viewer` (vai trò `readonly`) chỉ được tạo khi chạy `bash scripts/setup-demo-users.sh --full` (dành riêng cho bộ kiểm thử tích hợp CI).

- **Các địa chỉ chính**:
  - Giao diện quản trị & vận hành: `http://localhost:3000`
  - Sổ thu chi xưởng (nghệ nhân/quản trị): `http://localhost:3000/thu-nhap`
  - Xu hướng thị trường & giám sát cảm biến: `http://localhost:3000/intelligence`
  - Giới thiệu công khai: `http://localhost:3000/gioi-thieu`
  - Tra cứu sản phẩm công khai: `http://localhost:3000/san-pham`
  - Tra cứu trạng thái hồ sơ OCOP công khai: `http://localhost:3000/ho-so`
  - Truy xuất nguồn gốc sản phẩm mẫu: `http://localhost:3000/verify/GOM-BT-0001`
  - Chuẩn GS1 Digital Link: `http://localhost:3000/01/08936756350132/10/GOM-BT-0001`
  - Tài liệu API tương tác công khai (Scalar OpenAPI 3.1): `http://localhost:3000/api/public/trace/docs` (hoặc `/api/trace/v1/docs` qua APISIX JWT)

---

## 3. Kiến trúc Zero-Trust & Dòng dữ liệu

```mermaid
flowchart LR
  subgraph Edge["Biên IoT & Người dùng"]
    ESP["ESP32 / Cảm biến lò (MQTT + Ed25519)"]
    USR["Nghệ nhân / Cán bộ / Quét QR"]
  end

  subgraph IoT["Tầng thu nhận IoT (profile: iot / full)"]
    MOS["Eclipse Mosquitto (1883)"]
    BRG["iot-mqtt-bridge (Verify Ed25519)"]
  end

  subgraph Core["Hạ tầng lõi Zero-Trust"]
    KC["Keycloak 26 (OIDC / JWT / MFA / STS)"]
    GW["Apache APISIX 3.9 (JWT + Lua Identity + S3 Lock Guard)"]
    API["trace-api (Node.js Modular REST + OpenAPI 3.1)"]
    FLO["Flowable 7.0.1 (Internal Port 9081)"]
  end

  subgraph Data["Dữ liệu, Chống giả & Phân tích"]
    PG["PostgreSQL 16 (Hot DB + Hash-Chained Audit)"]
    MIN["MinIO WORM Object Lock (IoT / Docs / Lake / Audit Anchor)"]
    DUCK["DuckDB Lakehouse (dxos-lake Hive Parquet)"]
    CLAM["ClamAV 1.4 (profile: full)"]
  end

  ESP -->|"Signed Telemetry"| MOS --> BRG
  BRG -->|"Client Credentials JWT + STS"| KC
  BRG -->|"PutObject WORM"| GW
  USR -->|"HTTPS / Proxy"| GW
  GW <-->|"Verify JWT"| KC
  GW -->|"Verified X-DXOS-* Headers"| API
  API -->|"TRACE_S3_USER (Read-Only)"| MIN
  API -->|"X-Flowable-Internal-Key (3 routes)"| FLO
  API --> PG
  API --> DUCK --> MIN
  API -.->|"INSTREAM (if CLAMAV_REQUIRED=true)"| CLAM
```

**Nguyên tắc bảo mật cốt lõi:**
1. **Không giữ quyền tối cao ở tầng ứng dụng:** `trace-api` đọc bucket IoT bằng tài khoản chỉ-đọc `TRACE_S3_USER` (tuyệt đối không dùng `MINIO_ROOT_USER`).
2. **Bảo vệ Flowable & MinIO đa lớp:** Flowable không mở cổng ra host; `trace-api` chỉ gọi được đúng 3 thao tác quy trình OCOP qua cổng nội bộ APISIX `:9081` ([`apisix/`](apisix/)). Mọi truy cập S3 trực tiếp vào bucket nhạy cảm đều bị IAM policy từ chối, và APISIX chặn header gỡ khóa `Governance`.

### Ánh xạ Khung kiến trúc DX-OS 3 tầng & Không gian H-P-D-I

| Tầng / Không gian | Nguyên tắc DX-OS | Hiện thực chiều sâu trong kho mã |
|---|---|---|
| **Tầng 1 — Headless Core** | 0% giao diện, chỉ cung cấp dịch vụ lõi qua API & giao thức chuẩn | **Identity/SSO & MFA:** Keycloak 26 · **Zero-Trust Gateway:** Apache APISIX 3.9 + etcd + Lua Guard · **Workflow Engine:** Flowable 7.0.1 (khóa cổng host) · **Data & Security:** PostgreSQL 16 + MinIO WORM Object Lock (4 bucket tách quyền) + DuckDB + ClamAV 1.4 + Mosquitto/Ed25519 |
| **Tầng 2 — H (Human)** | Một lần đăng nhập, định danh chuẩn & phân quyền theo vai trò | Đăng nhập OIDC PKCE; phân quyền 1 nguồn từ `config/access.json` + cách ly `coop`; OTP bắt buộc cho cán bộ HTX; tự mời thành viên qua liên kết/QR dùng một lần (`/thanh-vien`, `/moi/[token]`) |
| **Tầng 2 — P (Process)** | Số hóa luồng công việc & kiểm soát lỗi đầu vào (Poka-yoke) | Quy trình OCOP BPMN 2.0 trên Flowable (Timer `P12D`/`P15D`, Hội đồng song song); chặn sai định dạng/mã độc (`magic bytes` + ClamAV + khóa dòng DB + máy trạng thái); nhắc hạn & xuất biên bản PDF có SHA-256 (`/process`, `/ocop`) |
| **Tầng 2 — D (Data)** | Dữ liệu đồng bộ, bất biến & mở theo chuẩn liên thông | Vòng đời nóng (`PostgreSQL`) → lạnh (`NDJSON.gz` SHA-256) → **Kho dữ liệu phân tích** Parquet Hive (DuckDB + truy vết lineage); `audit_log` nối chuỗi băm + neo WORM; chuẩn OpenAPI 3.1, GS1 Digital Link, EPCIS 2.0, XML QĐ 1450, VietQR (`/data`) |
| **Tầng 2 — I (Intelligence)** | Phân tích giải thích được & Tác tử có người duyệt (HITL) | Phân tích lò nung/bể nhuộm (**Heat Work**, **Sakoe-Chiba DTW**, chống `curve-replay`/`synthetic-smooth`); xu hướng thị trường ẩn danh (`k ≥ 3`, MAD, khử mùa vụ); **Tác tử HITL** (`agent_proposals`) & **Trợ lý AI 3 nhân vật Zero-Leakage** (BM25 + How-To Router + Ollama `qwen2.5:0.5b` tùy chọn) (`/intelligence`, `/tro-ly`) |
| **Tầng 3 — Nghiệp vụ** | Ứng dụng chuyên ngành tách rời lõi, mở rộng không sửa FE | `services/trace-api/` (8 router độc lập): **(1)** Truy xuất nguồn gốc đa ngành (Gốm + Lụa, thêm ngành từ JSON), **(2)** Hỗ trợ hồ sơ OCOP, **(3)** Sổ thu chi xưởng không nhập tay S1a/S3-HKD (`/thu-nhap`) |

### Bảng công nghệ & chuẩn mở cốt lõi

| Tầng | Thành phần mã nguồn mở | Giấy phép OSI | Vai trò |
|---|---|---|---|
| **Giao diện** | Next.js 16 + React 19 + Tailwind CSS | MIT | Ứng dụng web đa vai trò, PWA quét QR & đồ thị |
| **API Gateway & Định danh** | Apache APISIX 3.9 + Lua · Keycloak 26 | Apache-2.0 | Xác thực OIDC/MFA/STS, phân quyền & bảo vệ WORM |
| **Quy trình nghiệp vụ** | Flowable BPMN 2.0 | Apache-2.0 | Luồng sơ duyệt, timer nhắc hạn P12D/P15D & Hội đồng |
| **Dịch vụ lõi & Phân tích** | Node.js 22 (`trace-api`) · DuckDB · PostgreSQL 16 · MinIO | Apache-2.0 / MIT / PostgreSQL / AGPL-3.0 | REST API, truy xuất nguồn gốc, Lakehouse k-anonymity & WORM |
| **Biên IoT & An toàn tệp** | Eclipse Mosquitto · Ed25519 · ClamAV 1.4 | EPL-2.0 / GPL-2.0 | Thu nhận telemetry có chữ ký số & quét mã độc tệp đính kèm |
| **Chuẩn liên thông** | OpenAPI 3.1 · JSON Schema · TCVN 13274 / GS1 Digital Link · EPCIS 2.0 · VietQR NAPAS EMVCo · XML QĐ 1450 | Chuẩn mở | Đặc tả API, tem truy xuất quốc gia, đối soát & hóa đơn |

---

## 4. Điểm khác biệt kỹ thuật

| Trụ cột | Cơ chế kỹ thuật | Tệp / Kiểm chứng trong kho mã |
|---|---|---|
| **Adversarial Zero-Trust** | Proxy `/api/trace/v1/iot/readings` xác thực JWT + lọc `coop`; nhật ký kiểm toán nối chuỗi băm + neo định kỳ vào bucket WORM `dxos-audit`; kiểm thử chứng minh chặn đọc chéo HTX, chặn bypass Object Lock, chặn gọi lậu Flowable. | [`services/trace-api/routes/iot.js`](services/trace-api/routes/iot.js), [`services/trace-api/audit.js`](services/trace-api/audit.js), [`scripts/demo-zero-trust.js`](scripts/demo-zero-trust.js), [`scripts/check-audit-anchor.js`](scripts/check-audit-anchor.js), [`scripts/check-flowable-internal.js`](scripts/check-flowable-internal.js), [`scripts/check-minio-lock-modes.js`](scripts/check-minio-lock-modes.js) |
| **Chuẩn mở & Liên thông Quốc gia** | Đặc tả OpenAPI 3.1 (`/v1/` + Scalar UI), JSON Schema cho toàn bộ cấu hình ngành nghề/OCOP; phân giải **TCVN 13274 / GS1 Digital Link** (`/01/{gtin}/10/{lot}`) và xuất sự kiện **EPCIS 2.0 JSON-LD**; danh bạ & tra cứu hồ sơ công khai. | [`openapi.yaml`](openapi.yaml), [`schemas/`](schemas/), [`services/trace-api/gs1.js`](services/trace-api/gs1.js), [`frontend/src/app/(public)/san-pham/page.tsx`](<frontend/src/app/(public)/san-pham/page.tsx>), [`frontend/src/app/(public)/ho-so/page.tsx`](<frontend/src/app/(public)/ho-so/page.tsx>) |
| **Chống gian lận IoT & Quy trình OCOP thật** | Chữ ký số **Ed25519** từ tầng biên MQTT; thuật toán **Heat Work (°C·giờ)**, **Sakoe-Chiba DTW**, phát hiện **`curve-replay`** (tịnh tiến đường cong cũ) & **`synthetic-smooth`** (dữ liệu tổng hợp bất thường). Quy trình Flowable BPMN 2.0 có **Timer Boundary Events (P12D/P15D)**, **Parallel Multi-Instance Hội đồng OCOP**, xuất **biên bản PDF có băm SHA-256**, và **DuckDB Lakehouse** Hive Parquet trên `dxos-lake`. | [`services/trace-api/kiln.js`](services/trace-api/kiln.js), [`services/trace-api/iot-signing.js`](services/trace-api/iot-signing.js), [`services/iot-mqtt-bridge/bridge.js`](services/iot-mqtt-bridge/bridge.js), [`workflows/dxos-ocop-support.bpmn20.xml`](workflows/dxos-ocop-support.bpmn20.xml), [`services/trace-api/pdf.js`](services/trace-api/pdf.js), [`services/trace-api/lake.js`](services/trace-api/lake.js) |
| **Sổ thu chi xưởng & Xu hướng thị trường** | Ghi sổ không nhập tay (XML hóa đơn QĐ 1450, QR hóa đơn, sao kê ngân hàng/sàn, VietQR NAPAS, QR xuất hàng), công nợ, xuất sổ S1a/S3 kèm SHA-256 và đính kèm vào hồ sơ OCOP; phân quyền `ledger.*` chỉ chủ xưởng và quản trị. Xu hướng thị trường ẩn danh (k ≥ 3) qua Lakehouse. Hệ thống chỉ ghi dòng tiền thực, không định giá tác phẩm. | [`services/trace-api/routes/ledger.js`](services/trace-api/routes/ledger.js), [`services/trace-api/ledger-import.js`](services/trace-api/ledger-import.js), [`services/trace-api/vietqr.js`](services/trace-api/vietqr.js), [`services/trace-api/trends.js`](services/trace-api/trends.js), [`config/ledger-profiles.json`](config/ledger-profiles.json), [`scripts/check-ledger-trends.js`](scripts/check-ledger-trends.js) |
| **Proof of Freedom (PoF)** | Toàn bộ mã nguồn gắn `SPDX-License-Identifier: Apache-2.0`; tự động kiểm tra tương thích giấy phép mọi phụ thuộc Node.js (`services/trace-api` + `frontend`) và mọi Docker image / phông chữ ngay trong GitHub Actions CI. | [`LICENSE`](LICENSE), [`NOTICE`](NOTICE), [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md), [`scripts/check-licenses.js`](scripts/check-licenses.js), [`scripts/add-license-headers.js`](scripts/add-license-headers.js), [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |

---

## 5. Giao diện hệ thống (`docs/screenshots/`)

| 1. Truy xuất QR công khai (Mobile) | 2. Danh bạ sản phẩm OCOP công khai |
|---|---|
| ![Truy xuất QR công khai trên mobile](docs/screenshots/01-public-trace-mobile.png) | ![Danh bạ sản phẩm làng nghề công khai](docs/screenshots/02-public-directory-desktop.png) |

| 3. Giám sát đa ngành & Phân tích lò nung | 4. Quy trình hồ sơ OCOP & kết quả Hội đồng |
|---|---|
| ![Phân tích đường cong nhiệt độ lò nung](docs/screenshots/03-intelligence-kiln-dtw.png) | ![Chi tiết hồ sơ OCOP trên Flowable](docs/screenshots/04-ocop-council-bpmn.png) |

| 5. Tài liệu API tương tác OpenAPI 3.1 (Scalar UI) |
|---|
| ![Tài liệu OpenAPI 3.1 Scalar UI](docs/screenshots/05-openapi-scalar-docs.png) |

---

## 6. Kiểm thử & Lưu ý triển khai

### Bộ kiểm thử tự động & Kiểm chứng thực tế

```bash
# Kiểm tra tĩnh, chuẩn mở & Proof of Freedom (không cần Docker)
cd services/trace-api && npm test                 # 264 unit test
cd frontend && npx tsc --noEmit && npx eslint src # Kiểu TypeScript & ESLint
node scripts/add-license-headers.js --check       # 100% tệp mã có SPDX Apache-2.0
node scripts/check-licenses.js                    # Kiểm tra giấy phép Docker, font & NPM
node scripts/validate-schemas.js                  # Kiểm tra JSON Schema & OpenAPI 3.1
bash scripts/tests/test-env-sync.sh               # Đồng bộ .env & .env.example

# Kiểm chứng chạy thật qua APISIX + Keycloak + MinIO + Flowable (cần Docker đang chạy)
node scripts/demo-zero-trust.js                   # Đối chứng Zero-Trust & cách ly HTX
node scripts/check-ocop-flow.js                   # Quy trình OCOP, đính kèm, lưu trữ, trang công khai
node scripts/check-audit-log.js                   # Chuỗi băm nhật ký kiểm toán
node scripts/check-kiln-insight.js                # Phân tích mẻ nung & đường cong chuẩn
node scripts/check-lakehouse.js                   # DuckDB Lakehouse Hive Parquet trên dxos-lake
node scripts/check-ledger-trends.js               # Sổ thu chi xưởng, Zero-Trust & Xu hướng thị trường
```

### Lưu ý quan trọng cho đơn vị triển khai & ban giám khảo

- **Trạng thái đối chiếu cấu hình (`verified`):** Bộ khung OCOP trong [`config/ocop-profiles.json`](config/ocop-profiles.json) (`hanoi-2026`) đã đối chiếu khung Quyết định 26/2026/QĐ-TTg & Quyết định 3488/QĐ-UBND (`"verified": true`; trừ `reminders` và `attachments` là tham số vận hành của nền tảng). Các ngưỡng kỹ thuật trong [`config/kiln-profiles.json`](config/kiln-profiles.json) và mẫu sổ/kênh bán trong [`config/ledger-profiles.json`](config/ledger-profiles.json) vẫn giữ trạng thái `"verified": false` để đơn vị vận hành tự đối chiếu với nghệ nhân và cơ quan thuế địa phương trước khi áp dụng chính thức.
- **Ranh giới pháp lý:** Hệ thống **hỗ trợ lập, sơ duyệt, chấm điểm Hội đồng và theo dõi hồ sơ OCOP**, không thay thế giấy chứng nhận OCOP của cơ quan nhà nước có thẩm quyền. Trang công khai luôn tách bạch rõ kết quả OCOP chính thức và xác nhận dữ liệu của nền tảng.
- **Triển khai Internet thật:** Đổi toàn bộ mật khẩu mặc định, tắt/xóa tài khoản thử, bật MinIO Object Lock chế độ `COMPLIANCE`, bật `CLAMAV_REQUIRED=true` (`--profile full`), chạy HTTPS qua Caddy (`--profile prod` hoặc `--profile full`) và vượt qua kiểm tra `node scripts/prod-check.js`. Xem thêm [`docs/TRIEN-KHAI-INTERNET.md`](docs/TRIEN-KHAI-INTERNET.md) và [`docs/HUONG-DAN-CHAY.md`](docs/HUONG-DAN-CHAY.md).

## 7. Lộ trình phát triển cộng đồng (Roadmap)

- **Ngắn hạn (`v1.1`):** Bổ sung kênh gửi liên kết mời qua Email/Zalo OA, bổ sung bước cán bộ HTX xác thực từng công đoạn sản xuất, và mở rộng thư viện mẫu ngành nghề cộng đồng (mây tre đan, sơn mài, chè đặc sản qua `config/sectors.json`).
- **Trung hạn (`v1.2`):** Triển khai bộ cảm biến nhiệt độ thực tế (ESP32 + cặp nhiệt điện + chữ ký số Ed25519) tại xưởng mẫu để hiệu chuẩn `kiln-profiles.json` (`verified: true`), bổ sung tầng **quan sát tập trung (Observability: Prometheus + Grafana + Loki)** cho APISIX/PostgreSQL/MinIO/Flowable/`trace-api`, và chuẩn hóa kết nối cổng truy xuất quốc gia.
- **Dài hạn (`v2.0`):** Đóng gói **Helm Chart / Kubernetes** kết hợp quy trình **GitOps (Argo CD / Flux CD)** cho triển khai đa cụm liên tỉnh, mở cơ chế đóng góp hồ sơ địa phương mới qua hệ thống plugin JSON Schema theo quy trình [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## Kiến trúc, Quản trị & Giấy phép

- **Quyết định kiến trúc (ADR) & Đo đạc:** [`docs/adr/`](docs/adr/README.md) · [`docs/BENCHMARK-VA-KIEM-CHUNG.md`](docs/BENCHMARK-VA-KIEM-CHUNG.md) · Ví dụ mở rộng ngành thứ 3: [`docs/examples/sector-che-thai-nguyen/`](docs/examples/sector-che-thai-nguyen/README.md)
- **Bảo mật & Cộng đồng:** [`SECURITY.md`](SECURITY.md) · [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md)
- **Phát hành & Chuỗi cung ứng (SBOM):** [GitHub Releases](https://github.com/dochicongg-lang/langnghe-dx-os/releases) *(gói `.tar.gz` chuẩn LF, CycloneDX SBOM & `SHA256SUMS.txt`)* · [`CITATION.cff`](CITATION.cff)
- **Giấy phép Apache 2.0:** [`LICENSE`](LICENSE) · [`NOTICE`](NOTICE) · [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) · [`CHANGELOG.md`](CHANGELOG.md)
