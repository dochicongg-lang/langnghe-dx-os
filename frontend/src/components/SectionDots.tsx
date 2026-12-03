// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useEffect, useState } from "react";

const SECTIONS: { id: string; label: string }[] = [
  { id: "tra-cuu", label: "Tra cứu tem" },
  { id: "gia-tri", label: "Giá trị" },
  { id: "cach-hoat-dong", label: "Quy trình" },
  { id: "nghe", label: "Làng nghề" },
  { id: "danh-cho-ai", label: "Đối tượng" },
  { id: "cam-ket", label: "Cam kết" },
];

/** Dãy chấm điều hướng nhỏ gọn cố định bên trái trang Giới thiệu. */
export default function SectionDots() {
  const [active, setActive] = useState("tra-cuu");

  useEffect(() => {
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const current = SECTIONS.find((s) => seen.get(s.id))?.id;
        if (current) setActive(current);
      },
      { rootMargin: "-35% 0px -50% 0px" },
    );

    for (const s of SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const jumpTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setActive(id);
  };

  return (
    <nav
      aria-label="Mục lục trang giới thiệu"
      className="fixed left-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-center gap-2 rounded-full border border-stone-200/80 bg-white/85 px-1.5 py-2.5 shadow-sm backdrop-blur-sm xl:flex"
    >
      {SECTIONS.map((s) => {
        const on = active === s.id;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => jumpTo(s.id)}
            aria-label={`Lướt tới ${s.label}`}
            aria-current={on ? "true" : undefined}
            className="group relative flex h-3 w-3 items-center justify-center"
          >
            <span
              className={`block rounded-full transition-all duration-300 ${
                on
                  ? "h-3 w-1.5 bg-brand-600"
                  : "h-1.5 w-1.5 bg-stone-300 group-hover:scale-125 group-hover:bg-brand-400"
              }`}
            />
            <span className="pointer-events-none absolute left-5 whitespace-nowrap rounded-md bg-stone-900/90 px-2 py-0.5 text-[11px] font-medium text-white opacity-0 shadow-sm transition-all duration-200 -translate-x-1 group-hover:translate-x-0 group-hover:opacity-100">
              {s.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
