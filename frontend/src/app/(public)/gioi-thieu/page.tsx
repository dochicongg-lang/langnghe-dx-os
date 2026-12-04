// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
import type { Metadata } from "next";
import Link from "next/link";
import CodeLookup from "@/components/CodeLookup";
import LoginButton from "@/components/LoginButton";
import Photo from "@/components/Photo";
import PublicFooter from "@/components/PublicFooter";
import PublicHeader from "@/components/PublicHeader";
import Reveal from "@/components/Reveal";
import SectionDots from "@/components/SectionDots";
import StageIcon from "@/components/StageIcon";

export const metadata: Metadata = {
  title: "Giới thiệu · Làng Nghề Số",
  description: "Gìn giữ tinh hoa làng nghề Việt, chuẩn hóa hồ sơ OCOP và minh bạch hành trình sản phẩm từ đôi tay nghệ nhân đến người tiêu dùng.",
};

const values = [
  { img: "qr", title: "Nhật ký chế tác", text: "Lưu giữ trọn vẹn từng khâu chế tác tại xưởng để người mua dễ kiểm chứng nguồn gốc." },
  { img: "ocop", title: "Hồ sơ OCOP số", text: "Lập hồ sơ, tự chấm điểm và gửi Hợp tác xã sơ duyệt trực tuyến, giảm giấy tờ thủ công." },
  { img: "kiln", title: "Nhiệt độ lò nung", text: "Cảm biến tự động lưu đường nhiệt mỗi mẻ nung, bảo chứng chất lượng sản phẩm." },
];

const steps = [
  { stage: "nguyen-lieu", title: "Chế tác tại xưởng", text: "Nghệ nhân cập nhật từng công đoạn làm đất, tạo hình và tráng men." },
  { stage: "nung-hoan-thien", title: "Theo dõi lò nung", text: "Cảm biến tự động ghi lại đường nhiệt từ lúc nhóm lửa đến khi ra lò." },
  { stage: "kiem-dinh", title: "Thẩm định OCOP", text: "Hợp tác xã rà soát hồ sơ, Hội đồng chấm điểm và công nhận hạng sao." },
  { stage: "dong-goi", title: "Định danh tem QR", text: "Gắn tem lên sản phẩm để người mua quét xem nguồn gốc và chứng nhận." },
];

const trades = [
  {
    name: "Gốm sứ",
    steps: ["Chọn đất", "Tạo hình", "Tráng men", "Nung lò", "Kiểm định", "Đóng gói"],
    note: "Theo dõi từ làm đất đến nung lò, tự động ghi đường nhiệt từng mẻ.",
  },
  {
    name: "Lụa và dệt",
    steps: ["Chọn tơ", "Ươm sợi", "Dệt vải", "Nhuộm màu", "Kiểm định", "Đóng gói"],
    note: "Ghi nhận đủ công đoạn dệt sợi, kiểm soát nhiệt độ bể nhuộm bền màu.",
  },
  {
    name: "Ngành nghề khác",
    steps: ["Nguyên liệu", "Chế tác", "Hoàn thiện", "Kiểm định", "Đóng gói", "Phân phối"],
    note: "Linh hoạt thiết lập quy trình cho mây tre đan, thêu ren, đúc đồng.",
  },
];

const audiences = [
  { who: "Nghệ nhân & Cơ sở sản xuất", does: "Ghi lại từng công đoạn chế tác tại xưởng, lưu giữ bí quyết nghề truyền thống và lập hồ sơ OCOP trực tuyến." },
  { who: "Hợp tác xã", does: "Quản lý danh sách hội viên, rà soát và sơ duyệt hồ sơ trước khi trình cấp trên để giữ vững chuẩn chất lượng." },
  { who: "Cán bộ thẩm định OCOP", does: "Tiếp nhận hồ sơ đã sơ duyệt, đối chiếu minh chứng thực tế, chấm điểm khách quan và ghi nhận kết quả hạng sao." },
  { who: "Người tiêu dùng", does: "Chỉ cần quét mã QR trên sản phẩm để xem ngay nguồn gốc xuất xứ, quy trình chế tác và chứng nhận OCOP." },
];

