// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ContactList from "./ContactList";
import FloatingAssistantChat from "./FloatingAssistantChat";
import Photo from "./Photo";
import { contactChannels } from "@/lib/contact";

type Panel = "ai" | "help" | "contact" | null;

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

/** Hai nút nổi xếp dọc ở góc dưới bên phải (không khung viền bọc ngoài): nhấn giữ kéo thả để di chuyển, bấm nhẹ để mở hộp thoại sang trái. */
export default function HelpWidget() {
  const [panel, setPanel] = useState<Panel>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragState = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const hasContact = contactChannels().length > 0;

  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPanel(null);
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setPanel(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [panel]);

  const onDockDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    suppressClick.current = false;
    dragState.current = { startX: e.clientX, startY: e.clientY, origX: offset.x, origY: offset.y, moved: false };
  };

  const onDockMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) < 5) return;
    if (!st.moved) {
      st.moved = true;
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const maxLeft = -(window.innerWidth - 140);
    const maxTop = -(window.innerHeight - 120);
    setOffset({
      x: Math.min(8, Math.max(maxLeft, st.origX + dx)),
      y: Math.min(8, Math.max(maxTop, st.origY + dy)),
    });
  };

  const onDockUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragState.current?.moved) {
      suppressClick.current = true;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setTimeout(() => {
        suppressClick.current = false;
      }, 120);
    }
    dragState.current = null;
    setDragging(false);
  };

  const toggle = (p: Exclude<Panel, null>) => {
    if (suppressClick.current) return;
    setPanel((cur) => (cur === p ? null : p));
  };

  const rows = [
    { href: "/help", title: "Hướng dẫn sử dụng", sub: "Xem hướng dẫn lập hồ sơ và quét mã QR." },
    { href: "/tro-ly", title: "Hỏi trợ lý AI", sub: "Giải đáp nhanh về hạng sao, giấy tờ và tiến độ." },
    { href: "/help#lien-he", title: "Liên hệ hỗ trợ", sub: "Liên hệ cán bộ hợp tác xã hoặc quản trị viên." },
  ];

  const close = (
    <button onClick={() => setPanel(null)} aria-label="Đóng cửa sổ" className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-stone-600 shadow hover:bg-white">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
  const panelCls = "pop-in w-[min(23.5rem,calc(100vw-8.5rem))] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xl";
  const btnCls = "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold shadow-lg active:scale-95";

  return (
    <div
      ref={box}
      style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
      className={`fixed bottom-4 right-4 z-40 flex flex-row-reverse items-end gap-2.5 ${dragging ? "select-none" : "transition-transform duration-150"}`}
    >
      <div
        onPointerDown={onDockDown}
        onPointerMove={onDockMove}
        onPointerUp={onDockUp}
        onPointerCancel={onDockUp}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className={`flex touch-none flex-col items-end gap-2 ${dragging ? "cursor-grabbing" : ""}`}
      >
        <button
          onClick={() => toggle("ai")}
          aria-expanded={panel === "ai"}
          aria-controls="ai-assistant-widget"
          title="Bấm để mở · Nhấn giữ để kéo thả"
          className={`${btnCls} ${panel === "ai" ? "bg-stone-800 text-white" : "bg-white text-brand-800 ring-1 ring-brand-200 hover:bg-brand-50"}`}
        >
          <Icon d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
          <span>{panel === "ai" ? "Đóng AI" : "Trợ lý AI"}</span>
        </button>
        {hasContact && (
          <button
            onClick={() => toggle("contact")}
            aria-expanded={panel === "contact"}
            aria-controls="contact-widget"
            title="Bấm để mở · Nhấn giữ để kéo thả"
            className={`${btnCls} ${panel === "contact" ? "bg-stone-800 text-white" : "bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50"}`}
          >
            <Icon d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A15 15 0 013 6a2 2 0 012-2z" />
            <span>{panel === "contact" ? "Đóng" : "Liên hệ"}</span>
          </button>
        )}
        <button
          onClick={() => toggle("help")}
          aria-expanded={panel === "help"}
          aria-controls="help-widget"
          title="Bấm để mở · Nhấn giữ để kéo thả"
          className={`${btnCls} ${panel === "help" ? "bg-stone-800 text-white" : "bg-brand-600 text-white hover:bg-brand-700"}`}
        >
          <Icon d="M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01" />
          <span>{panel === "help" ? "Đóng" : "Hỗ trợ"}</span>
        </button>
      </div>

      <FloatingAssistantChat open={panel === "ai"} onClose={() => setPanel(null)} />
      {panel === "help" && (
        <section id="help-widget" role="dialog" aria-label="Trợ giúp" className={panelCls}>
          <div className="relative">
            <Photo src="/illustrations/support.svg" className="h-24 w-full object-cover object-top" />
            {close}
          </div>
          <div className="p-4">
            <h2 className="text-base font-semibold text-stone-900">Bạn cần giúp gì?</h2>
            <ul className="mt-2 divide-y divide-stone-100">
              {rows.map((r) => (
                <li key={r.title}>
                  <Link href={r.href} onClick={() => setPanel(null)} className="flex items-center justify-between gap-3 py-2 hover:bg-stone-50">
                    <span>
                      <span className="block text-sm font-medium text-stone-800">{r.title}</span>
                      <span className="block text-xs text-stone-500">{r.sub}</span>
                    </span>
                    <span aria-hidden="true" className="text-stone-400">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
      {panel === "contact" && (
        <section id="contact-widget" role="dialog" aria-label="Liên hệ" className={panelCls}>
          <div className="relative border-b border-stone-100 bg-brand-50 px-4 py-3.5">
            <h2 className="pr-8 text-base font-semibold text-stone-900">Liên hệ với chúng tôi</h2>
            <p className="text-xs text-stone-600">Chọn cách thuận tiện nhất cho bạn</p>
            {close}
          </div>
          <div className="p-4">
            <ContactList />
          </div>
        </section>
      )}
    </div>
  );
}
