// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useAuth } from "@/components/AuthProvider";
import { PageTitle } from "@/components/Card";
import AssistantPanel from "@/components/AssistantPanel";

/** Trợ lý AI phân vai theo quyền: Chủ thể sản xuất riêng, Quản trị/Cán bộ điều hành riêng. */
export default function AssistantPage() {
  const { user } = useAuth();
  const isOfficerOrAdmin = Boolean(
    user.permissions["overview.read"] ||
      user.permissions["audit.read"] ||
      user.permissions["application.review"] ||
      user.permissions["application.decide"],
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageTitle
        title={isOfficerOrAdmin ? "Trợ lý Quản trị & Điều hành" : "Trợ lý Chủ thể sản xuất"}
        desc={
          isOfficerOrAdmin
            ? "Tổng hợp hồ sơ quá hạn, đề xuất cảnh báo và dữ liệu vận hành trong phạm vi được phân quyền."
            : "Tra cứu hồ sơ OCOP của riêng bạn, trạng thái mẻ nung và hướng dẫn thủ tục kèm nguồn."
        }
      />
      <AssistantPanel />
    </div>
  );
}