const promises = [
  "Kết quả OCOP chính thức do cơ quan có thẩm quyền quyết định.",
  "Trang tra cứu tách bạch chứng nhận nhà nước và dữ liệu kỹ thuật.",
  "Số liệu cảm biến và nhật ký chế tác được khóa chống sửa.",
  "Dữ liệu từng Hợp tác xã được phân quyền riêng biệt.",
];

export default function IntroPage() {
  return (
    <div className="min-h-screen bg-canvas text-stone-800">
      <PublicHeader active="gioi-thieu" />
      <SectionDots />

      <main className="page-enter">
        <section className="relative overflow-hidden bg-stone-900 text-white">
          <Photo src="/photos/hero-painter.jpg" className="absolute inset-0 h-full w-full object-cover object-right opacity-90" />
          <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(90deg,rgba(28,16,10,0.94)_0%,rgba(28,16,10,0.72)_42%,rgba(28,16,10,0.08)_100%)]" />
          <div className="relative mx-auto max-w-6xl px-4 py-16 sm:py-24">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-300">Tinh hoa làng nghề Việt · Chuẩn mực OCOP số</p>
            <h1 className="mt-4 max-w-3xl text-4xl font-bold leading-[1.15] tracking-[0.015em] sm:text-5xl">Giữ lửa nghề xưa, gửi trọn niềm tin trong từng sản phẩm</h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-stone-200">
              Mỗi món đồ thủ công là kết tinh của đất trời, bàn tay người thợ và ngọn lửa giữ nghề. Làng Nghề Số giúp nghệ nhân lưu lại từng công đoạn chế tác, hoàn thiện hồ sơ OCOP gọn nhẹ và để người mua yên tâm kiểm chứng nguồn gốc chỉ qua một lần quét mã.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <LoginButton className="inline-flex h-11 cursor-pointer items-center justify-center rounded-lg bg-white px-6 text-sm font-semibold text-brand-800 shadow transition-colors hover:bg-brand-50 disabled:opacity-70">
                Đăng nhập hệ thống
              </LoginButton>
              <Link href="/danh-ba" className="inline-flex h-11 items-center justify-center rounded-lg border border-white/50 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/10">
                Xem danh bạ sản phẩm
              </Link>
            </div>
          </div>
        </section>

        <section id="tra-cuu" aria-labelledby="tc-h" className="scroll-mt-16 border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 py-8 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 id="tc-h" className="text-lg font-semibold text-stone-900">Tra cứu nhanh bằng mã tem</h2>
              <p className="mt-0.5 text-sm text-stone-600">Nhập mã in trên tem hoặc quét mã QR trên điện thoại.</p>
            </div>
            <CodeLookup />
          </div>
        </section>

        <section id="gia-tri" aria-labelledby="gt-h" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16">
          <Reveal>
            <h2 id="gt-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Giá trị thiết thực cho làng nghề</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {values.map((v) => (
                <article key={v.title} className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
                  <Photo src={`/illustrations/${v.img}.svg`} className="h-44 w-full object-cover" />
                  <div className="flex flex-1 flex-col p-6">
                    <h3 className="font-display text-lg font-bold uppercase tracking-[0.02em] text-stone-900">{v.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-stone-600">{v.text}</p>
                  </div>
                </article>
              ))}
            </div>
          </Reveal>
        </section>

        <section id="cach-hoat-dong" aria-labelledby="ch-h" className="scroll-mt-16 border-y border-stone-200/80 bg-white py-16">
          <Reveal>
            <div className="mx-auto max-w-6xl px-4">
              <h2 id="ch-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Từ xưởng nghề đến tay người mua</h2>
              <ol className="relative mt-10 grid gap-8 sm:grid-cols-2 md:grid-cols-4 md:gap-6">
                <div aria-hidden="true" className="pointer-events-none absolute left-6 right-6 top-6 hidden h-px bg-stone-200 md:block" />
                {steps.map((s, i) => (
                  <li key={s.title} className="relative flex flex-col">
                    <div className="relative z-10 inline-flex w-fit items-center gap-3 bg-white pr-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                        <StageIcon stage={s.stage} className="h-5 w-5" />
                      </span>
                      <span className="font-mono text-xs font-semibold tracking-wider text-brand-700">{`BƯỚC 0${i + 1}`}</span>
                    </div>
                    <h3 className="mt-4 font-display text-[17px] font-bold uppercase tracking-[0.02em] text-stone-900">{s.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-stone-600">{s.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </Reveal>
        </section>

        <section id="nghe" aria-labelledby="ng-h" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16">
          <Reveal>
            <h2 id="ng-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Ứng dụng cho nhiều làng nghề</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {trades.map((t) => (
                <article key={t.name} className="flex flex-col rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
                  <h3 className="font-display text-xl font-bold uppercase tracking-[0.02em] text-stone-900">{t.name}</h3>
                  <ol className="mb-4 mt-4 grid grid-cols-2 gap-2" aria-label={`Quy trình ${t.name}`}>
                    {t.steps.map((step, idx) => (
                      <li key={step} className="flex items-center gap-2 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-700">
                        <span className="font-mono text-[11px] font-semibold text-brand-700">{`0${idx + 1}`}</span>
                        <span className="truncate">{step}</span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-auto min-h-[2.75rem] border-t border-stone-100 pt-4 text-sm leading-relaxed text-stone-500">
                    {t.note}
                  </p>
                </article>
              ))}
            </div>
          </Reveal>
        </section>

        <section id="danh-cho-ai" aria-labelledby="dc-h" className="scroll-mt-16 border-t border-stone-200/80 bg-white py-16">
          <Reveal>
            <div className="mx-auto max-w-6xl px-4">
              <h2 id="dc-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Đối tượng sử dụng hệ thống</h2>
              <dl className="mt-8 grid gap-5 sm:grid-cols-2">
                {audiences.map((a) => (
                  <div key={a.who} className="flex flex-col justify-center rounded-2xl border border-stone-200 bg-canvas p-6">
                    <dt className="font-display text-xl font-bold uppercase tracking-[0.02em] text-stone-900">{a.who}</dt>
                    <dd className="mt-1.5 text-sm leading-relaxed text-stone-600">{a.does}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Reveal>
        </section>

        <section id="cam-ket" aria-labelledby="ck-h" className="scroll-mt-16 bg-brand-50 py-16">
          <Reveal>
            <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-[1fr_1.25fr] md:items-center">
              <div>
                <h2 id="ck-h" className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Cam kết minh bạch</h2>
                <p className="mt-3 text-sm leading-relaxed text-stone-600">Mọi thông tin trên cổng tra cứu đều tách bạch rõ giữa số liệu kỹ thuật của hệ thống và chứng nhận chính thức từ cơ quan chức năng, giúp người làm nghề yên tâm sản xuất và người mua dễ kiểm chứng.</p>
              </div>
              <ul className="space-y-3">
                {promises.map((p) => (
                  <li key={p} className="flex items-start gap-3 rounded-xl bg-white p-4 text-sm leading-relaxed text-stone-700 shadow-sm">
                    <span aria-hidden="true" className="mt-0.5 shrink-0 font-bold text-emerald-600">✓</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </section>

        <section aria-labelledby="cta-h" className="bg-stone-900 py-14 text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 id="cta-h" className="text-2xl font-semibold tracking-tight">Sẵn sàng đồng hành cùng làng nghề?</h2>
              <p className="mt-1.5 text-sm text-stone-300">Đăng nhập bằng tài khoản của bạn, hoặc liên hệ cán bộ Hợp tác xã để được cấp tài khoản.</p>
            </div>
            <LoginButton className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-brand-500 px-6 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:opacity-70">
              Đăng nhập
            </LoginButton>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
