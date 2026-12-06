// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useEffect, useRef, useState } from "react";

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

/**
 * Nút mở camera trình duyệt quét mã QR thuần Web API (BarcodeDetector + getUserMedia).
 * Tự động giải phóng camera khi bắt được mã hoặc khi người dùng đóng khung quét.
 */
export default function QrScannerButton({
  label = "Quét QR bằng camera",
  onScan,
}: {
  label?: string;
  onScan: (rawValue: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia || !Detector) {
      const t = setTimeout(() => {
        if (active) setErr("Trình duyệt hiện tại chưa hỗ trợ BarcodeDetector hoặc camera. Hãy tải tệp XML/CSV hoặc nhập/dán mã thủ công.");
      }, 0);
      return () => {
        active = false;
        clearTimeout(t);
      };
    }

    const detector = new Detector({ formats: ["qr_code"] });

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then(async (s) => {
        if (!active) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          await videoRef.current.play().catch(() => {});
        }
        const scanTick = async () => {
          if (!active || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const codes = await detector.detect(videoRef.current);
              const val = codes.find((c) => c.rawValue)?.rawValue?.trim();
              if (val) {
                active = false;
                s.getTracks().forEach((tr) => tr.stop());
                setOpen(false);
                onScanRef.current(val);
                return;
              }
            }
          } catch {
            /* bỏ qua khung hình chưa lấy nét */
          }
          if (active) timerId = window.setTimeout(() => void scanTick(), 280);
        };
        timerId = window.setTimeout(() => void scanTick(), 300);
      })
      .catch(() => {
        if (active) setErr("Không mở được camera (hãy cấp quyền camera hoặc dùng cách tải tệp/chọn danh sách).");
      });

    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErr(null);
          setOpen(true);
        }}
        className="inline-flex h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-50"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 7V4h3M17 4h3v3M4 17v3h3M17 20h3v-3M7 12h10" />
        </svg>
        <span>{label}</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/70 p-4" role="dialog" aria-modal="true" aria-label={label}>
          <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-4 shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-stone-900">{label}</p>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100">
                Đóng
              </button>
            </div>
            {err ? (
              <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{err}</p>
            ) : (
              <div className="overflow-hidden rounded-xl bg-stone-950">
                <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
              </div>
            )}
            <p className="text-xs text-stone-500">Đưa mã QR vào giữa khung hình; hệ thống sẽ tự nhận diện và đóng camera ngay.</p>
          </div>
        </div>
      )}
    </>
  );
}
