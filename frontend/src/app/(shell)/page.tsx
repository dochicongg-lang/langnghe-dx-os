// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { SkeletonList } from "@/components/Skeleton";

/** Trang gốc sau đăng nhập: chuyển thẳng sang Sản phẩm (/trace). */
export default function HomeRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/trace");
  }, [router]);
  return <SkeletonList />;
}
