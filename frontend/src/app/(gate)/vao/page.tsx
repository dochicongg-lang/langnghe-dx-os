// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import LoadingPlate from "@/components/LoadingPlate";
import Logo from "@/components/Logo";
import { getKeycloak, initKeycloak } from "@/lib/keycloak";

/** Cổng vào ứng dụng từ trang giới thiệu: chuyển thẳng sang trang đăng nhập Keycloak (không hiện khung skeleton sau đăng nhập). */
export default function EnterPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Nếu người dùng bấm nút Quay lại (Back) của trình duyệt và rơi về /vao, đưa thẳng về /gioi-thieu thay vì báo lỗi hoặc đẩy ngược đi.
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === "back_forward") {
      window.location.replace("/gioi-thieu");
      return;
    }
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.replace("/gioi-thieu");
    };
    window.addEventListener("pageshow", onPageShow);

    let active = true;
    initKeycloak("login-required")
      .then(() => {
        if (!active) return;
        const kc = getKeycloak();
        if (!kc.authenticated) {
          document.cookie = "dxos_session=; path=/; max-age=0; SameSite=Lax";
          void kc.login({ redirectUri: `${window.location.origin}/` });
          return;
        }
        document.cookie = `dxos_session=1; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
        router.replace("/");
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      active = false;
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [router]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <Logo className="mx-auto mb-5 h-16 w-auto" />
          <p className="text-lg font-semibold text-stone-900">
            Không thể kết nối hệ thống đăng nhập
          </p>
          <p className="mt-2 text-sm text-stone-600">
            Vui lòng thử lại sau ít phút hoặc liên hệ quản trị viên.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  return <LoadingPlate label="Đang chuyển sang trang đăng nhập…" />;
}
