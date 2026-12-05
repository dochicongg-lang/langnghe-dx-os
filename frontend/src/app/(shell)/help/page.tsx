// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { PageTitle } from "@/components/Card";
import { useAuth } from "@/components/AuthProvider";
import ContactList from "@/components/ContactList";
import { contactChannels } from "@/lib/contact";
import { canSee } from "@/lib/pages";

const guides = [
  {
    title: "Quy trình lập và nộp hồ sơ OCOP",
    steps: [
      "Mở mục Hồ sơ OCOP ở thanh bên trái, rồi bấm nút \"+ Lập hồ sơ mới\" để tạo bộ hồ sơ cho sản phẩm.",
      "Nhập tên sản phẩm, chọn nhóm ngành nghề phù hợp, tự chấm điểm dự kiến và đánh dấu các giấy tờ bạn đã chuẩn bị.",
      "Mở lại hồ sơ vừa tạo để tải ảnh sản phẩm và giấy tờ lên (hỗ trợ ảnh JPG, PNG, WEBP hoặc PDF, tối đa 5 MB mỗi tệp).",
      "Kiểm tra lại toàn bộ thông tin rồi bấm \"Nộp hồ sơ\". Hệ thống sẽ gửi thông báo ngay tới cán bộ hợp tác xã để sơ duyệt.",
    ],
  },
  {
    title: "Bổ sung hồ sơ khi có yêu cầu chỉnh sửa",
    steps: [
      "Khi hồ sơ cần bổ sung, chuông thông báo ở góc trên sẽ nhắc bạn và trạng thái mới cũng hiện ngay trong mục Hồ sơ OCOP.",
      "Mở hồ sơ để xem ghi chú lý do từ cán bộ hợp tác xã, sau đó tải bổ sung những giấy tờ hoặc hình ảnh còn thiếu.",
      "Sau khi cập nhật xong, bấm \"Nộp lại hồ sơ\" để chuyển bộ hồ sơ quay về bước sơ duyệt.",
    ],
  },
  {
    title: "Tra cứu nguồn gốc và kiểm tra tem QR",
    steps: [
      "Người mua chỉ cần mở camera điện thoại để quét mã QR in trên bao bì hoặc tem sản phẩm mà không cần đăng nhập.",
      "Trang thông tin công khai sẽ hiện đầy đủ làng nghề, nghệ nhân, nhật ký công đoạn (kèm biểu đồ nhiệt độ) và chứng nhận liên quan.",
      "Kết quả OCOP chính thức của cơ quan có thẩm quyền và thông tin xác thực của nền tảng được ghi riêng để dễ đối chiếu.",
    ],
  },
];

const faqs = [
  [
    "Hệ thống có cấp giấy chứng nhận OCOP không?",
    "Không. Nền tảng Làng Nghề Số là công cụ hỗ trợ cơ sở sản xuất chuẩn bị đầy đủ hồ sơ, sắp xếp minh chứng và theo dõi tiến độ xét duyệt theo từng bước. Việc thẩm định, chấm điểm và cấp giấy chứng nhận OCOP chính thức vẫn thuộc thẩm quyền của Hội đồng đánh giá và cơ quan nhà nước có thẩm quyền. Để tránh nhầm lẫn cho người mua, trang tra cứu nguồn gốc luôn tách bạch rõ phần thông tin xác thực của nền tảng và kết quả công nhận OCOP chính thức.",
  ],
  [
    "Vì sao tôi không thấy một số mục trên thanh bên trái?",
    "Hệ thống phân chia giao diện theo đúng vai trò công việc để tránh rối mắt và bảo mật dữ liệu. Ví dụ: chủ thể sản xuất sẽ thấy các mục phục vụ sản xuất, sổ thu chi và nộp hồ sơ OCOP; trong khi cán bộ hợp tác xã hoặc quản trị viên mới thấy thêm phần sơ duyệt hồ sơ, giám sát vận hành và quản lý thành viên. Nếu công việc của bạn cần dùng thêm chức năng nào đó, hãy nhắn quản trị viên của đơn vị để được cấp thêm quyền.",
  ],
  [
    "Tải ảnh hoặc tài liệu lên bị báo lỗi thì xử lý thế nào?",
    "Trước hết, bạn hãy kiểm tra lại định dạng và dung lượng tệp: hệ thống chỉ nhận ảnh (JPG, PNG, WEBP) hoặc tài liệu PDF với dung lượng tối đa 5 MB cho mỗi tệp. Nếu ảnh chụp từ điện thoại quá nặng, bạn có thể nén nhỏ lại trước khi tải lên. Ngoài ra, mọi tệp tải lên đều được hệ thống quét kiểm tra an toàn tự động — nếu thấy thông báo hệ thống đang bận kiểm tra tệp, bạn chỉ cần đợi khoảng 10–15 giây rồi bấm tải lại là được.",
  ],
  [
    "Quên mật khẩu đăng nhập thì phải làm sao?",
    "Vì lý do an toàn tài khoản, bạn không cần tự thao tác phức tạp mà hãy liên hệ trực tiếp quản trị viên hoặc cán bộ hợp tác xã đã cấp tài khoản cho mình để được cấp lại mật khẩu tạm. Ngay sau khi đăng nhập lại thành công, bạn nên vào mục Tài khoản của tôi để đổi sang mật khẩu mới dễ nhớ và chỉ riêng mình biết.",
  ],
  [
    "Khách hàng có cần tạo tài khoản để quét mã QR xem nguồn gốc không?",
    "Không cần. Bất kỳ người mua nào cũng có thể mở camera điện thoại thông thường hoặc ứng dụng quét QR để quét tem trên sản phẩm. Trang thông tin công khai sẽ hiển thị ngay tên sản phẩm, làng nghề, nghệ nhân thực hiện, nhật ký sản xuất (như mẻ nung, mẻ nhuộm) và các chứng nhận liên quan mà không yêu cầu đăng nhập.",
  ],
];

