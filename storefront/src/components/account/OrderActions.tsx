"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { ACTION_COPY, type CustomerAction } from "@/lib/order-policy";

/** Cancelar, devolver ou trocar, conforme a política do pedido. O servidor confere a mesma regra. */
export function OrderActions({ number, actions, note }: { number: string; actions: CustomerAction[]; note: string | null }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<CustomerAction | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function start(action: CustomerAction) {
    setReason("");
    setError("");
    setOpen(action);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!open) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/account/orders/${encodeURIComponent(number)}/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: open, reason }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Não foi possível enviar.");
      dialog.current?.close();
      setDone(d.message ?? "Solicitação enviada.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível enviar.");
    } finally {
      setBusy(false);
    }
  }

  const copy = open ? ACTION_COPY[open] : null;

  return (
    <div>
      {note && <p className="text-sm text-zinc-400">{note}</p>}
      {actions.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {actions.map((a) => (
            <button key={a} type="button" onClick={() => start(a)}
              className={`inline-flex h-11 items-center justify-center rounded-xl border px-4 text-sm font-bold transition ${a === "exchange" ? "border-zinc-700 text-zinc-300 hover:text-white" : "border-red-500/40 text-red-400 hover:bg-red-500/10"}`}>
              {ACTION_COPY[a].label}
            </button>
          ))}
        </div>
      )}
      {done && <p role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm font-semibold text-emerald-400">{done}</p>}

      {open && copy && (
        <dialog ref={dialog} className="gd-dialog m-auto"aria-labelledby="order-action-title" onClose={() => setOpen(null)}
          onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
          <form onSubmit={submit} className="gd-dialog-inner">
            <header>
              <h2 id="order-action-title">{copy.title}</h2>
              <button type="button" className="gd-icon-button" aria-label="Fechar" onClick={() => dialog.current?.close()}><X aria-hidden="true" /></button>
            </header>
            <p className="text-sm leading-6 text-zinc-400">{copy.text}</p>
            {copy.needsReason && (
              <label className="mt-4 block">
                <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Motivo</span>
                <textarea required minLength={3} maxLength={900} value={reason} onChange={(e) => setReason(e.target.value)}
                  placeholder={open === "exchange" ? "Ex.: o controle está com drift no analógico esquerdo." : "Ex.: comprei por engano / encontrei outro modelo."}
                  className="mt-1.5 min-h-[110px] w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-dino-red" />
              </label>
            )}
            {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm font-semibold text-red-400">{error}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => dialog.current?.close()} className="inline-flex h-11 items-center rounded-xl border border-zinc-700 px-4 text-sm font-bold text-zinc-300 hover:text-white">Voltar</button>
              <button type="submit" disabled={busy} className="inline-flex h-11 items-center rounded-xl bg-dino-red px-5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60">{busy ? "Enviando…" : copy.confirm}</button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
