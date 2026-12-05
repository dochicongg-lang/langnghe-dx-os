// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getKeycloak, initKeycloak } from "@/lib/keycloak";

/** Nút đăng nhập trực tiếp: chuyển thẳng tới trang đăng nhập Keycloak mà không đẩy /vao vào lịch sử trình duyệt. */
export default function LoginButton({
  className,
  children = "Đăng nhập",
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleClick() {
    if (pending) return;
    setPending(true);
    try {
      const enterUrl = `${window.location.origin}/vao`;
      await initKeycloak("login-required", enterUrl);
      const kc = getKeycloak();
      if (kc.authenticated) {
        document.cookie = `dxos_session=1; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
        window.location.assign("/");
        return;
      }
      document.cookie = "dxos_session=; path=/; max-age=0; SameSite=Lax";
      await kc.login({ redirectUri: enterUrl });
    } catch {
      router.push("/vao");
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={pending}
      className={className}
    >
      {children}
    </button>
  );
}
