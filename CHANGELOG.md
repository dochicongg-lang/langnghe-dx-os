# Lịch sử thay đổi

Theo khuôn dạng [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/) và [Semantic Versioning](https://semver.org/lang/vi/).
Số `#n` là pull request trên GitHub.

## [1.0.2] - 2026-12-06

### Sửa
- **Tinh chỉnh giao diện & câu chữ tiếng Việt (`1c530a3`):** Căn chỉnh đồng đều bố cục nút/trường nhập ở trang OCOP, Sổ thu chi (`/thu-nhap` chống xuống dòng cột số tiền/trạng thái), `DatePartInput`, `QrScannerButton`, `AssistantPanel`, `AutoLedgerTools` và khoảng đệm chân trang `ShellFrame`; bổ sung nhãn tiếng Việt dự phòng cho kênh bán (`frontend/src/lib/ledger.ts`) và đổi thuật ngữ hiển thị `"sai lệch DTW"` → `"sai lệch đường cong nhiệt"` trong `services/trace-api/kiln.js`.

## [1.0.1] - 2026-12-06

### Sửa
- **Chuẩn hóa tác giả & đồng bộ tài liệu lịch sử:** Thêm `.mailmap` ánh xạ đúng tên tác giả `Nguyễn Hoàng` và gộp email `phantuan112`; đánh dấu rõ phần lưu trữ lịch sử trong `docs/KIEN-TRUC-VA-QUY-UOC.md` (gỡ nhắc TailAdmin); bổ sung lộ trình **Observability (Prometheus/Grafana)** và **GitOps (Argo CD/Flux CD)** vào `README.md`.
- **Khôi phục màn hình chờ đĩa gốm (`LoadingPlate`):** Khôi phục `LoadingPlate` (đĩa gốm xoay + 4 ảnh nền làng nghề quét chéo, tự lùi về nền gradient nếu thiếu ảnh cục bộ) tại `AuthProvider.tsx` và trang chuyển hướng đăng nhập `/vao`.
- **Khôi phục ảnh nền trang công khai kèm dự phòng SVG:** Bổ sung `fallbackSrc` và `eager` cho `frontend/src/components/Photo.tsx`; trang `/gioi-thieu` và `/verify/[code]` ưu tiên hiển thị ảnh chụp làng nghề (`/photos/hero-painter.jpg`, `/photos/craft-1.jpg`) khi có sẵn cục bộ và tự chuyển mượt sang hình vẽ SVG nguồn mở (`/illustrations/hero-workshop.svg`, `/illustrations/craft-generic.svg`) trên bản clone sạch không kèm thư mục ảnh.
- **Hoàn thiện tài liệu & Proof of Freedom (`#105`):** Bổ sung bảng ánh xạ DX-OS 3 tầng & H-P-D-I, mục lục và badge Release trong `README.md`; thay `frontend/README.md` mặc định; cập nhật `THIRD-PARTY-NOTICES.md` (`pdfkit`), `NOTICE`, `SECURITY.md`, `CONTRIBUTING.md`, `docs/adr/0002`, `docs/TRIEN-KHAI-INTERNET.md`, `openapi.yaml` và mẫu issue/PR; xóa `import` thừa ở `ho-so/page.tsx`.

## [1.0.0] - 2026-12-06

### Thêm
- **Triển khai Internet nguồn mở (`#101`):** Bổ sung `docker-compose.prod.yml` (Keycloak `start --import-realm`, `KC_PROXY_HEADERS=xforwarded`, ràng buộc cổng host về `127.0.0.1`), nâng cấp `caddy/Caddyfile` (HSTS + chuyển tiếp `/realms/*` & `/resources/*`), cập nhật `scripts/prod-check.js` và tài liệu tự vận hành qua Tailscale/Caddy không tốn phí (`docs/TRIEN-KHAI-INTERNET.md`).
- **Sổ thu chi xưởng (`/thu-nhap`):** Ghi sổ riêng tư cho nghệ nhân (`ledger.*` chỉ `producer` xem/sửa dữ liệu của chính mình và `admin`; cán bộ HTX/OCOP và người chỉ đọc bị chặn). Ghi sổ không cần gõ tay: nạp **hóa đơn XML QĐ 1450** (chống XXE, chống trùng), **QR hóa đơn** (quét bằng camera), **sao kê CSV ngân hàng/sàn TMĐT** (tự gạch công nợ, tách phí sàn), **VietQR NAPAS EMVCo** kèm mã đối soát, và **QR xuất hàng** (một chạm vừa ghi công đoạn phân phối vừa tạo khoản thu/công nợ). Xuất sổ **S1a/S3-HKD** dạng CSV/PDF kèm SHA-256 và đính kèm bản tổng hợp doanh thu vào hồ sơ OCOP nháp. Hệ thống chỉ ghi dòng tiền thực, không tự định giá hay chia giá vốn tác phẩm. Cấu hình theo hồ sơ (`config/ledger-profiles.json`, `vn-hkd-2026` và `hanoi-langnghe-2026`), migration `0014`–`0015`.
- **Xu hướng thị trường ẩn danh (`/intelligence`):** Điểm xu hướng suy giảm theo thời gian, phát hiện đột biến (Modified Z-Score MAD), khử tính mùa vụ theo ngành (`seasonality` trong `config/sectors.json`), khoảng trống chuyển đổi quét QR → đơn bán; chỉ hiển thị nhóm có tối thiểu 3 xưởng (k-anonymity), dữ liệu qua Lakehouse (`market_sales_weekly`, `qr_engagement_weekly`).
- **Trợ lý AI cho chủ thể (`#99`):** Tóm tắt sổ thu chi và công nợ riêng tư kèm liên kết `/thu-nhap` (người mua không hỏi được số liệu này); tinh chỉnh phản hồi tự nhiên hơn, bổ sung bộ định tuyến hướng dẫn thao tác (How-To Action Router) và FAQ ngắn gọn (`config/assistant-faq.json`).
- **Dữ liệu mẫu & Tài khoản trình diễn (`#102`):** Sản phẩm `GOM-BT-2026` cùng 4 nguồn sổ tự động và hồ sơ OCOP nháp đã đính kèm PDF doanh thu (`scripts/seed-demo.js`); tinh gọn mặc định còn 6 tài khoản (`admin`, `gom`, `lua`, `htxgom`, `htxlua`, `ocop`; `viewer` chuyển sang `--full` cho CI), đặt mật khẩu thử nhanh `gom`/`lua` trong `.env.example`; kiểm chứng thật bằng `scripts/check-ledger-trends.js`.
- **Chuẩn mở & Tương thích quốc gia:** Bổ sung đặc tả **OpenAPI 3.1.0** ([`openapi.yaml`](openapi.yaml)) kèm giao diện Scalar UI (`/api/trace/v1/docs`), bộ **JSON Schema** kiểm chuẩn cấu hình (`schemas/*.schema.json`) + `scripts/validate-schemas.js`; hỗ trợ phân giải **TCVN 13274 / GS1 Digital Link** (`/01/{gtin}/10/{lot}`) và xuất sự kiện **EPCIS 2.0 JSON-LD**; mở thêm trang công khai danh bạ sản phẩm (`/san-pham`), tra cứu tiến độ hồ sơ (`/ho-so`), trang đối tác TMĐT (`/doi-tac-tmdt`) và sandbox thử nghiệm (`/sandbox`).
- **Quy trình OCOP & Lakehouse nâng cao:** Nâng cấp BPMN `workflows/dxos-ocop-support.bpmn20.xml` với Timer Boundary Events (`P12D`/`P15D`) và **Parallel Multi-Instance Hội đồng OCOP** (`councilScoring`), migration `0012_council_scores.sql`, xuất biên bản **PDF kèm mã băm SHA-256** (`services/trace-api/pdf.js`); tách riêng bucket `dxos-lake` cho DuckDB Lakehouse với phân vùng Hive và partition pruning.
- **Chống gian lận IoT & Thu nhận biên MQTT:** Bổ sung thuật toán **Heat Work (°C·giờ)**, **Sakoe-Chiba DTW**, phát hiện **`curve-replay`** & **`synthetic-smooth`** trong `kiln.js`; bổ sung broker **Eclipse Mosquitto** và `services/iot-mqtt-bridge` xác thực chữ ký **Ed25519** từ thiết bị biên (`iot-signing.js`, `iot-edge-keygen.js`, `simulate-esp32-mqtt.js`).
- **Quản trị Nguồn mở, Bảo mật & Tài liệu kiến trúc:** Thêm `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CITATION.cff`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/sector_proposal.md` + `config.yml`, bộ 5 bản ghi quyết định kiến trúc (`docs/adr/`), báo cáo đo đạc & kiểm chứng đối kháng (`docs/BENCHMARK-VA-KIEM-CHUNG.md`), và gói ví dụ mở rộng ngành nghề thứ 3 (`docs/examples/sector-che-thai-nguyen/`, được kiểm chuẩn tự động trong `scripts/validate-schemas.js`).
- **Tự động hóa Chuỗi cung ứng & Phát hành:** Bổ sung quét CVE phụ thuộc (`npm audit --omit=dev --audit-level=high`) và kiểm tra liên kết Markdown (`scripts/check-docs-links.js`) trên CI, cấu hình `.github/dependabot.yml`, và workflow `.github/workflows/release.yml` tự kiểm định, đóng gói `.tar.gz` chuẩn LF, xuất CycloneDX SBOM cùng `SHA256SUMS.txt` khi gắn tag phát hành; đồng bộ lại tài liệu triển khai và vận hành (`docs/TRIEN-KHAI-INTERNET.md`, `docs/HUONG-DAN-CHAY.md`).
- **Đóng gói container & Tối ưu 2 chế độ:** Container hóa `frontend` (Next.js standalone) kèm profile `prod` (Caddy HTTPS); phân tách cấu hình Compose **Lite** mặc định (8 dịch vụ nền, tắt 5 engine Flowable không dùng, giới hạn `mem_limit`) và **Full** (`--profile full` gồm ClamAV, Mosquitto, IoT Bridge, Caddy); hỗ trợ `CLAMAV_REQUIRED=false` ở Lite (`avStatus: "skipped-lite-profile"`).

### Sửa
- **Khắc phục lỗ hổng Zero-Trust tại `/api/iot/readings`:** Xóa bỏ route Frontend dùng `MINIO_ROOT_USER` mở công khai; chuyển toàn bộ luồng đọc số liệu cảm biến vào `GET /api/trace/v1/iot/readings` qua APISIX + Keycloak JWT, lọc chặt theo `coop` và đọc MinIO bằng tài khoản chỉ-đọc `TRACE_S3_USER`.
- **Gỡ bỏ hardcode 2 nghề ở Frontend:** Giao diện giám sát và trang `/intelligence`, `/trace/[code]` nhận cấu hình động hoàn toàn từ `config/sectors.json` và `config/kiln-profiles.json`.
- **Đồng bộ Proof of Freedom & Sửa CI:** Cập nhật `THIRD-PARTY-NOTICES.md` (`clamav/clamav:1.4`, 3 phông chữ Next.js), tự động hóa `scripts/check-licenses.js` + xuất **SBOM CycloneDX** trên CI; sửa thứ tự cài đặt `frontend` trước khi chạy unit test `trace-api`, sửa đường dẫn `/flowable-rest/actuator/health` trên CI, sửa lỗi JVM Keycloak `-XX:+UseSerialGC`, Next standalone build proxy targets, và host route `s3-sts` trong `scripts/setup-apisix-routes.sh`.
- **Cải tiến giao diện, Kho dữ liệu phân tích & Dọn kho mã (`#100`, `#103`):** Chuẩn hóa thuật ngữ `"Kho dữ liệu phân tích"` và đơn giản hóa bảng xuất Lakehouse; sửa tài nguyên ảnh trang giới thiệu công khai và liên kết mẫu GS1 Digital Link; tách monolith `services/trace-api/server.js` thành 8 router module trong `routes/`; hoàn thiện shimmer skeleton thống nhất, OCOP wizard và cân bằng dòng chữ UI; gộp `CLAUDE.md` vào `docs/KIEN-TRUC-VA-QUY-UOC.md`.

## [0.3.4] - 2026-11-16

### Thêm
- Menu trang giới thiệu viết hoa bằng Playfair Display, đậm vừa và giãn chữ nhẹ. Trang đăng nhập: ô nhập dạng viên thuốc (cao, bo tròn hết cỡ), nút Đăng nhập chuyển màu đất nung, chữ gợi ý "Nhập tên đăng nhập" và "Nhập mật khẩu" trong ô; sửa lỗi ô mật khẩu bị lệch (khung đen của trình duyệt chồng lên khung ô) bằng một khung duy nhất cho cả nhóm ô và nút mắt, khung đỏ khi đăng nhập sai.
- **Hai phông chữ:** tiêu đề (h1–h3) dùng Playfair Display viết hoa; menu, nội dung, nút, nhãn và bảng dùng Source Sans 3 (đủ dấu tiếng Việt, chữ nhỏ vẫn rõ). Mã, khóa và số quyết định vẫn dùng phông đơn cách. Theme đăng nhập Keycloak tự lưu cả hai phông (giấy phép SIL OFL) trong `resources/fonts`, không phụ thuộc Internet.
- **Trang đăng nhập gọn và cân đối:** thẻ hẹp lại (khoảng 400 px) và căn giữa chính xác cả ngang lẫn dọc; biểu tượng hiện/ẩn mật khẩu đổi sang mắt nét mảnh; logo nằm trong khung hình hoa tám cánh (cả trang đăng nhập lẫn menu bên trái), bóng đổ theo đúng hình hoa.
- Trang đăng nhập: nền ảnh hai nghệ nhân chia đôi (già bên trái, trẻ bên phải, ảnh phố làng nghề ở giữa hòa bằng mặt nạ mềm), ảnh dựng theo chiều cao màn hình để giữ độ nét. Ảnh nền đăng nhập và màn hình chờ được dựng lại từ ảnh gốc (phóng bằng Lanczos, làm nét vừa phải) cho nét hơn; màn hình chờ giữ nguyên bố cục.
- Màn hình chờ xáo ngẫu nhiên thứ tự ảnh nền mỗi lần mở, không lần nào cũng bắt đầu bằng cùng một ảnh.
- **Màn hình chờ bằng đĩa gốm:** thay vòng tròn xoay bằng đĩa gốm xoay mỗi 4,8 giây (chậm ở đầu và cuối), nền bốn ảnh nhuộm dịu đổi nhau bằng đường quét chéo chạy cùng nhịp vòng xoay; mỗi ảnh là một lớp riêng nên không chớp khi quét xong. Chữ trạng thái nằm trong viên thuốc trắng cho rõ.
- **Trang đăng nhập cùng gốc với giao diện (cổng 3000):** Next chuyển tiếp `/realms/<realm>/*` và `/resources/*` sang Keycloak, Keycloak đặt `KC_HOSTNAME` theo `FRONTEND_ORIGIN` (giao diện quản trị Keycloak vẫn ở cổng 8080, không đi qua giao diện; realm master và `/admin` không được chuyển tiếp). Issuer của token đổi theo (`http://localhost:3000/realms/dxos`); đã kiểm cổng gác APISIX, MinIO (STS), trace-api và các script kiểm chứng đều chạy đúng. Muốn như cũ: `KC_HOSTNAME_URL=http://localhost:8080`. Máy đang chạy cần `docker compose up -d keycloak` rồi `docker compose restart minio apisix`.
- Menu trang giới thiệu: một thanh gạch chân trượt mượt theo chuột và theo phần đang xem, bấm thì lướt mượt có đà (tự viết, chạy cả khi hệ điều hành bật giảm chuyển động); mỗi phần trượt-hiện khi cuộn tới (tôn trọng giảm chuyển động).
- Phân tích: bấm thẻ số (Tất cả, Cần xem lại, Đạt chuẩn, Chưa đủ dữ liệu) để lọc danh sách mẻ.
- Chú thích menu ngắn gọn hơn; chú thích mục Hồ sơ OCOP đổi theo người dùng (cán bộ: tiếp nhận và duyệt; nghệ nhân: tạo và theo dõi).

### Sửa
- Thông điệp có hai câu hiện mỗi câu một dòng (thông báo đăng nhập sai với cỡ chữ nhỏ hơn một chút; mục cam kết ở trang giới thiệu). Danh sách giấy tờ khi lập hồ sơ OCOP: nút Chọn tệp cách xa dòng giấy tờ hơn.
- Quy tắc ngắt dòng cho cả giao diện và trang đăng nhập: đoạn văn không để một hai chữ lẻ ở dòng cuối (`text-wrap: pretty`), tiêu đề và thông báo ngắn chia đều các dòng (`balance`); biểu tượng cảnh báo và mắt ở ô đăng nhập căn giữa dọc; hai ô tên đăng nhập và mật khẩu sát nhau hơn.
- Hướng dẫn chạy: thêm cách xử lý lỗi "Không tìm thấy trang này" ở trang đăng nhập (cần khởi động lại giao diện để nạp cấu hình chuyển tiếp).
- Bỏ dòng "Quy định áp dụng" ở đầu trang Hồ sơ OCOP.
- Bỏ chú thích mô tả dưới tiêu đề trang và các dòng giải thích nhỏ cuối khối (không cần thiết). Bỏ thẻ "Nhật ký kiểm toán" khỏi trang Dữ liệu: nhật ký vẫn được ghi, có chuỗi băm và bản neo, xem và kiểm tra bằng API `GET /api/trace/audit` và `/audit/verify` hoặc bảng `audit_log`.
- **Tổng quan gộp vào Trang chủ** (phần "Tình hình chung" cho quản trị, cán bộ OCOP, cán bộ HTX); `/tong-quan` chuyển về Trang chủ; bỏ mục menu riêng.
- "Cảnh báo" gộp vào "Cần xem lại" (mẻ vượt ngưỡng nguy hiểm hiện "Cần xem lại gấp", màu đỏ); dữ liệu bên trong không đổi.
- Bấm Đăng nhập ở trang giới thiệu bị đứng ở "Đang xác thực…" sau khi trang gốc đã kiểm tra phiên.
- Thanh bên không hiện thanh cuộn; bỏ dòng chú thích trùng ở đầu trang; chữ không còn bị cắt bằng dấu "…" mà xuống dòng; chân trang tách khối, "Trợ giúp và liên hệ" không bị bẻ chữ.
- Trang đăng nhập: ô mật khẩu và nút hiện/ẩn nối liền trong một khung bo tròn thống nhất (trước: ô bo tròn, nút vuông).

## [0.3.3] - 2026-11-16

### Sửa
- **Luồng vào ứng dụng bắt đầu từ trang giới thiệu:** mở trang gốc khi chưa đăng nhập thì hiện trang giới thiệu trước, bấm Đăng nhập mới sang Keycloak (qua cổng `/vao`, đăng nhập xong vào thẳng ứng dụng); người đã có phiên vào thẳng trang chủ; mở thẳng đường dẫn bên trong vẫn chuyển ngay sang đăng nhập rồi quay lại đúng trang; đăng xuất quay về trang giới thiệu.

## [0.3.2] - 2026-11-15

### Thêm
- **Mời và quản lý thành viên (không cần quản trị vào Keycloak):** trang Thành viên tạo liên kết mời dùng một lần, có hạn (mã QR kèm theo); người được mời tự đặt tên đăng nhập và mật khẩu ở trang `/moi/<mã>`. Quản trị mời mọi vai trò; cán bộ HTX chỉ mời nghệ nhân vào HTX của mình (HTX bị ép về HTX của người mời); cán bộ OCOP và nghệ nhân không mời được; vai trò cán bộ chỉ quản trị mời (bước phê duyệt). Khóa/mở khóa tài khoản đúng phạm vi, thu hồi lời mời. Chỉ lưu băm của mã mời; nhật ký kiểm toán ẩn mã trong đường dẫn. trace-api tạo tài khoản qua client dịch vụ `dxos-members` chỉ có quyền quản lý người dùng (không dùng tài khoản admin Keycloak). Migration 0011, quyền `member.invite`/`member.lock`, `invitable` trong `config/access.json`, route công khai `/api/public/invite/*` giới hạn tần suất, `members.js`, `keycloak-admin.js`, `scripts/check-members.js`. Chưa có: gửi email/số điện thoại/Zalo, tự đăng ký công khai, quên mật khẩu.
- **Đường chuẩn so sánh mẻ nung/nhuộm:** trang chi tiết sản phẩm (nội bộ) vẽ đường cong của mẻ chồng lên trung vị và dải thường gặp của các mẻ ĐẠT khác trên cùng thiết bị, kèm một câu nêu đoạn lệch; cần ít nhất 3 mẻ đạt; trang QR cho người mua không có (`kiln.js` referenceCurve/compareToReference, `CurveCompare.tsx`, `scripts/check-reference-curve.js`).
- **Trang Tổng quan** cho quản trị, cán bộ OCOP và cán bộ HTX: hồ sơ theo trạng thái, hồ sơ chờ lâu, chất lượng mẻ 90 ngày theo nghề, kết quả OCOP sắp hết hiệu lực, bảng so sánh HTX (chỉ quản trị và cán bộ OCOP; cán bộ HTX chỉ thấy HTX của mình). Quyền `overview.read`, API `GET /api/trace/overview`, `overview.js`, `scripts/check-overview.js`.
- Nút "Ghi nhận công đoạn này" ở công đoạn chưa làm (trừ kiểm định), chọn sẵn công đoạn trong biểu mẫu.
- Dữ liệu mẫu thêm 3 mẻ nung đạt và 3 mẻ nhuộm đạt; sản phẩm mẫu thuộc về nghệ nhân (`hoa`, `lua`) để thử được quyền sửa.

### Sửa
- Thanh bên cố định khi cuộn trang.
- Tooltip "?" đặt vị trí cố định, không gây thanh cuộn ngang trong bảng.
- Thẻ mã QR ở trang nội bộ chỉ hiện cho người có quyền in dán; bỏ ô ghi chú vàng về địa chỉ máy chủ nội bộ.

### Thêm
- Logo Làng Nghề Số (nền trong suốt, màu đất nung): thanh bên, trang giới thiệu, màn hình chờ/lỗi/404, trang đăng nhập Keycloak, biểu tượng tab (`frontend/src/components/Logo.tsx`).
- Chú giải (title) tự gắn cho nút chỉ có biểu tượng, ở ứng dụng (`AutoTitle.tsx`) và trang đăng nhập (`js/dxos.js`).

### Sửa
- Trang đăng nhập: cảnh báo hiện màu đỏ, dịch "đăng nhập lại để tiếp tục" sang tiếng Việt, bỏ tiêu đề cạnh logo.
- Chế độ dev: ẩn nhãn công cụ phát triển (N · Insight) và tắt kiểm tra tự động Instant Insight.
- `docs/HUONG-DAN-CHAY.md`: tên trang theo menu hiện tại, mô tả biểu mẫu lập hồ sơ mới.

## [0.3.1] - 2026-11-15

### Thêm
- Trang giới thiệu viết lại cho nhiều làng nghề: bỏ cách nói riêng của gốm, thêm mục "Cho nhiều làng nghề trên một nền tảng" (gốm, lụa, nghề khác) và bỏ ảnh bình gốm ở phần cách hoạt động.
- Dấu "?" giải thích ngắn các thuật ngữ khó (tự chấm điểm, mã truy xuất, độ phủ dữ liệu, kết quả chính thức, xác nhận của nền tảng); `frontend/src/components/Tip.tsx`.

### Sửa
- Biểu mẫu lập hồ sơ OCOP: bỏ hẳn mục nhóm sản phẩm khi chỉ có một nhóm (nhóm lấy từ `ocopGroup` trong `config/sectors.json`); đính tệp ngay lúc lập hồ sơ, tệp gắn vào mọi hồ sơ tạo trong lần đó; nút "Tạo và lập tiếp hồ sơ cho mẫu khác" giữ mô tả, điểm tự chấm, giấy tờ, tệp; gợi ý dùng lại mô tả đã nhập trên máy; trang hồ sơ nháp không hiện nút tải ở giấy tờ đã có tệp.
- Trang tra cứu công khai của ngành lụa không còn ghi "nuôi tằm, ươm tơ" ở chương đầu (làng chủ yếu dệt, tơ nhập từ nơi khác); nay ghi đúng ba công đoạn: tơ, chuẩn bị sợi, dệt.
- Dữ liệu mẫu (`scripts/seed-demo.js`): ngày các công đoạn nay khớp với ngày đo của cảm biến (trước đó lệch nhau cả tháng), ngày quyết định OCOP đặt sau ngày nung, và có thêm hồ sơ OCOP mẫu đã được công nhận cho sản phẩm lụa LUA-VP-0008 (HTX lụa).

### Xóa
- Bỏ các cảm biến mô phỏng pH bể nhuộm, độ ẩm xưởng dệt và phòng sấy: truy xuất chỉ dựa trên nhiệt độ lò và bể nhuộm là số liệu thật sự theo dõi được với chi phí thấp, các chỉ số kia không vào bằng chứng của mẻ nên không có giá trị truy xuất.

## [0.3.0] - 2026-11-15

### Thêm
- **Ngành nghề (gốm, lụa) trên cùng một nền tảng:** `config/sectors.json` khai báo từng ngành và chuỗi công đoạn riêng (lụa: nuôi tằm, ươm tơ, dệt, nhuộm, kiểm định, đóng gói, phân phối). Ngành của sản phẩm suy ra từ danh mục nên không đổi cơ sở dữ liệu; máy chủ từ chối công đoạn không thuộc ngành (`services/trace-api/sectors.js`, có test); `GET /api/trace/sectors`; sản phẩm trả thêm `sector`, `sector_label`, `stages`. Dữ liệu mẫu có thêm hai sản phẩm lụa. Chuỗi lụa theo thực tế làng Vạn Phúc (chủ yếu dệt, tơ nhập từ nơi nuôi tằm), kèm cảm biến bể nhuộm và phân tích mẻ nhuộm (hồ sơ `lua-nhuom`, ngưỡng tham khảo từ tài liệu nhuộm tơ tằm, chưa được nghệ nhân xác nhận); công đoạn gắn cảm biến theo ngành (`sensorStage`).
- **Giao diện làm lại theo hướng ít mà đủ:** trang chủ theo việc cần làm (khối chào kèm tra nhanh theo mã, bốn ô số, việc của bạn, ba bước hồ sơ, ngành nghề, sản phẩm gần đây); menu dùng biểu tượng và tên theo việc làm, không dùng thuật ngữ kỹ thuật; danh sách sản phẩm và hồ sơ OCOP có tìm kiếm, bộ lọc (ngành, trạng thái), biểu mẫu mở khi cần; trang Việc đang xử lý hiện bốn chặng của hồ sơ; trang Cấu trúc nền tảng minh họa bốn tầng H-P-D-I cho từng ngành; trang giới thiệu công khai `/gioi-thieu`; trang Trợ giúp; trang 404 và trang lỗi tiếng Việt; liên kết bỏ qua menu cho bàn phím.
- **Làng lụa có HTX riêng và tài khoản riêng:** HTX `htx-lua`, tài khoản nghệ nhân `lua` và cán bộ HTX `htxlua` (bắt buộc OTP); HTX gốm và HTX lụa không thấy dữ liệu của nhau. Sửa tìm người dùng theo tên chính xác trong script Keycloak (tìm theo chuỗi con làm `lua` khớp cả `htxlua`).
- **Gợi ý ngay dưới ô nhập** (tên sản phẩm, danh mục, làng nghề, nghệ nhân, mã truy xuất, nơi thực hiện): lấy từ những gì đã nhập trước đó, lọc không phân biệt dấu, dùng được bằng bàn phím (`SuggestInput.tsx`).
- **Bảng theo dõi trạng thái lò nung và bể nhuộm** ở trang Phân tích (đồng hồ nhiệt, giai đoạn, chỉ số chính, đường cong) và **tiến trình sản xuất** trực quan ở chi tiết sản phẩm; trang Phân tích đọc số liệu theo từng thiết bị nên cả hai bảng đều hiện.
- **Mỗi vai trò chỉ thấy việc của mình:** nghệ nhân chỉ còn Trang chủ, Sản phẩm, Hồ sơ OCOP, Trợ giúp; trang Dữ liệu và Cấu trúc nền tảng chỉ dành cho quản trị; trợ lý hỏi đáp thành trang riêng `/tro-ly` cho mọi người; trang tài khoản mở bằng cách bấm tên ở thanh đầu. Cấu hình ở `config/access.json` (mục `pages`, có test).
- **Chia trang cho các danh sách dài:** sản phẩm và hồ sơ OCOP 10 mục mỗi trang; việc đang xử lý, phân tích mẻ nung, đề xuất, thông báo, các lần lưu trữ 5 mục mỗi trang; nhật ký kiểm toán 10 dòng mỗi trang trên số dòng đã tải (`frontend/src/components/Pager.tsx`). Đổi bộ lọc hoặc từ khóa thì về trang đầu.
- **Cửa sổ nổi Trợ giúp và Liên hệ:** liệt kê hướng dẫn và các kênh liên hệ (điện thoại, Zalo, Facebook, email) do đơn vị vận hành cấu hình bằng `NEXT_PUBLIC_SUPPORT_*` (`frontend/.env.example`); kênh nào để trống thì không hiện.
- **Trang tra cứu công khai theo ngành:** công đoạn và ba chương theo ngành của sản phẩm, ảnh minh họa, biểu tượng từng công đoạn.
- **Ảnh minh họa:** hình vẽ trong `frontend/public/illustrations/`; ảnh chụp (giấy phép Pexels) đặt ở `frontend/public/photos/` nhưng KHÔNG đưa lên kho mã (xem `CREDITS.md`); thiếu ảnh thì giao diện tự dùng hình vẽ hoặc ẩn.
- **Chuẩn bị triển khai Internet:** `scripts/prod-check.js` (rà soát mức sẵn sàng, có test), `scripts/set-public-urls.sh` (địa chỉ công khai của client đăng nhập), tham số hóa `KC_HOSTNAME_URL`, tài liệu `docs/TRIEN-KHAI-INTERNET.md`. Chưa triển khai thật.
- **Trợ lý hỏi đáp có nguồn và tác tử đề xuất có người duyệt:** trợ lý trả lời bằng cách trích quy định OCOP, hồ sơ nung, vai trò và hướng dẫn của hệ thống (kho tri thức dựng từ cấu hình nên số liệu luôn khớp; không đoán khi không tìm thấy); tác tử tạo đề xuất khi mẻ nung cần xem lại hoặc cảnh báo, chỉ gửi thông báo sau khi người có thẩm quyền (đúng HTX) duyệt (`scripts/check-assistant-agent.js`).
- **Hồ dữ liệu phân tích và truy vết nguồn gốc dữ liệu:** xuất bốn bộ dữ liệu (hồ sơ OCOP, lịch sử xử lý nóng và lạnh, mẻ nung, nhật ký kiểm toán) sang Parquet trong MinIO, phân tích bằng DuckDB (truy vấn mẫu cố định), sổ truy vết ghi nguồn và băm của mỗi lần xuất; thẻ "Hồ dữ liệu phân tích" ở trang Data (`scripts/check-lakehouse.js`).
- **Nhắc hạn, leo thang và thông báo trong ứng dụng:** nhắc cán bộ HTX khi hồ sơ gần hạn sơ duyệt (ngày làm việc), leo thang khi quá hạn, nhắc người nộp bổ sung hồ sơ, nhắc gia hạn khi kết quả OCOP sắp hết hiệu lực; chuông thông báo ở thanh đầu với trạng thái đã đọc theo từng người (`scripts/check-notifications.js`).
- **Neo nhật ký kiểm toán:** băm đầu chuỗi nhật ký được ghi định kỳ vào bucket riêng có Object Lock; kiểm tra toàn vẹn nay đối chiếu cả các bản neo nên phát hiện được việc cắt bớt dòng cuối và việc tính lại cả chuỗi (`scripts/check-audit-anchor.js`).
- **Quét mã độc tệp tải lên bằng ClamAV:** tệp đính kèm hồ sơ được quét trước khi lưu, mặc định từ chối khi không quét được; ghi nhận công cụ quét và thời điểm quét (`scripts/check-malware-scan.js`).
- **Sao lưu, khôi phục và tự phục hồi:** `scripts/backup.sh`, `scripts/restore.sh`, `scripts/heal.sh`; `trace-api` có healthcheck; kiểm chứng thật bằng `scripts/check-backup-restore.js`.

### Bảo mật
- `trace-api` không còn giữ mật khẩu admin của Flowable: gọi Flowable qua route nội bộ của cổng gác (cổng 9081 không publish, cần khóa riêng) chỉ cho ba thao tác của quy trình OCOP; mọi thao tác quản trị khác bị từ chối (`scripts/check-flowable-internal.js`).
- Vai trò chỉ-xem (`readonly`) không còn đọc được bucket tệp hồ sơ và bucket bản neo khi đi thẳng vào MinIO: policy dựng sẵn của MinIO được ghi đè bằng bản có Deny hai bucket nội bộ (`scripts/check-minio-direct.js`).

### Sửa
- **Gói phát hành bị CRLF:** tệp `.tar.gz` tạo bằng `git archive` trên Windows (`core.autocrlf=true`) chứa dấu xuống dòng CRLF làm script bash lỗi trên Linux/macOS. Nay có `.gitattributes` (luôn LF) và `scripts/make-release-archive.sh <phiên-bản>` (tạo gói rồi kiểm: đủ tệp, không CRLF, không chứa mục cấm); CI chạy `--check`. Các gói v0.1.0 đến v0.2.1 đã đăng bị lỗi này, hãy dùng gói phát hành mới. Đã kiểm chứng trong container Debian và Alpine (Node 22): 168/168 test đơn vị, cú pháp mọi script, build giao diện; chưa chạy toàn bộ docker compose trên Linux/macOS.
- Mã QR: đã kiểm chứng bản build chạy `-H 0.0.0.0` với `NEXT_PUBLIC_PUBLIC_BASE_URL` là địa chỉ LAN phục vụ `/verify/<mã>` và API công khai qua địa chỉ LAN; chưa thử bằng điện thoại thật.
- Dockerfile của `trace-api` sao chép mọi tệp `.js` (trước đây liệt kê từng tệp nên thêm module mới làm container không khởi động).

## [0.2.1] - 2026-11-14

### Sửa
- Tài liệu `docs/HUONG-DAN-CHAY.md`: sửa mục xác thực hai yếu tố (OTP): sau khi người dùng cài OTP, đăng nhập mật khẩu trực tiếp cũng bị đòi mã, kèm cách xử lý bằng `bash scripts/reset-otp.sh`; cập nhật mô tả trang Human, Process, Data, Intelligence và tên các màn hình tiếng Việt của Keycloak.
- Làm gọn tài liệu và lời văn trong README, NOTICE, CLAUDE.md và chú thích của `scripts/add-license-headers.js`; `scripts/seed-demo.js` không còn trỏ tới tài liệu đã gỡ.

### Sửa
- Trang tra cứu công khai của ngành lụa không còn ghi "nuôi tằm, ươm tơ" ở chương đầu (làng chủ yếu dệt, tơ nhập từ nơi khác); nay ghi đúng ba công đoạn: tơ, chuẩn bị sợi, dệt.

- Dữ liệu mẫu (`scripts/seed-demo.js`): ngày các công đoạn nay khớp với ngày đo của cảm biến (trước đó lệch nhau cả tháng), ngày quyết định OCOP đặt sau ngày nung, và có thêm hồ sơ OCOP mẫu đã được công nhận cho sản phẩm lụa LUA-VP-0008 (HTX lụa).

### Xóa
- Gỡ khỏi kho mã hai tài liệu nội bộ không thuộc mã nguồn.

## [0.2.0] - 2026-11-14

### Thay đổi
- **Trang tra cứu công khai `/verify`** trình bày thành ba chương (người làm ra, ngọn lửa, chứng nhận) có thanh chương, tấm biển thông tin, đường cong nhiệt độ lò cỡ lớn có trục và điểm đỉnh; công đoạn chưa có bản ghi hiện thành khoảng trống nhìn thấy được (#25).
- **Ngôn ngữ giao diện dễ hiểu cho người không chuyên:** vai trò kèm mô tả, danh sách "Bạn có thể làm gì" thay cho mã quyền, kho dữ liệu mô tả bằng lời thường; mã quyền và tên policy chỉ hiện cho quản trị (#25).
- Trạng thái trống chỉ bước tiếp theo; nhãn kết luận có biểu tượng đi kèm màu; trang Process chỉ hiện quy trình của hệ thống (#25).
- Lưu ý dành cho nhà phát triển (quy định OCOP chưa đối chiếu, ngưỡng nung minh họa, dữ liệu mẫu) chuyển khỏi giao diện sang mục "Lưu ý cho nhóm phát triển" của README (#25).

### Thêm
- `scripts/reset-otp.sh`: xóa OTP của người dùng thử (mặc định `tuan`) để cài lại hoặc để các script kiểm tra đăng nhập mật khẩu trực tiếp chạy được (#26).
- Bản dịch tiếng Việt cho câu hướng dẫn cài OTP của Keycloak (#26).

### Sửa
- Ghi nhận và hướng dẫn xử lý lỗi: sau khi người dùng bắt buộc MFA cài OTP, Keycloak cũng đòi OTP ở đăng nhập mật khẩu trực tiếp (#26).

### Kiểm thử
- Chạy thử từ máy sạch (`docker compose down -v`, rồi `bash scripts/upgrade.sh` khoảng 5,5 phút, `seed-demo.js`): 122 test đơn vị và các bộ kiểm chứng thật qua cổng gác, Keycloak, Flowable, MinIO đều đạt.

## [0.1.1] - 2026-11-14

### Sửa
- CI trên GitHub: lệnh test của `trace-api` chạy được ở Node 22 (`node --test`), và sinh kiểu route của Next.js (`next typegen`) trước khi kiểm tra kiểu giao diện (#23). Nội dung sản phẩm không đổi so với 0.1.0.

## [0.1.0] - 2026-11-13

Bản đầu tiên của dự án (DX-OS Open-Core cho làng nghề).

### Thêm
- **Tầng 1 (lõi không giao diện):** Keycloak (đăng nhập một lần, JWT), Apache APISIX (cổng API), Flowable (quy trình BPMN), PostgreSQL, MinIO, đóng gói bằng Docker Compose, cài đặt và nâng cấp một lệnh `scripts/upgrade.sh` (#1, #11).
- **Tầng 2 (H-P-D-I):** giao diện Next.js gồm các trang Human, Process, Data, Intelligence; đăng nhập PKCE; trang Intelligence đọc số liệu cảm biến từ MinIO (#2, #4).
- **Tầng 3 (nghiệp vụ):** API `trace-api` truy xuất nguồn gốc 7 công đoạn, trang công khai `/verify/<mã>` kèm mã QR (#5, #8).
- **IoT:** trình giả lập cảm biến lò nung (#3); bằng chứng nhiệt độ nung do máy chủ tự đối chiếu với kho dữ liệu, kèm đánh giá chất lượng số liệu (#7, #8, #11); bucket có Object Lock chống sửa/xóa, phát hiện ghi đè, khóa theo từng gateway (#9, #10, #12).
- **Phân quyền nghiệp vụ theo HTX** từ một tệp duy nhất `config/access.json`, OTP cho cán bộ HTX, trang Process chỉ hiện quy trình của dự án (#14, #15).
- **Quy trình hồ sơ OCOP** trên Flowable (`workflows/dxos-ocop-support.bpmn20.xml`), lớp API trung gian, cấu hình quy tắc theo địa phương (`config/ocop-profiles.json`, mẫu Hà Nội, số liệu minh họa), giao diện lập, sơ duyệt, ghi kết quả (#16).
- **Tệp đính kèm hồ sơ** (kiểm loại theo nội dung, giới hạn cỡ, băm SHA-256) vào kho riêng không truy cập trực tiếp được; trang công khai hiển thị tách bạch "kết quả OCOP chính thức" và "xác nhận của nền tảng" (#17).
- **Vòng đời dữ liệu:** lưu trữ lịch sử hồ sơ đã kết thúc từ PostgreSQL sang MinIO (nén, có băm, kiểm tra đọc lại trước khi xóa) (#18).
- **Phân tích đường cong nung (tính năng [I]):** bộ luật giải thích được, cấu hình trong `config/kiln-profiles.json`, hiển thị ở trang Intelligence và trang công khai (#19).
- **Nhật ký kiểm toán hành vi API:** cổng gác ghi yêu cầu (không lưu token), bảng chỉ ghi thêm có chuỗi băm, trang quản trị kiểm tra toàn vẹn (#20).
- **Giao diện và đăng nhập:** bảng màu đất nung, theme đăng nhập Keycloak tiếng Việt, chống dò mật khẩu, dashboard và menu theo vai trò (#16).
- **Gói trình diễn:** kịch bản, dàn ý slide, nạp dữ liệu mẫu (`scripts/seed-demo.js`), minh họa Zero-Trust (`scripts/demo-zero-trust.js`) (#21).
- **Kiểm thử:** 122 test đơn vị và 4 bộ kiểm tra chạy thật qua cổng gác, Keycloak, Flowable, MinIO (`scripts/check-*.sh|js`).
- Giấy phép Apache-2.0 (`LICENSE`, `NOTICE`), dòng `SPDX-License-Identifier` ở đầu mọi tệp mã (`scripts/add-license-headers.js`, có chế độ `--check`), danh mục bên thứ ba (`THIRD-PARTY-NOTICES.md`), `CONTRIBUTING.md`, mẫu issue, quy trình CI (kiểm giấy phép, kiểu, lint, test).
### Bảo mật
- Chặn ở cổng gác lỗ hổng của bản MinIO đang dùng (mọi tài khoản STS gỡ được khóa Governance bằng tiêu đề bypass); chặn thao tác ghi vào Flowable của người không phải quản trị (#12, #13).

### Thay đổi
- Ghim ảnh `pgsty/minio` theo mã băm để bản dựng lặp lại được.

### Giới hạn đã biết
- Số liệu quy định OCOP và ngưỡng nung là minh họa, chưa đối chiếu văn bản gốc.
- Chuỗi băm nhật ký chưa neo ra ngoài nên không phát hiện được việc cắt bớt các dòng cuối.
- Chưa có GitOps đầy đủ, kiểm dịch mã độc ở biên, hồ dữ liệu phân tích (Parquet), tác tử AI/RAG.
