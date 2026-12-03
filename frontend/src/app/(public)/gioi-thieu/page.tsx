// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
import type { Metadata } from "next";
import Link from "next/link";
import CodeLookup from "@/components/CodeLookup";
import IntroNav from "@/components/IntroNav";
import Photo from "@/components/Photo";
import Reveal from "@/components/Reveal";
import StageIcon from "@/components/StageIcon";
import Logo from "@/components/Logo";

export const metadata: Metadata = {
  title: "Giới thiệu · Làng Nghề Số",
  description: "Gìn giữ tinh hoa làng nghề Việt, chuẩn hóa hồ sơ OCOP và minh bạch hành trình sản phẩm từ đôi tay nghệ nhân đến người tiêu dùng.",
};

const values = [
  { img: "qr", title: "Nhật ký chế tác", text: "Ghi nhận từng khâu từ làm đất, tạo hình, tráng men đến nung lò; người mua quét QR để xem." },
  { img: "ocop", title: "Hồ sơ OCOP", text: "Lập hồ sơ, tự chấm điểm và luân chuyển sơ duyệt trực tuyến tại Hợp tác xã." },
  { img: "kiln", title: "Dữ liệu lò nung", text: "Nhiệt độ từ cảm biến được khóa chống sửa, chứng minh độ chín men của từng mẻ." },
];

const steps = [
  { stage: "nguyen-lieu", title: "Ghi công đoạn", text: "Nghệ nhân cập nhật từng khâu chế tác tại xưởng." },
  { stage: "nung-hoan-thien", title: "Ghi nhiệt lò", text: "Cảm biến tự động lưu đường cong nhiệt mỗi mẻ nung." },
  { stage: "kiem-dinh", title: "Duyệt OCOP", text: "Hợp tác xã sơ duyệt, Hội đồng chấm và ra kết quả." },
  { stage: "dong-goi", title: "Gắn tem QR", text: "Người mua quét mã để xem nguồn gốc và chứng nhận." },
];

const trades = [
  { name: "Gốm sứ", chain: "Chọn đất → Tạo hình → Tráng men → Nung lò → Kiểm định → Đóng gói → Phân phối", note: "Theo dõi nhiệt độ lò nung." },
  { name: "Lụa và dệt", chain: "Nguyên liệu tơ → Chuẩn bị sợi → Dệt → Nhuộm → Kiểm định → Đóng gói → Phân phối", note: "Theo dõi nhiệt độ bể nhuộm." },
  { name: "Nghề khác", chain: "Mây tre đan, thêu ren, đúc đồng, sơn mài…", note: "Cấu hình chuỗi công đoạn riêng cho từng nghề." },
];

const audiences = [
  { who: "Nghệ nhân & Cơ sở", does: "Ghi công đoạn sản xuất và lập hồ sơ OCOP." },
  { who: "Hợp tác xã", does: "Quản lý thành viên và sơ duyệt hồ sơ." },
  { who: "Cán bộ OCOP", does: "Thẩm định và ghi nhận kết quả hạng sao." },
  { who: "Người mua", does: "Quét QR kiểm chứng nguồn gốc sản phẩm." },
];

const promises = [
  "Kết quả OCOP chính thức do cơ quan có thẩm quyền quyết định.",
  "Hiển thị tách bạch kết quả của cơ quan và dữ liệu từ hệ thống.",
  "Số liệu cảm biến và nhật ký được khóa chống chỉnh sửa.",
  "Dữ liệu từng Hợp tác xã được cách ly theo vai trò.",
];

export default function IntroPage() {
  return (
    <div className="min-h-screen bg-canvas text-stone-800">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/gioi-thieu" className="flex items-center gap-3">
            <Logo className="h-11 w-auto" />
          </Link>
          <IntroNav />
          <div className="flex items-center gap-2">
            <Link href="/danh-ba" className="hidden rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 sm:inline-block">
              Danh bạ sản phẩm
            </Link>
            <Link href="/tra-cuu-ho-so" className="hidden rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 lg:inline-block">
              Tra cứu hồ sơ
            </Link>
            <Link href="/vao" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
              Đăng nhập
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden bg-stone-900 text-white">
          <Photo src="/photos/hero-painter.jpg" className="absolute inset-0 h-full w-full object-cover object-right opacity-90" />
          <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(90deg,rgba(28,16,10,0.94)_0%,rgba(28,16,10,0.72)_42%,rgba(28,16,10,0.08)_100%)]" />
          <div className="relative mx-auto max-w-6xl px-4 py-16 sm:py-24">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-300">Tinh hoa làng nghề Việt · Chuẩn mực OCOP số</p>
            <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Giữ lửa nghề truyền thống, minh bạch từ đất sét đến tay người dùng</h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-stone-200">
              Mỗi tác phẩm gốm là kết tinh của đất, nước, men và ngọn lửa. Làng Nghề Số giúp nghệ nhân lưu giữ trọn vẹn nhật ký chế tác, chuẩn hóa hồ sơ OCOP và trao tận tay người mua tấm hộ chiếu nguồn gốc qua một lần quét QR.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/vao" className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-brand-800 shadow hover:bg-brand-50">
                Vào không gian tác nghiệp
              </Link>
              <a href="#tra-cuu" className="rounded-lg border border-white/50 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10">
                Tra cứu nguồn gốc tác phẩm
              </a>
            </div>
          </div>
        </section>

        <section id="tra-cuu" aria-labelledby="tc-h" className="scroll-mt-16 border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 py-8 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 id="tc-h" className="text-lg font-semibold text-stone-900">Tra cứu nguồn gốc một sản phẩm</h2>
              <p className="text-sm text-stone-600">Nhập mã in trên tem, hoặc quét mã QR bằng camera điện thoại. Không cần đăng nhập.</p>
            </div>
            <CodeLookup />
          </div>
        </section>

        <section id="gia-tri" aria-labelledby="gt-h" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14">
<Reveal>
          <h2 id="gt-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Ba giá trị cốt lõi cho làng nghề</h2>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {values.map((v) => (
              <article key={v.title} className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
                <Photo src={`/illustrations/${v.img}.svg`} className="h-40 w-full object-cover" />
                <div className="p-6">
                  <h3 className="text-lg font-semibold text-stone-900">{v.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-stone-600 text-balance">{v.text}</p>
                </div>
              </article>
            ))}
          </div>
        </Reveal>
