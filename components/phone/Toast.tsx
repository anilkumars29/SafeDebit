"use client";

export type ToastData = { id: number | string; title: string; body: string; meta?: string; tone?: "info" | "success" };

export default function Toast({ toast, onDismiss }: { toast: ToastData | null; onDismiss: () => void }) {
  if (!toast) return null;
  const success = toast.tone === "success";
  return (
    <div className="pt-safe pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-3">
      <button
        key={toast.id}
        onClick={onDismiss}
        className={`animate-toast pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-2xl px-4 py-3 text-left text-white shadow-xl backdrop-blur ${success ? "bg-emerald-600/95" : "bg-navy/95"}`}
      >
        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${success ? "bg-white text-emerald-700" : "bg-sky"}`}>{success ? "✓" : "SD"}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{toast.title}</span>
          <span className="block text-sm text-white/85">{toast.body}</span>
          {toast.meta && <span className={`mt-0.5 block text-[11px] ${success ? "text-emerald-100" : "text-sky"}`}>{toast.meta}</span>}
        </span>
      </button>
    </div>
  );
}
