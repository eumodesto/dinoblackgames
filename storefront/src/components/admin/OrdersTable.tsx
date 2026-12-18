"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { StatusTone } from "@/lib/order-status";
import { AdminSelect } from "./AdminSelect";
import { OrderItemsStack } from "./OrderItemsStack";
import { OrderQuickStatus, type QuickChoice } from "./OrderQuickStatus";

export type OrderRowView = {
  id: string; number: string; customerName: string | null; customerEmail: string | null; total: number; itemCount: number; images: string[];
  placedAt: string; status: { label: string; tone: StatusTone }; choices: QuickChoice[];
};

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const when = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const RISKY: Record<string, string> = { cancelled: "cancelar e devolver o estoque de", refunded: "marcar como estornados", returned: "marcar como devolvidos", exchange_requested: "abrir troca em" };

/**
 * Tabela de pedidos com seleção e edição em massa do status. Só aparecem os status possíveis para TODOS os
 * selecionados (a mesma regra da edição de um pedido); cada pedido é atualizado pela mesma rota da edição rápida.
 */
export function OrdersTable({ rows }: { rows: OrderRowView[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const ids = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const sel = useMemo(() => new Set([...selected].filter((id) => ids.has(id))), [selected, ids]);
  const chosen = rows.filter((r) => sel.has(r.id));
  const allOn = rows.length > 0 && sel.size === rows.length;
  const someOn = sel.size > 0 && !allOn;

  // Status em comum entre os selecionados.
  const common = useMemo(() => {
    if (!chosen.length) return [] as QuickChoice[];
    const [first, ...rest] = chosen;
    return first.choices.filter((c) => rest.every((r) => r.choices.some((x) => x.code === c.code)));
  }, [chosen]);
  const choice = common.find((c) => c.code === target) ?? null;
  const reopen = Boolean(choice && chosen.some((r) => r.choices.some((x) => x.code === choice.code && x.reopen)));
  const risky = reopen ? "reabrir pedidos cancelados (os itens voltam a sair do estoque) entre" : choice && !choice.custom ? RISKY[choice.base] : undefined;

  const toggle = (id: string) => { setResult(null); setSelected((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; }); };
  const toggleAll = () => { setResult(null); setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id))); };

  async function apply() {
    if (!choice) return;
    if (risky && !window.confirm(`Vai ${risky} ${chosen.length} ${chosen.length === 1 ? "pedido" : "pedidos"}. Continuar?`)) return;
    const list = chosen;
    let ok = 0;
    const failed: string[] = [];
    setBusy({ done: 0, total: list.length }); setResult(null);
    for (const r of list) {
      try {
        const res = await fetch(`/api/admin/orders/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: choice.code, reason: reason || undefined }) });
        if (res.ok) ok += 1; else failed.push(r.number);
      } catch {
        failed.push(r.number);
      }
      setBusy({ done: ok + failed.length, total: list.length });
    }
    setBusy(null);
    setResult(failed.length
      ? { ok: false, text: `${ok} ${ok === 1 ? "pedido atualizado" : "pedidos atualizados"}. Não foi possível mudar: ${failed.map((n) => `#${n}`).join(", ")}.` }
      : { ok: true, text: `${ok} ${ok === 1 ? "pedido foi para" : "pedidos foram para"} “${choice.label}”.` });
    setSelected(new Set(list.filter((r) => failed.includes(r.number)).map((r) => r.id)));
    setTarget(""); setReason("");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {(sel.size > 0 || result) && (
        <div className="sticky top-[calc(var(--gd-sticky-top,69px)+58px)] z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-dino-red/40 bg-zinc-900/95 p-2.5 pl-4 shadow-xl shadow-black/40 backdrop-blur" role="region" aria-label="Edição em massa">
          {sel.size > 0 ? (
            <>
              <span className="text-sm font-bold text-white">{sel.size} {sel.size === 1 ? "selecionado" : "selecionados"}</span>
              <button type="button" onClick={() => setSelected(new Set())} className="text-xs font-semibold text-zinc-400 hover:text-white">Limpar</button>
              <span className="mx-1 hidden h-6 w-px bg-zinc-700 sm:block" />
              {common.length > 0 ? (
                <>
                  <div className="w-full min-w-[220px] sm:w-64"><AdminSelect value={target} onValueChange={setTarget} aria-label="Novo status dos pedidos selecionados"
                    options={[{ value: "", label: "Mudar status para…" }, ...common.map((c) => ({ value: c.code, label: c.custom ? `${c.label} (personalizado)` : c.label }))]} /></div>
                  {risky && <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Motivo (opcional)" aria-label="Motivo da mudança"
                    className="h-11 w-full min-w-[180px] flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red sm:w-auto" />}
                  <button type="button" disabled={!choice || busy !== null} onClick={apply} className="h-11 rounded-xl bg-dino-red px-4 text-sm font-bold text-white hover:bg-dino-red-hover disabled:opacity-50">
                    {busy ? `Atualizando ${busy.done}/${busy.total}…` : `Aplicar em ${sel.size}`}
                  </button>
                  {choice && <span className="text-[11px] text-zinc-500">{choice.email ? "Cada cliente recebe o e-mail do status." : "Sem e-mail ao cliente."}</span>}
                </>
              ) : (
                <span className="text-xs text-zinc-400">Os pedidos selecionados não têm um próximo status em comum.</span>
              )}
            </>
          ) : null}
          {result && <p role="status" className={`w-full px-1 text-xs font-semibold sm:w-auto ${result.ok ? "text-emerald-400" : "text-amber-300"}`}>{result.text}</p>}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-800 bg-zinc-900">
            <tr>
              <th className="w-10 py-3 pl-4"><input type="checkbox" aria-label="Selecionar todos os pedidos da página" checked={allOn} ref={(el) => { if (el) el.indeterminate = someOn; }} onChange={toggleAll} className="h-4 w-4 accent-red-600" /></th>
              <th className="px-4 py-3 font-bold text-zinc-400">Pedido</th>
              <th className="hidden px-4 py-3 font-bold text-zinc-400 sm:table-cell">Cliente</th>
              <th className="px-4 py-3 font-bold text-zinc-400">Total</th>
              <th className="hidden px-4 py-3 font-bold text-zinc-400 md:table-cell">Itens</th>
              <th className="hidden px-4 py-3 font-bold text-zinc-400 lg:table-cell">Data</th>
              <th className="px-4 py-3 font-bold text-zinc-400">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800 bg-zinc-950">
            {rows.map((o) => {
              const on = sel.has(o.id);
              return (
                <tr key={o.id} className={`transition ${on ? "bg-dino-red/[0.06]" : "hover:bg-zinc-900/50"}`}>
                  <td className="py-3 pl-4"><input type="checkbox" aria-label={`Selecionar pedido ${o.number}`} checked={on} onChange={() => toggle(o.id)} className="h-4 w-4 accent-red-600" /></td>
                  <td className="px-4 py-3"><Link href={`/admin/pedidos/${o.id}`} className="font-mono font-semibold text-white hover:text-dino-red">#{o.number}</Link></td>
                  <td className="hidden px-4 py-3 sm:table-cell">
                    <div className="text-zinc-300">{o.customerName ?? "—"}</div>
                    <div className="text-xs text-zinc-500">{o.customerEmail ?? ""}</div>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-white">{brl(o.total)}</td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    <div className="flex items-center gap-3">
                      <OrderItemsStack images={o.images} count={o.itemCount} />
                      <span className="text-xs text-zinc-500">{o.itemCount} {o.itemCount === 1 ? "item" : "itens"}</span>
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 text-xs text-zinc-500 lg:table-cell">{when(o.placedAt)}</td>
                  <td className="px-4 py-3"><OrderQuickStatus key={`${o.id}-${o.status.label}`} orderId={o.id} number={o.number} label={o.status.label} tone={o.status.tone} choices={o.choices} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
