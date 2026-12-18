"use client";

export type ToastData = { id: number; title: string; body: string; meta?: string };

export default function Toast({ toast, onDismiss }: { toast: ToastData | null; onDismiss: () => void }) {
  if (!toast) return null;
  return (
    <div className="pt-safe pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-3">
      <button
        key={toast.id}
        onClick={onDismiss}
        className="animate-toast pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-2xl bg-navy/95 px-4 py-3 text-left text-white shadow-xl backdrop-blur"
      >
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky text-xs font-bold">
          SD
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{toast.title}</span>
          <span className="block text-sm text-white/85">{toast.body}</span>
          {toast.meta && <span className="mt-0.5 block text-[11px] text-sky">{toast.meta}</span>}
        </span>
      </button>
    </div>
  );
}
