// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
import Link from "next/link";
import LoginButton from "@/components/LoginButton";
import Logo from "@/components/Logo";

type PublicRoute = "gioi-thieu" | "danh-ba" | "tra-cuu-ho-so" | "sandbox";

const NAV_ITEMS: { key: PublicRoute; href: string; label: string }[] = [
  { key: "gioi-thieu", href: "/gioi-thieu", label: "Giới thiệu" },
  { key: "danh-ba", href: "/danh-ba", label: "Danh bạ" },
  { key: "tra-cuu-ho-so", href: "/tra-cuu-ho-so", label: "Tra cứu OCOP" },
];

/** Thanh đầu trang dùng chung cho các trang công khai để giữ bố cục, phông chữ và vị trí nút đồng nhất. */
export default function PublicHeader({ active }: { active: PublicRoute }) {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/gioi-thieu" className="flex shrink-0 items-center">
          <Logo className="h-10 w-auto" />
        </Link>

        <nav aria-label="Điều hướng công khai" className="hidden h-full items-stretch md:flex">
          {NAV_ITEMS.map((item) => {
            const isActive = item.key === active;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`group relative flex items-center whitespace-nowrap px-4 font-display text-[15px] font-bold uppercase tracking-[0.07em] transition-colors duration-200 ${
                  isActive ? "text-brand-700" : "text-stone-600 hover:text-stone-900"
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0 left-3 right-3 h-0.5 origin-center rounded-full transition-all duration-300 ease-out ${
                    isActive
                      ? "scale-x-100 bg-brand-600 opacity-100"
                      : "scale-x-0 bg-stone-900 opacity-0 group-hover:scale-x-100 group-hover:opacity-100"
                  }`}
                />
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center">
          <LoginButton className="inline-flex h-9 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-brand-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-70">
            Đăng nhập
          </LoginButton>
        </div>
      </div>

      <nav aria-label="Điều hướng di động" className="flex items-center justify-center gap-4 border-t border-stone-100 px-4 py-2 md:hidden">
        {NAV_ITEMS.map((item) => {
          const isActive = item.key === active;
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`whitespace-nowrap font-display text-xs font-bold uppercase tracking-[0.06em] ${
                isActive ? "text-brand-700 underline decoration-2 underline-offset-4" : "text-stone-600"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
