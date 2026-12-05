// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { useAuth } from "./AuthProvider";
import NotificationBell from "./NotificationBell";
import { initials, visibleRoles } from "@/lib/roles";

export default function Header({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth();
  const roles = visibleRoles(user.roles);
  return (
    <header className="flex items-center justify-between gap-3 border-b border-stone-200 bg-surface px-4 py-3 md:px-6">
      <div className="flex items-center gap-3">
        <button
          onClick={onMenu}
          aria-label="Mở menu"
          className="rounded-lg border border-stone-300 p-2 text-stone-600 hover:bg-stone-100 md:hidden"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </div>
      <div className="flex min-w-0 items-center gap-2.5">
        <Link href="/human" title="Tài khoản của tôi" className="flex min-w-0 items-center gap-3 rounded-lg px-1.5 py-0.5 hover:bg-stone-100">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800"
          >
            {initials(user.name)}
          </span>
          <div className="hidden min-w-0 text-right leading-tight sm:block">
            <p className="max-w-[12rem] truncate text-sm font-medium text-stone-800">{user.name}</p>
            <p className="max-w-[12rem] truncate text-xs text-stone-500">{roles.join(" · ") || user.email || user.username}</p>
          </div>
        </Link>
        <NotificationBell />
        <button
          onClick={logout}
          title="Đăng xuất"
          aria-label="Đăng xuất"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 active:scale-95"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
            <path d="M16 17l5-5-5-5" />
            <path d="M21 12H9" />
          </svg>
        </button>
      </div>
    </header>
  );
}
