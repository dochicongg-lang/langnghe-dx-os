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
        title={isOfficerOrAdmin ? "Trợ lý điều hành" : "Trợ lý xưởng nghề"}
      />
      <AssistantPanel />
    </div>
  );
}
