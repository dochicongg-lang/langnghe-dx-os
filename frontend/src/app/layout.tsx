// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
import AutoTitle from "@/components/AutoTitle";
import type { Metadata } from "next";
import { Be_Vietnam_Pro, Cormorant_Garamond, Geist_Mono } from "next/font/google";
import "./globals.css";

// Cormorant Garamond: phông tiêu đề (h1-h3, viết hoa); Be Vietnam Pro: phông nội dung, menu phụ, nút, bảng (tối ưu dấu tiếng Việt ở cỡ nhỏ); Geist Mono cho mã, khóa, số quyết định.
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin", "vietnamese"],
  weight: ["600", "700"],
});

const beVietnam = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Làng Nghề Số",
  description: "Cổng dịch vụ làng nghề: truy xuất nguồn gốc và hồ sơ OCOP",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={`${cormorant.variable} ${beVietnam.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {children}
        <AutoTitle />
      </body>
    </html>
  );
}
