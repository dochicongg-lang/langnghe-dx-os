// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useRouter } from "next/navigation";
import { SkeletonShell } from "./Skeleton";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { config } from "@/lib/config";
import { getKeycloak, initKeycloak } from "@/lib/keycloak";
import Logo from "@/components/Logo";

export interface UserInfo {
  username: string;
  name: string;
  email: string;
  roles: string[];
  /** Mã HTX của người dùng (claim `coop`), rỗng nếu chưa thuộc HTX nào. */
  coop: string;
  /** Quyền hiệu lực do máy chủ tính từ config/access.json: { hành động: phạm vi }. Chỉ để ẩn/hiện giao diện; máy chủ luôn kiểm tra lại. */
  permissions: Record<string, string>;
  /** Trang nền tảng được thấy theo vai trò (process, data, intelligence); chỉ để ẩn/hiện giao diện. */
  pages: string[];
}

/** Lấy quyền hiệu lực của người dùng từ trace-api (/api/trace/me). Lỗi thì trả null (giao diện coi như chưa có quyền ghi). */
async function fetchMe(
  token: string | undefined,
): Promise<{
  coop?: string;
  permissions?: Record<string, string>;
  pages?: string[];
} | null> {
  try {
    const res = await fetch(`${config.apiBaseUrl}/api/trace/me`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

interface AuthState {
  user: UserInfo;
  logout: () => void;
  /** Gọi API qua APISIX, tự gắn Bearer token và làm mới token khi sắp hết hạn. */
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth phải nằm trong <AuthProvider>");
  return ctx;
}

export default function AuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const router = useRouter();

  useEffect(() => {
    // Vào thẳng trang gốc ("/") mà chưa đăng nhập: bắt đầu từ trang giới thiệu, bấm Đăng nhập mới sang trang đăng nhập.
    // Các đường dẫn khác (liên kết tới một hồ sơ, sản phẩm...) vẫn chuyển thẳng sang đăng nhập rồi quay lại đúng trang đó.
    const atRoot = window.location.pathname === "/";
    initKeycloak(atRoot ? "check-sso" : "login-required")
      .then(() => {
        const kc = getKeycloak();
        const t = kc.tokenParsed as Record<string, unknown> | undefined;
        if (!kc.authenticated || !t) {
          document.cookie = "dxos_session=; path=/; max-age=0; SameSite=Lax";
          if (atRoot) router.replace("/gioi-thieu");
          // Đến trang cần đăng nhập bằng điều hướng trong ứng dụng (ví dụ bấm Đăng nhập ở trang giới thiệu sau khi trang gốc đã kiểm tra phiên):
          // lần khởi tạo trước chỉ KIỂM TRA nên không tự chuyển sang đăng nhập; phải gọi đăng nhập tại đây, nếu không trang đứng ở "Đang xác thực".
          else void kc.login({ redirectUri: window.location.href });
          return;
        }
        // Đã đăng nhập: đánh dấu bằng cookie để lần sau vào "/" đi thẳng vào ứng dụng (máy chủ không phải chuyển sang trang giới thiệu)
        document.cookie = `dxos_session=1; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
        // Token hết hạn: thử làm mới ngầm; phiên Keycloak đã hết (nghỉ lâu, bị đăng xuất nơi khác) thì báo người dùng đăng nhập lại
        kc.onTokenExpired = () => {
          kc.updateToken(30).catch(() => setExpired(true));
        };
        kc.onAuthRefreshError = () => setExpired(true);
        const base: UserInfo = {
          username: String(t.preferred_username ?? ""),
          name: String(t.name ?? t.preferred_username ?? ""),
          email: String(t.email ?? ""),
          roles: ((t.policy as string[] | undefined) ?? []).slice(),
          coop: String(t.coop ?? ""),
          permissions: {},
          pages: [],
        };
        const cacheKey = `dxos.me.${base.username}.${base.roles.join(",")}`;
        let hydrated = false;
        try {
          const cached = sessionStorage.getItem(cacheKey);
          if (cached) {
            const me = JSON.parse(cached) as { coop?: string; permissions?: Record<string, string>; pages?: string[] };
            setUser({
              ...base,
              coop: me.coop ?? base.coop,
              permissions: me.permissions ?? {},
              pages: me.pages ?? [],
            });
            hydrated = true;
          }
        } catch {
          // ignore storage errors
        }
        return fetchMe(kc.token).then((me) => {
          if (me) {
            try {
              sessionStorage.setItem(cacheKey, JSON.stringify(me));
            } catch {
              // ignore storage errors
            }
          }
          if (!hydrated || me) {
            setUser({
              ...base,
              coop: me?.coop ?? base.coop,
              permissions: me?.permissions ?? {},
              pages: me?.pages ?? [],
            });
          }
        });
      })
      .catch((e) =>
        setError(
          e instanceof Error
            ? e.message
            : "Không kết nối được dịch vụ đăng nhập",
        ),
      );
  }, [router]);

  const logout = useCallback(() => {
    document.cookie = "dxos_session=; path=/; max-age=0; SameSite=Lax";
    getKeycloak().logout({ redirectUri: `${window.location.origin}/gioi-thieu` });
  }, []);

  const apiFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    const kc = getKeycloak();
    try {
      await kc.updateToken(30);
    } catch {
      setExpired(true);
      throw new Error("Phiên đăng nhập đã hết hạn");
    }
    const call = () => {
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${kc.token}`);
      return fetch(`${config.apiBaseUrl}${path}`, { ...init, headers });
    };
    const res = await call();
    if (res.status !== 403) return res;
    // 403 có thể do vai trò vừa đổi: Keycloak tính lại vai trò khi làm mới token. Ép làm mới một lần,
    // cập nhật vai trò hiển thị, rồi thử lại đúng một lần.
    try {
      await kc.updateToken(-1);
    } catch {
      return res;
    }
    const roles =
      ((kc.tokenParsed as Record<string, unknown> | undefined)?.policy as
        string[] | undefined) ?? [];
    const me = await fetchMe(kc.token);
    setUser((u) =>
      u
        ? {
            ...u,
            roles: roles.slice(),
            coop: me?.coop ?? u.coop,
            permissions: me?.permissions ?? u.permissions,
            pages: me?.pages ?? u.pages,
          }
        : u,
    );
    return call();
  }, []);

  const value = useMemo(
    () => (user ? { user, logout, apiFetch } : null),
    [user, logout, apiFetch],
  );

  if (error) {
    return (
      <Screen>
        <p className="text-lg font-semibold text-stone-900">
          Không thể kết nối hệ thống đăng nhập
        </p>
        <p className="mt-2 text-sm text-stone-600">
          Vui lòng thử lại sau ít phút hoặc liên hệ quản trị viên.
        </p>
        <details className="mt-3 text-left text-xs text-stone-500">
          <summary className="cursor-pointer text-center">
            Thông tin cho kỹ thuật viên
          </summary>
          <p className="mt-2 break-words">{error}</p>
          <p className="break-words">Dịch vụ đăng nhập: {config.keycloakUrl}</p>
        </details>
        <button
          onClick={() => window.location.reload()}
          className="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Thử lại
        </button>
      </Screen>
    );
  }
  if (expired) {
    return (
      <Screen>
        <p className="text-lg font-semibold text-stone-900">
          Phiên đăng nhập đã hết hạn
        </p>
        <p className="mt-2 text-sm text-stone-600">
          Vui lòng đăng nhập lại để tiếp tục. Dữ liệu chưa lưu có thể bị mất.
        </p>
        <button
          onClick={() => void getKeycloak().login()}
          className="mt-5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Đăng nhập lại
        </button>
      </Screen>
    );
  }
  if (!value) {
    return <SkeletonShell />;
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Màn hình giữa trang dùng cho trạng thái đang tải, lỗi, hết phiên. */
function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
        <Logo className="mx-auto mb-5 h-16 w-auto" />
        {children}
      </div>
    </div>
  );
}
