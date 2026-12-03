// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import Script from "next/script";
import { useState } from "react";

const ITEMS = [
  { code: "GOM-BT-0001", title: "Bình gốm men rạn Bát Tràng", price: "1.450.000 ₫", shop: "Cửa hàng Thủ Công Việt" },
  { code: "LUA-VP-0008", title: "Khăn lụa tơ tằm Vạn Phúc", price: "890.000 ₫", shop: "Cửa hàng Thủ Công Việt" },
  { code: "GOM-BT-0002", title: "Bình gốm men lam (mẻ quá nhiệt)", price: "1.200.000 ₫", shop: "Cửa hàng Thủ Công Việt" },
];

export default function PartnerEcommercePage() {
  const [customCode, setCustomCode] = useState("GOM-BT-0001");
  const embedSnippet = `<script src="/api/public/trace/trust-badge.js"></script>\n<dxos-trust-badge code="${customCode}"></dxos-trust-badge>`;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <Script src="/api/public/trace/trust-badge.js" strategy="afterInteractive" />

      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Gian hàng đối tác · Xác thực nguồn gốc trực tiếp</p>
            <h1 className="text-xl font-bold text-stone-900">Chợ Thủ Công Việt</h1>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <Link href="/sandbox" className="rounded-lg border border-stone-300 px-3 py-1.5 font-medium text-stone-700 hover:bg-stone-100">
              Kiểm tra bảo mật
            </Link>
            <Link href="/gioi-thieu" className="rounded-lg bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700">
              Về Làng Nghề Số
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <section className="rounded-2xl border border-brand-200 bg-brand-50 p-5 text-sm text-stone-700">
          <p className="font-semibold text-stone-900">Website bán hàng bên ngoài kết nối như thế nào?</p>
          <p className="mt-1">
            Trang bán hàng này hoạt động độc lập hoàn toàn với cổng quản trị. Chỉ cần gắn một thẻ hiển thị ngắn gọn, mọi sàn thương mại điện tử đều tự động lấy được hạng sao OCOP chính thức và kết quả kiểm chứng cảm biến từ Làng Nghề Số.
          </p>
        </section>

        <section className="grid gap-6 md:grid-cols-3">
          {ITEMS.map((item) => (
            <article key={item.code} className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div>
                <p className="text-xs text-stone-500">{item.shop}</p>
                <h2 className="mt-1 text-lg font-semibold text-stone-900">{item.title}</h2>
                <p className="mt-1 text-base font-bold text-brand-700">{item.price}</p>
              </div>
              <div className="mt-4">
                {/* Web Component nhúng trực tiếp từ Tầng 1 */}
                {/* @ts-expect-error Custom Web Component served by trace-api */}
                <dxos-trust-badge code={item.code} inline />
              </div>
            </article>
          ))}
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-stone-900">Thử nhúng vào website của bạn (1 dòng mã)</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="badge-code" className="text-sm text-stone-600">
              Mã sản phẩm:
            </label>
            <input
              id="badge-code"
              value={customCode}
              onChange={(e) => setCustomCode(e.target.value)}
              className="rounded-lg border border-stone-300 px-3 py-1.5 font-mono text-sm"
            />
          </div>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-stone-900 p-4 font-mono text-xs text-emerald-300">{embedSnippet}</pre>
        </section>
      </main>
    </div>
  );
}
