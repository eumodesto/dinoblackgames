"use client";

import { useState } from "react";
import { AdminSelect } from "./AdminSelect";

export type EmailOption = { value: string; label: string };

/**
 * Reenvia ao cliente um e-mail do pedido. Completo: escolhe o template (o primeiro é o do status atual).
 * Compacto: um botão só, que envia o e-mail do status em que o pedido está.
 */
export function OrderEmailResend({ orderId, options, compact = false, email }: { orderId: string; options?: EmailOption[]; compact?: boolean; email?: string | null }) {
  const list = options ?? [{ value: "status_current", label: "E-mail do status atual" }];
  const [template, setTemplate] = useState(list[0]?.value ?? "status_current");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const chosen = compact ? "status_current" : template;

  async function send() {
    const label = list.find((o) => o.value === chosen)?.label ?? "e-mail";
    if (!window.confirm(`Enviar “${label}” para ${email || "o cliente"}?`)) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/notify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ template: chosen }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; label?: string };
      setMsg(res.ok ? { ok: true, text: `Enviado: ${data.label ?? label}.` } : { ok: false, text: data.error ?? "Não foi possível enviar." });
    } catch {
      setMsg({ ok: false, text: "Sem conexão. Tente novamente." });
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <span className="inline-flex flex-col items-end gap-1">
        <button type="button" onClick={send} disabled={busy} title="Reenviar ao cliente o e-mail do status atual"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-700 px-2.5 text-xs font-bold text-zinc-300 hover:border-zinc-500 hover:text-white disabled:opacity-50">
          <MailIcon /> {busy ? "Enviando…" : "Enviar status"}
        </button>
        {msg && <span role="status" className={`text-[11px] font-semibold ${msg.ok ? "text-emerald-400" : "text-amber-300"}`}>{msg.text}</span>}
      </span>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <div className="min-w-[220px] flex-1"><AdminSelect value={template} onValueChange={setTemplate} options={list} aria-label="E-mail para reenviar" /></div>
        <button type="button" onClick={send} disabled={busy}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-dino-red px-4 text-sm font-bold text-white hover:bg-dino-red-hover disabled:opacity-50">
          <MailIcon /> {busy ? "Enviando…" : "Reenviar"}
        </button>
      </div>
      {msg && <p role="status" className={`text-xs font-semibold ${msg.ok ? "text-emerald-400" : "text-amber-300"}`}>{msg.text}</p>}
    </div>
  );
}

function MailIcon() {
  return <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;
}
