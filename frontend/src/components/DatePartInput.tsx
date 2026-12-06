// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useRef } from "react";

export interface DateParts {
  d: string;
  m: string;
  y: string;
}

export const EMPTY_DATE_PARTS: DateParts = { d: "", m: "", y: "" };

export function maxDaysInMonth(mo: number, y?: number): number {
  if (mo === 2) {
    if (y === undefined) return 29;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(mo) ? 30 : 31;
}

export function isoToParts(iso?: string): DateParts {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso ?? "").trim());
  return m ? { d: m[3], m: m[2], y: m[1] } : EMPTY_DATE_PARTS;
}

export function partsToIso(p: DateParts): string {
  if (p.d.length !== 2 || p.m.length !== 2 || p.y.length !== 4) return "";
  const d = Number(p.d);
  const m = Number(p.m);
  const y = Number(p.y);
  if (m < 1 || m > 12 || y < 2000 || y > 2100) return "";
  if (d < 1 || d > maxDaysInMonth(m, y)) return "";
  return `${p.y}-${p.m}-${p.d}`;
}

export default function DatePartInput({
  value,
  onChange,
  label,
  minIso,
  maxIso,
  name,
  className = "",
}: {
  value: DateParts;
  onChange: (next: DateParts) => void;
  label: string;
  minIso?: string;
  maxIso?: string;
  name?: string;
  className?: string;
}) {
  const mRef = useRef<HTMLInputElement>(null);
  const yRef = useRef<HTMLInputElement>(null);
  const dRef = useRef<HTMLInputElement>(null);

  function checkRange(next: DateParts): boolean {
    const iso = partsToIso(next);
    if (!iso) return true;
    if (minIso && iso < minIso) return false;
    if (maxIso && iso > maxIso) return false;
    return true;
  }

  function onDayChange(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    if (digits.length === 1 && !"0123".includes(digits)) return;
    if (digits.length === 2) {
      const d = Number(digits);
      const maxD = value.m.length === 2 ? maxDaysInMonth(Number(value.m), value.y.length === 4 ? Number(value.y) : undefined) : 31;
      if (d < 1 || d > maxD) return;
    }
    const next = { ...value, d: digits };
    if (!checkRange(next)) return;
    onChange(next);
    if (digits.length === 2) mRef.current?.focus();
  }

  function onMonthChange(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    if (digits.length === 1 && !"01".includes(digits)) return;
    if (digits.length === 2) {
      const m = Number(digits);
      if (m < 1 || m > 12) return;
      if (value.d.length === 2) {
        const maxD = maxDaysInMonth(m, value.y.length === 4 ? Number(value.y) : undefined);
        if (Number(value.d) > maxD) return;
      }
    }
    const next = { ...value, m: digits };
    if (!checkRange(next)) return;
    onChange(next);
    if (digits.length === 2) yRef.current?.focus();
  }

  function onYearChange(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 4);
    if (digits.length >= 1 && digits[0] !== "2") return;
    if (digits.length >= 2 && digits[1] !== "0") return;
    if (digits.length === 4 && value.d.length === 2 && value.m.length === 2) {
      const y = Number(digits);
      if (Number(value.d) > maxDaysInMonth(Number(value.m), y)) return;
    }
    const next = { ...value, y: digits };
    if (!checkRange(next)) return;
    onChange(next);
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={`inline-flex h-[38px] items-center rounded-lg border border-stone-300 bg-white px-2.5 text-xs text-stone-800 focus-within:border-brand-500 focus-within:ring-1 focus-within:ring-brand-500 ${className}`}
    >
      {name && <input type="hidden" name={name} value={partsToIso(value)} />}
      <input
        ref={dRef}
        type="text"
        inputMode="numeric"
        value={value.d}
        onChange={(e) => onDayChange(e.target.value)}
        placeholder="dd"
        aria-label={`${label} - ngày`}
        maxLength={2}
        className="w-6 border-0 bg-transparent p-0 text-center shadow-none outline-none ring-0 placeholder:text-stone-400"
      />
      <span aria-hidden="true" className="select-none px-0.5 text-stone-400">/</span>
      <input
        ref={mRef}
        type="text"
        inputMode="numeric"
        value={value.m}
        onChange={(e) => onMonthChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Backspace" && !value.m) dRef.current?.focus();
        }}
        placeholder="mm"
        aria-label={`${label} - tháng`}
        maxLength={2}
        className="w-7 border-0 bg-transparent p-0 text-center shadow-none outline-none ring-0 placeholder:text-stone-400"
      />
      <span aria-hidden="true" className="select-none px-0.5 text-stone-400">/</span>
      <input
        ref={yRef}
        type="text"
        inputMode="numeric"
        value={value.y}
        onChange={(e) => onYearChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Backspace" && !value.y) mRef.current?.focus();
        }}
        placeholder="yyyy"
        aria-label={`${label} - năm`}
        maxLength={4}
        className="w-10 border-0 bg-transparent p-0 text-center shadow-none outline-none ring-0 placeholder:text-stone-400"
      />
    </div>
  );
}