</section>

        <section id="cach-hoat-dong" aria-labelledby="ch-h" className="scroll-mt-16 bg-white py-14">
<Reveal>
          <div className="mx-auto max-w-6xl px-4">
            <h2 id="ch-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Hành trình một tác phẩm thủ công</h2>
            <ol className="mt-8 grid gap-5 md:grid-cols-4">
              {steps.map((s, i) => (
                <li key={s.title} className="relative rounded-2xl border border-stone-200 bg-canvas p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">{i + 1}</span>
                    <span className="text-brand-700">
                      <StageIcon stage={s.stage} className="h-5 w-5" />
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-stone-900">{s.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-stone-600 text-balance">{s.text}</p>
                  {i < steps.length - 1 && (
                    <span aria-hidden="true" className="absolute -right-3 top-1/2 z-10 hidden -translate-y-1/2 text-stone-400 md:block">
                      →
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </Reveal>
</section>

        <section id="nghe" aria-labelledby="ng-h" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14">
<Reveal>
          <h2 id="ng-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Đa dạng làng nghề trên một hạ tầng</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {trades.map((t) => (
              <article key={t.name} className="rounded-2xl border border-stone-200 bg-white p-5">
                <h3 className="text-base font-semibold text-stone-900">{t.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-700">{t.chain}</p>
                <p className="mt-2 text-sm leading-relaxed text-stone-500 text-balance">{t.note}</p>
              </article>
            ))}
          </div>
        </Reveal>
</section>

        <section id="danh-cho-ai" aria-labelledby="dc-h" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14">
<Reveal>
          <h2 id="dc-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Đồng hành cùng chuỗi giá trị làng nghề</h2>
          <dl className="mt-8 grid gap-4 sm:grid-cols-2">
            {audiences.map((a) => (
              <div key={a.who} className="rounded-2xl border border-stone-200 bg-white p-5">
                <dt className="text-base font-semibold text-stone-900">{a.who}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-stone-600">{a.does}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
</section>

        <section id="cam-ket" aria-labelledby="ck-h" className="scroll-mt-16 bg-brand-50 py-14">
<Reveal>
          <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-[1fr_1.2fr] md:items-center">
            <div>
              <h2 id="ck-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Cam kết minh bạch</h2>
              <p className="mt-3 text-sm leading-relaxed text-stone-600">Chúng tôi nói rõ hệ thống làm được gì và không làm gì, để người mua và cơ quan quản lý đều có thể tin vào những gì họ thấy.</p>
            </div>
            <ul className="space-y-3">
              {promises.map((p) => (
                <li key={p} className="flex gap-3 rounded-xl bg-white p-4 text-sm leading-relaxed text-stone-700 shadow-sm">
                  <span aria-hidden="true" className="mt-0.5 font-bold text-emerald-600">✓</span>
                  {/* mỗi câu một dòng, câu dài tự xuống dòng (không để một hai chữ lẻ ở cuối) */}
                  <span>
                    {p.split(/(?<=[.!?])\s+/).map((s) => (
                      <span key={s} className="block">
                        {s}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
</section>

        <section aria-labelledby="cta-h" className="bg-stone-900 py-14 text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 id="cta-h" className="text-2xl font-semibold tracking-tight">Sẵn sàng bắt đầu?</h2>
              <p className="mt-1 text-sm text-stone-300">Đăng nhập bằng tài khoản được cấp. Chưa có tài khoản, hãy nhờ cán bộ hợp tác xã.</p>
            </div>
            <Link href="/vao" className="rounded-lg bg-brand-500 px-6 py-3 text-sm font-semibold text-white hover:bg-brand-600">
              Đăng nhập
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 bg-white px-4 py-6 text-xs text-stone-500">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <p>Làng Nghề Số · Hỗ trợ lập hồ sơ OCOP và truy xuất nguồn gốc cho nhiều làng nghề.</p>
          <nav aria-label="Liên kết công khai" className="flex flex-wrap gap-4 font-medium text-brand-700">
            <Link href="/danh-ba" className="hover:underline">Danh bạ OCOP</Link>
            <Link href="/tra-cuu-ho-so" className="hover:underline">Tra cứu hồ sơ</Link>
            <Link href="/doi-tac-tmdt" className="hover:underline">Gian hàng đối tác</Link>
            <Link href="/sandbox" className="hover:underline">Kiểm tra bảo mật</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
