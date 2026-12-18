"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { TONE_CLASS, type StatusTone } from "@/lib/order-status";

export type QuickChoice = { code: string; label: string; tone: StatusTone; base: string; custom: boolean; email: boolean; /** Sai de "Cancelado": reabre o pedido. */ reopen?: boolean };

/** Mudanças que mexem em dinheiro ou estoque pedem confirmação (e aceitam um motivo, que vai no histórico e nos avisos). */
const CONFIRM: Record<string, string> = {
  cancelled: "Cancela o pedido e devolve os itens ao estoque.",
  refunded: "Marca o pedido como estornado. Faça o estorno no Mercado Pago, se ainda não fez.",
  returned: "Marca o pedido como devolvido.",
  exchange_requested: "Abre o fluxo de troca do pedido.",
};

/** Pedido cancelado que o cliente pagou por fora ou depois do prazo. */
const REOPEN = "Reabre o pedido cancelado: os itens voltam a sair do estoque. Se algum já foi vendido, a mudança é recusada.";
const confirmText = (c: QuickChoice) => (c.reopen ? REOPEN : c.custom ? undefined : CONFIRM[c.base]);

const DOT: Record<StatusTone, string> = { wait: "bg-amber-400", info: "bg-sky-400", ok: "bg-emerald-400", bad: "bg-red-400" };

/**
 * Edição rápida do status na lista de pedidos: o selo vira um botão que abre as próximas opções.
 * O menu vai para o <body>: o painel usa backdrop-filter, que prenderia um elemento fixo dentro do cartão.
 */
export function OrderQuickStatus({ orderId, number, label, tone, choices }: { orderId: string; number: string; label: string; tone: StatusTone; choices: QuickChoice[] }) {
  const router = useRouter();
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const [confirm, setConfirm] = useState<QuickChoice | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shown, setShown] = useState<{ label: string; tone: StatusTone } | null>(null);

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const width = 280;
    const up = window.innerHeight - r.bottom < 320 && r.top > 320;
    setPos({ top: up ? r.top - 8 : r.bottom + 8, left: Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12)), up });
  };

  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "pointerdown" && (menu.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return;
      setOpen(false); setConfirm(null); setError("");
      if (e.type === "keydown") btn.current?.focus();
    };
    const reposition = () => place();
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>("[data-first]")?.focus());
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  async function apply(choice: QuickChoice, why?: string) {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/admin/orders/${orderId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: choice.code, reason: why }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Não foi possível mudar o status.");
      setShown({ label: choice.label, tone: choice.tone });
      setOpen(false); setConfirm(null); setReason("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível mudar o status.");
    } finally {
      setBusy(false);
    }
  }

  const current = shown ?? { label, tone };
  const pick = (c: QuickChoice) => (confirmText(c) ? setConfirm(c) : apply(c));

  return (
    <>
      <button ref={btn} type="button" disabled={choices.length === 0 || busy} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Status do pedido ${number}: ${current.label}${choices.length ? ". Mudar status" : ""}`}
        className={`group inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${TONE_CLASS[current.tone]} ${choices.length ? "cursor-pointer hover:brightness-125" : "cursor-default"} ${busy ? "opacity-60" : ""}`}>
        {busy && <span aria-hidden className="h-2.5 w-2.5 animate-spin rounded-full border border-current border-t-transparent" />}
        {current.label}
        {choices.length > 0 && <svg aria-hidden viewBox="0 0 12 12" className={`h-2.5 w-2.5 opacity-60 transition group-hover:opacity-100 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 4.5l3 3 3-3" /></svg>}
      </button>
      {open && pos && createPortal(
        <div ref={menu} role="menu" aria-label={`Mudar status do pedido ${number}`}
          className="fixed z-[200] w-[280px] overflow-hidden rounded-2xl border border-zinc-700/80 bg-zinc-900/95 p-1.5 text-sm shadow-2xl shadow-black/60 backdrop-blur-xl"
          style={{ top: pos.top, left: pos.left, transform: pos.up ? "translateY(-100%)" : undefined }}>
          {confirm ? (
            <div className="grid gap-2.5 p-2">
              <p className="text-xs font-bold text-white">Mudar para “{confirm.label}”?</p>
              <p className="text-xs leading-5 text-zinc-400">{confirmText(confirm)}</p>
              <input data-first value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Motivo (opcional)"
                className="h-10 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs text-white outline-none focus:border-dino-red"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(confirm, reason); } }} />
              <div className="flex gap-2">
                <button type="button" onClick={() => { setConfirm(null); setError(""); }} className="h-9 flex-1 rounded-xl border border-zinc-700 text-xs font-bold text-zinc-300 hover:text-white">Voltar</button>
                <button type="button" disabled={busy} onClick={() => apply(confirm, reason)} className="h-9 flex-1 rounded-xl bg-dino-red text-xs font-bold text-white hover:bg-dino-red-hover disabled:opacity-60">{busy ? "Salvando…" : "Confirmar"}</button>
              </div>
            </div>
          ) : (
            <>
              <p className="px-2.5 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Mudar para</p>
              {choices.map((c, i) => (
                <button key={c.code} type="button" role="menuitem" data-first={i === 0 ? "" : undefined} disabled={busy} onClick={() => pick(c)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold text-zinc-200 transition hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:outline-none disabled:opacity-50">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[c.tone]}`} />
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.email && <span className="text-[10px] font-semibold text-zinc-500" title="O cliente recebe um e-mail">✉</span>}
                </button>
              ))}
            </>
          )}
          {error && <p role="alert" className="px-2.5 pb-1.5 pt-1 text-xs font-semibold text-red-300">{error}</p>}
        </div>,
        document.body,
      )}
    </>
  );
}
