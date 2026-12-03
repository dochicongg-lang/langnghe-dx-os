// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors

/** Khung xương tải dữ liệu: giữ bố cục ổn định khi chờ API trả về. */
export function SkeletonLine({ className = "h-4 w-full" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton-shimmer rounded ${className}`} />;
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Đang tải dữ liệu" className="divide-y divide-stone-100">
      <span className="sr-only">Đang tải dữ liệu…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 py-3">
          <div aria-hidden="true" className="skeleton-shimmer h-14 w-20 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonLine className="h-4 w-2/5" />
            <SkeletonLine className="h-3 w-3/5" />
          </div>
          <SkeletonLine className="h-5 w-20 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonGrid({ cards = 6 }: { cards?: number }) {
  return (
    <div role="status" aria-label="Đang tải danh sách" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <span className="sr-only">Đang tải dữ liệu…</span>
      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-stone-200 bg-[#fdfcfb]">
          <div aria-hidden="true" className="skeleton-shimmer h-36 w-full" />
          <div className="space-y-2 p-4">
            <SkeletonLine className="h-4 w-3/4" />
            <SkeletonLine className="h-3 w-1/3" />
            <SkeletonLine className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-label="Đang tải bảng dữ liệu" className="space-y-3 py-2">
      <span className="sr-only">Đang tải dữ liệu…</span>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: cols }).map((_, c) => (
          <SkeletonLine key={c} className="h-3 w-2/3" />
        ))}
      </div>
      <div className="divide-y divide-stone-100">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="grid gap-3 py-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols }).map((_, c) => (
              <SkeletonLine key={c} className="h-3.5 w-4/5" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonDetail() {
  return (
    <div role="status" aria-label="Đang tải chi tiết" className="space-y-4 py-2">
      <span className="sr-only">Đang tải dữ liệu…</span>
      <SkeletonLine className="h-7 w-1/3" />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-2">
          <SkeletonLine className="h-3 w-1/3" />
          <SkeletonLine className="h-5 w-2/3" />
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-2">
          <SkeletonLine className="h-3 w-1/3" />
          <SkeletonLine className="h-5 w-2/3" />
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-2">
          <SkeletonLine className="h-3 w-1/3" />
          <SkeletonLine className="h-5 w-2/3" />
        </div>
      </div>
      <div className="rounded-xl border border-stone-200 bg-white p-5">
        <SkeletonList rows={4} />
      </div>
    </div>
  );
}

export function SkeletonShell() {
  return (
    <div role="status" aria-label="Đang tải không gian làm việc" className="flex min-h-screen bg-canvas">
      <span className="sr-only">Đang tải không gian làm việc…</span>
      <aside className="hidden w-64 shrink-0 bg-stone-900 p-5 md:block">
        <div className="flex items-center gap-3 border-b border-stone-800 pb-5">
          <div className="h-10 w-10 animate-pulse rounded-lg bg-stone-700" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-24 animate-pulse rounded bg-stone-700" />
            <div className="h-2.5 w-28 animate-pulse rounded bg-stone-800" />
          </div>
        </div>
        <div className="mt-6 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-stone-800/80" />
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-stone-200 bg-white px-6">
          <SkeletonLine className="h-4 w-40" />
          <SkeletonLine className="h-8 w-28 rounded-full" />
        </header>
        <main className="flex-1 p-6">
          <SkeletonDetail />
        </main>
      </div>
    </div>
  );
}
