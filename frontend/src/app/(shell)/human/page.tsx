// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { PageTitle } from "@/components/Card";
import { useAuth } from "@/components/AuthProvider";
import { groupedAbilities, roleDescriptions } from "@/lib/labels";
import { roleLabels } from "@/lib/roles";

export default function HumanPage() {
  const { user } = useAuth();
  const rows: [string, string][] = [
    ["Tên đăng nhập", user.username],
    ["Họ và tên", user.name],
    ["Email", user.email || "Chưa cập nhật"],
    ["Đơn vị / Hợp tác xã", user.coop || "Chưa thuộc hợp tác xã"],
  ];
  // mỗi vai trò hiện một lần dù có nhiều tên kỹ thuật cùng nhãn (admin và editor)
  const roleCards = [...new Map(user.roles.filter((r) => roleLabels[r]).map((r) => [roleLabels[r], r])).entries()];
  const abilities = groupedAbilities(user.permissions);

  return (
    <div className="space-y-4">
      <PageTitle title="Tài khoản của tôi" />

      <section aria-labelledby="acc-info">
        <h2 id="acc-info" className="mb-3 text-xl font-bold text-stone-900">Thông tin chung</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="flex h-full flex-col rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h3 className="text-base font-semibold text-stone-900">Hồ sơ cá nhân</h3>
            <dl className="mt-3 divide-y divide-stone-100 text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-stone-500">{k}</dt>
                  <dd className="text-right font-medium text-stone-800">{v}</dd>
                </div>
              ))}
            </dl>
          </article>

          <article className="flex h-full flex-col rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h3 className="text-base font-semibold text-stone-900">Vai trò hiện tại</h3>
            {roleCards.length ? (
              <ul className="mt-3 space-y-3">
                {roleCards.map(([label, key]) => (
                  <li key={label} className="rounded-lg bg-brand-50 p-3.5">
                    <p className="text-sm font-semibold text-brand-800">{label}</p>
                    <p className="mt-1 text-sm leading-relaxed text-stone-700 [text-wrap:balance]">{roleDescriptions[key]}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-stone-600 [text-wrap:balance]">
                Tài khoản hiện chưa được giao vai trò nào. Bạn vui lòng liên hệ cán bộ hợp tác xã hoặc quản trị viên để được cấp quyền.
              </p>
            )}
          </article>
        </div>
      </section>

      <section aria-labelledby="acc-perm">
        <h2 id="acc-perm" className="mb-3 text-xl font-bold text-stone-900">Quyền sử dụng theo nhóm việc</h2>
        {abilities.length ? (
          <div className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white shadow-sm">
            {abilities.map((g, idx) => (
              <details key={g.title} className="group p-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-stone-800">
                  <span className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
                      {idx + 1}
                    </span>
                    <span>{g.title}</span>
                  </span>
                  <span aria-hidden="true" className="text-stone-400 transition group-open:rotate-90">›</span>
                </summary>
                <ul className="mt-3 space-y-2 pl-10 text-sm leading-relaxed text-stone-600">
                  {g.items.map((i) => (
                    <li key={i.text} className="flex items-start gap-2 [text-wrap:balance]">
                      <span aria-hidden="true" className="mt-0.5 text-emerald-600">✓</span>
                      <span>
                        {i.text} <span className="text-stone-400">· {i.scope}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-stone-200 bg-white p-5 text-sm text-stone-600 shadow-sm">
            Tài khoản hiện chưa được cấp chức năng nào trong hệ thống.
          </div>
        )}
      </section>
    </div>
  );
}
