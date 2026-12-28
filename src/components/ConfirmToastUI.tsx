"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastTone = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: "primary" | "warning" | "danger";
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (accepted: boolean) => void;
}

const TOAST_STYLES: Record<ToastTone, { box: string; icon: React.ReactNode }> = {
  success: {
    box: "bg-[#07261f] border-emerald-400/60 text-emerald-100",
    icon: <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />,
  },
  error: {
    box: "bg-[#2a0c18] border-rose-400/60 text-rose-100",
    icon: <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />,
  },
  warning: {
    box: "bg-[#2b1f06] border-amber-400/60 text-amber-100",
    icon: <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />,
  },
  info: {
    box: "bg-[#071638] border-sky-400/60 text-sky-100",
    icon: <Info className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />,
  },
};

export function useConfirmToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = "info", durationMs = 7000) => {
      const id = nextIdRef.current++;
      setToasts((prev) => [...prev.slice(-4), { id, message, tone }]);
      if (durationMs > 0) {
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((item) => item.id !== id));
        }, durationMs);
        timersRef.current.set(id, timer);
      }
    },
    []
  );

  const requestConfirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setPendingConfirm((prev) => {
        if (prev) prev.resolve(false);
        return { ...options, resolve };
      });
    });
  }, []);

  const handleConfirmChoice = useCallback((accepted: boolean) => {
    setPendingConfirm((prev) => {
      if (prev) prev.resolve(accepted);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!pendingConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleConfirmChoice(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingConfirm, handleConfirmChoice]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const confirmBtnClass =
    pendingConfirm?.tone === "danger"
      ? "bg-rose-600 hover:bg-rose-500 text-white"
      : pendingConfirm?.tone === "warning"
      ? "bg-amber-500 hover:bg-amber-400 text-[#05112b]"
      : "bg-[#ffd000] hover:bg-[#eab308] text-[#05112b]";

  const feedbackUI = (
    <>
      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-[120] flex flex-col gap-2 w-[min(92vw,420px)] pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((toast) => {
            const st = TOAST_STYLES[toast.tone];
            return (
              <div
                key={toast.id}
                role="status"
                className={`pointer-events-auto rounded-xl border px-3.5 py-3 shadow-2xl flex items-start gap-2.5 text-xs leading-relaxed ${st.box}`}
              >
                {st.icon}
                <div className="flex-1 whitespace-pre-line break-words">{toast.message}</div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-slate-300 hover:text-white shrink-0 p-0.5"
                  aria-label="ปิดการแจ้งเตือน"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => handleConfirmChoice(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#071638] border border-[#2a4f9e] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#1d3a78] bg-[#0a1d45] flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#ffd000] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {pendingConfirm.title || "ยืนยันการดำเนินการ"}
              </h3>
              <button
                type="button"
                onClick={() => handleConfirmChoice(false)}
                className="text-slate-300 hover:text-white p-1"
                aria-label="ปิด"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 max-h-[60vh] overflow-y-auto text-xs sm:text-sm text-slate-100 whitespace-pre-line leading-relaxed">
              {pendingConfirm.message}
            </div>
            <div className="px-5 py-3 border-t border-[#1d3a78] bg-[#05112b] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => handleConfirmChoice(false)}
                className="px-4 py-2 rounded-lg bg-[#0f2454] hover:bg-[#1a3470] text-slate-200 text-xs font-semibold"
              >
                {pendingConfirm.cancelText || "ยกเลิก"}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmChoice(true)}
                className={`px-4 py-2 rounded-lg text-xs font-bold shadow ${confirmBtnClass}`}
              >
                {pendingConfirm.confirmText || "ยืนยัน"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  return { pushToast, requestConfirm, feedbackUI };
}
