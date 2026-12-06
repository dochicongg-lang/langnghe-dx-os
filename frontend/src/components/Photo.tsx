// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef } from "react";

function applyFallbackOrHide(el: HTMLImageElement, fallbackSrc: string | undefined, hideFigure: boolean) {
  if (fallbackSrc && el.dataset.fallbackUsed !== "1") {
    el.dataset.fallbackUsed = "1";
    el.src = fallbackSrc;
    return;
  }
  if (hideFigure) el.closest("figure")?.setAttribute("hidden", "");
  else el.style.display = "none";
}

/** Ảnh trang trí: thiếu tệp ảnh (ảnh không đi kèm kho mã) thì tự chuyển sang ảnh minh họa dự phòng hoặc tự ẩn. */
export default function Photo({
  src,
  fallbackSrc,
  alt = "",
  className = "",
  hideFigure = false,
  eager = false,
}: {
  src: string;
  fallbackSrc?: string;
  alt?: string;
  className?: string;
  hideFigure?: boolean;
  eager?: boolean;
}) {
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const el = imgRef.current;
    if (!el) return;
    delete el.dataset.fallbackUsed;
    el.style.display = "";
    if (el.complete && el.naturalWidth === 0) {
      applyFallbackOrHide(el, fallbackSrc, hideFigure);
    }
  }, [src, fallbackSrc, hideFigure]);

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      loading={eager ? "eager" : "lazy"}
      onError={(e) => applyFallbackOrHide(e.currentTarget, fallbackSrc, hideFigure)}
      className={className}
    />
  );
}