export default function HelpPage() {
  const { user } = useAuth();
  const hasContact = contactChannels().length > 0;
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageTitle title="Trợ giúp" />

      <figure className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/photos/help-yard.jpg" alt="Thợ gốm nặn sản phẩm trong sân xưởng" onError={(e) => { e.currentTarget.closest("figure")?.setAttribute("hidden", ""); }} className="h-40 w-full object-cover object-center sm:h-56" />
      </figure>

      <section aria-labelledby="g-h">
        <h2 id="g-h" className="mb-3 text-xl font-bold text-stone-900">Hướng dẫn thao tác</h2>
        <div className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white shadow-sm">
          {guides.map((g, i) => (
            <details key={g.title} className="group p-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-stone-800">
                <span className="flex items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">{i + 1}</span>
                  <span>{g.title}</span>
                </span>
                <span aria-hidden="true" className="text-stone-400 transition group-open:rotate-90">›</span>
              </summary>
              <ol className="mt-3 list-decimal space-y-2 pl-14 text-sm leading-relaxed text-stone-600">
                {g.steps.map((s) => (
                  <li key={s} className="[text-wrap:balance]">{s}</li>
                ))}
              </ol>
            </details>
          ))}
        </div>
        {canSee(user, "/tro-ly") && (
          <p className="mt-4 rounded-xl bg-brand-50 p-4 text-sm text-stone-700">
            Cần hỏi nhanh về quy định hay cách làm? Mở{" "}
            <Link href="/tro-ly" className="font-semibold text-brand-700 hover:underline">
              trợ lý hỏi đáp
            </Link>{" "}
            để được giải đáp kèm nguồn tham khảo rõ ràng.
          </p>
        )}
      </section>

      <section aria-labelledby="f-h">
        <h2 id="f-h" className="mb-3 text-xl font-bold text-stone-900">Câu hỏi thường gặp</h2>
        <div className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white shadow-sm">
          {faqs.map(([q, a]) => (
            <details key={q} className="group p-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-stone-800">
                {q}
                <span aria-hidden="true" className="text-stone-400 transition group-open:rotate-90">›</span>
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section id="lien-he" aria-labelledby="c-h" className="scroll-mt-6">
        <h2 id="c-h" className="mb-3 text-xl font-bold text-stone-900">Liên hệ hỗ trợ</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-brand-800" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A15 15 0 013 6a2 2 0 012-2z" />
              </svg>
            </span>
            <p className="mt-3 text-sm leading-relaxed text-stone-600 [text-wrap:balance]">
              Nếu gặp vướng mắc về hồ sơ, bạn có thể hỏi <strong>cán bộ hợp tác xã</strong>; nếu cần hỗ trợ tài khoản hoặc phân quyền, hãy liên hệ <strong>quản trị viên</strong>.
            </p>
          </article>

          <article className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-brand-800" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 5h16v11H9l-5 4z" />
              </svg>
            </span>
            {hasContact ? (
              <div className="mt-3">
                <ContactList />
              </div>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-stone-600 [text-wrap:balance]">
                Khi cần hỗ trợ thêm, bạn vui lòng liên hệ trực tiếp người đã cấp tài khoản hoặc cán bộ hợp tác xã phụ trách.
              </p>
            )}
          </article>
        </div>
      </section>
    </div>
  );
}
