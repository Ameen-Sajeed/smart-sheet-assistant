import { ReactNode } from "react";

import { Button } from "@/components/ui/button";

export function Toast({ message, tone = "success", onDismiss }: { message: string; tone?: "success" | "error"; onDismiss: () => void }) {
  const colors = tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900";
  return <div className={`fixed bottom-5 right-5 z-30 flex max-w-sm items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${colors}`} role="status"><span>{message}</span><button aria-label="Dismiss notification" className="font-semibold opacity-70 hover:opacity-100" onClick={onDismiss} type="button">×</button></div>;
}

export function ConfirmDialog({ title, description, confirmLabel, children, onCancel, onConfirm }: { title: string; description: string; confirmLabel: string; children?: ReactNode; onCancel: () => void; onConfirm: () => void }) {
  return <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm"><section aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" role="dialog"><h2 className="text-xl font-bold text-slate-950">{title}</h2><p className="mt-2 text-sm leading-6 text-slate-500">{description}</p>{children}<div className="mt-6 flex flex-wrap justify-end gap-2"><Button onClick={onCancel} variant="ghost">Cancel</Button><Button onClick={onConfirm}>{confirmLabel}</Button></div></section></div>;
}
