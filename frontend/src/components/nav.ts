// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
// Mục điều hướng, đặt tên theo VIỆC người dùng làm (không dùng thuật ngữ kỹ thuật).
// "main" là việc hằng ngày; "more" là phần quản lý/nền tảng (H-P-D-I) chỉ hiện với vai trò được phép.
export type IconName = "gauge" | "home" | "box" | "file" | "wallet" | "user" | "flow" | "database" | "chart" | "help" | "layers";

/** Quyền hiệu lực của người dùng ({ hành động: phạm vi }), để chú thích đổi theo việc người đó làm. */
export type NavUser = { permissions: Record<string, string> };

export interface NavSubItem {
  href: string;
  title: string;
}

export interface NavItem {
  href: string;
  icon: IconName;
  title: string;
  /** Chú thích ngắn dưới tên mục (dưới 6 từ); có thể đổi theo người dùng; bỏ trống thì không hiện. */
  desc?: string | ((user: NavUser) => string);
  children?: NavSubItem[];
}

export const homeNav: NavItem = { href: "/", icon: "home", title: "Tổng quan" };

export const businessNav: NavItem[] = [
  { href: "/trace", icon: "box", title: "Sản phẩm" },
  { href: "/ocop", icon: "file", title: "Hồ sơ OCOP" },
  { href: "/thu-nhap", icon: "wallet", title: "Sổ thu chi" },
];

export const helpNav: NavItem = { href: "/help", icon: "help", title: "Hỗ trợ" };

export const platformNav: NavItem[] = [
  { href: "/nen-tang", icon: "layers", title: "Kiến trúc" },
  { href: "/thanh-vien", icon: "user", title: "Thành viên" },
  { href: "/process", icon: "flow", title: "Quy trình" },
  {
    href: "/data",
    icon: "database",
    title: "Dữ liệu",
    children: [
      { href: "/data#tiers", title: "Kho lưu trữ" },
      { href: "/data#luu-tru", title: "Lưu hồ sơ cũ" },
      { href: "/data#lakehouse", title: "Tổng hợp số liệu" },
    ],
  },
  {
    href: "/intelligence",
    icon: "chart",
    title: "Giám sát",
    children: [
      { href: "/intelligence#cam-bien", title: "Theo dõi lò nung" },
      { href: "/intelligence#xu-huong", title: "Xu hướng thị trường" },
      { href: "/intelligence#de-xuat", title: "Cảnh báo cần xử lý" },
    ],
  },
];

const PATHS: Record<IconName, string> = {
  gauge: "M4 18a8 8 0 1116 0M12 18l4-6M7 12l.5.5M12 8v1M17 12l-.5.5",
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  box: "M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8",
  file: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  wallet: "M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zM16 12h5M18 12h.01",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  flow: "M5 4h5v5H5zM14 15h5v5h-5zM7.5 9v3a3 3 0 003 3H14",
  database: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5",
  help: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01",
};

export function iconPath(name: IconName): string {
  return PATHS[name];
}
