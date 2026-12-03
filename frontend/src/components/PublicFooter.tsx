// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors

/** Chân trang dùng chung cho các trang công khai, gọn gàng và không trùng lặp nút điều hướng. */
export default function PublicFooter() {
  return (
    <footer className="border-t border-stone-200 bg-white px-4 py-6 text-xs text-stone-500">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <p>Làng Nghề Số · Hệ thống truy xuất nguồn gốc và hồ sơ OCOP cho làng nghề Việt.</p>
        <p className="text-stone-400">Chuẩn mở TCVN 13274 · Apache-2.0</p>
      </div>
    </footer>
  );
}
