// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import SearchInput from "./SearchInput";

/** Ô nhập mã in trên tem hoặc dưới mã QR; kiểm tra tồn tại trước khi chuyển trang để không đẩy sang /verify khi sai mã. */
export default function CodeLookup({ dark = false }: { dark?: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) {
      setError("Vui lòng nhập mã tem sản phẩm.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/trace/${encodeURIComponent(c)}`);
      if (!res.ok) {
        setError("Không tìm thấy sản phẩm với mã tem này. Vui lòng kiểm tra lại.");
        return;
      }
      router.push(`/verify/${encodeURIComponent(c)}`);
    } catch {
      setError("Không thể kiểm tra mã tem lúc này. Vui lòng thử lại.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="w-full max-w-xl">
      <form role="search" onSubmit={(e) => void handleSubmit(e)} className="flex w-full gap-2">
        <SearchInput
          value={code}
          onChange={(val) => {
            setCode(val);
            if (error) setError(null);
          }}
          ariaLabel="Mã sản phẩm"
          placeholder="Nhập mã tem..."
          className="min-w-0 flex-1"
          inputClassName="rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm text-stone-900 placeholder:text-stone-400"
        />
        <button
          disabled={pending}
          className={`rounded-lg px-5 py-3 text-sm font-semibold text-white disabled:opacity-70 ${dark ? "bg-brand-900 hover:bg-stone-900" : "bg-brand-600 hover:bg-brand-700"}`}
        >
          {pending ? "Đang tìm..." : "Tra cứu"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
