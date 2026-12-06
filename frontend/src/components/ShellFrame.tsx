// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAuth } from "./AuthProvider";
import Header from "./Header";
import HelpWidget from "./HelpWidget";
import Sidebar from "./Sidebar";
import { canSee } from "@/lib/pages";

/** Khung trang sau đăng nhập: thanh bên (ngăn kéo ở điện thoại) + đầu trang + nội dung. */
export default function ShellFrame({ children }: { children: React.ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  const { user } = useAuth();
  const pathname = usePathname();
  const allowed = canSee(user, pathname);
  return (
    <div className="flex min-h-screen bg-canvas">
      <a href="#noi-dung" className="sr-only z-50 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Bỏ qua menu, đến nội dung chính
      </a>
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setNavOpen(true)} />
        <main id="noi-dung" tabIndex={-1} className="page-enter flex-1 px-4 py-3 outline-none md:px-5 md:py-4">
          {allowed ? (
            children
          ) : (
            <div className="mx-auto mt-10 max-w-md rounded-2xl border border-stone-200 bg-surface p-8 text-center">
              <p className="text-lg font-semibold text-stone-900">Trang này không thuộc vai trò của bạn</p>
              <p className="mt-2 text-sm text-stone-600">Tài khoản hiện tại chưa được cấp quyền truy cập mục này.</p>
              <Link href="/trace" className="mt-5 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
                Về trang chính
              </Link>
            </div>
          )}
        </main>
        <footer className="border-t border-stone-200 bg-white/60 px-4 pt-4 pb-16 text-center text-xs text-stone-500">
          <div className="mx-auto flex max-w-5xl flex-col items-center gap-1">
            <p className="text-stone-600">
              <span className="font-semibold text-stone-800">Làng Nghề Số</span>
              <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
              <span>Hỗ trợ lập hồ sơ OCOP và truy xuất nguồn gốc làng nghề</span>
            </p>
            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-stone-400">
              <span>Kết quả OCOP chính thức do cơ quan có thẩm quyền quyết định</span>
              <span aria-hidden="true">·</span>
              <Link href="/help" className="font-medium text-brand-700 hover:underline">
                Trợ giúp
              </Link>
              <span aria-hidden="true">·</span>
              <Link href="/gioi-thieu" className="font-medium text-brand-700 hover:underline">
                Giới thiệu
              </Link>
            </p>
          </div>
        </footer>
      </div>
      <HelpWidget />
    </div>
  );
}
