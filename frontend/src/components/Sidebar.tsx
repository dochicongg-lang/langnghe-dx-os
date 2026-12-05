// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAuth } from "./AuthProvider";
import { canSee } from "@/lib/pages";
import { businessNav, helpNav, iconPath, platformNav, type NavItem } from "./nav";
import Logo from "@/components/Logo";

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const desc = typeof item.desc === "function" ? item.desc(user) : item.desc;
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const hasChildren = Boolean(item.children?.length);
  const [open, setOpen] = useState(active);

  return (
    <div>
      <div className="flex items-center gap-1">
        <Link
          href={item.href}
          onClick={() => {
            if (hasChildren) setOpen(true);
            onNavigate();
          }}
          aria-current={active ? "page" : undefined}
          className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-200 ${
            active ? "bg-brand-600 text-white shadow-sm" : "text-stone-300 hover:translate-x-0.5 hover:bg-stone-800 hover:text-white"
          }`}
        >
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
            <path d={iconPath(item.icon)} />
          </svg>
          <span className="min-w-0">
            <span className="block truncate font-display text-[15px] font-bold tracking-[0.04em]">{item.title}</span>
            {desc && <span className={`block truncate text-xs ${active ? "text-brand-100" : "text-stone-400"}`}>{desc}</span>}
          </span>
        </Link>
        {hasChildren && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={`Mở rộng ${item.title}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-800 hover:text-white"
          >
            <svg
              viewBox="0 0 20 20"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            >
              <path d="M5 7.5l5 5 5-5" />
            </svg>
          </button>
        )}
      </div>
      {hasChildren && open && (
        <ul className="ml-6 mt-1 space-y-0.5 border-l border-stone-700/80 pl-3.5">
          {item.children!.map((sub) => (
            <li key={sub.href}>
              <Link
                href={sub.href}
                onClick={onNavigate}
                className="block rounded-md px-2.5 py-1.5 font-display text-[13px] font-semibold tracking-[0.04em] text-stone-400 transition hover:bg-stone-800/80 hover:text-white"
              >
                {sub.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Thanh bên: cố định ở màn hình rộng, dạng ngăn kéo ở điện thoại (open/onClose do khung trang điều khiển). */
export default function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const business = businessNav.filter((i) => canSee(user, i.href));
  const platform = platformNav.filter((i) => canSee(user, i.href));
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-stone-900/50 backdrop-blur-[1px] transition-opacity md:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col bg-stone-900 text-stone-300 transition-transform duration-200 md:sticky md:top-0 md:h-screen md:self-start md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Link href="/trace" onClick={onClose} className="flex items-center gap-3 border-b border-stone-800 px-5 py-3.5 transition-colors hover:bg-stone-800/60">
          <Logo className="h-9 w-auto shrink-0 brightness-0 invert" />
          <span className="min-w-0 leading-tight">
            <span className="block font-display text-lg font-bold tracking-[0.03em] text-white">Làng Nghề Số</span>
            <span className="block text-[11px] text-stone-400">Cổng dịch vụ làng nghề</span>
          </span>
        </Link>
        <nav className="no-scrollbar flex flex-1 flex-col overflow-y-auto p-3" aria-label="Điều hướng chính">
          <div className="space-y-0.5">
            {business.map((i) => (
              <NavLink key={i.href} item={i} onNavigate={onClose} />
            ))}
            {platform.length > 0 && <p className="px-3 pb-1 pt-3.5 text-[11px] font-medium uppercase tracking-wider text-stone-400">Quản trị hệ thống</p>}
            {platform.map((i) => (
              <NavLink key={i.href} item={i} onNavigate={onClose} />
            ))}
          </div>
          <div className="mt-auto border-t border-stone-800/80 pt-2.5">
            <NavLink item={helpNav} onNavigate={onClose} />
          </div>
        </nav>
      </aside>
    </>
  );
}
