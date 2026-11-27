"use client";

import { useEffect, useState } from "react";
import { DEFAULT_SUPPORT, formatWhatsapp, normalizeWhatsapp, supportWhatsappLink, type SupportSettings } from "@/lib/support";

const card = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5";
const input = "mt-1.5 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red";
const area = "mt-1.5 min-h-[88px] w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-dino-red";
const lbl = "text-[11px] font-bold uppercase tracking-wide text-zinc-500";

/** Configurações → Suporte: canais que o cliente vê na área do cliente e nos pedidos. */
export default function SupportSettingsForm() {
  const [form, setForm] = useState<SupportSettings | null>(null);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/admin/support", { cache: "no-store" })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error ?? "Falha ao carregar."); return d as SupportSettings; })
      .then((d) => { setForm(d); setPhone(formatWhatsapp(d.whatsapp)); })
      .catch((e) => { setForm(DEFAULT_SUPPORT); setPhone(formatWhatsapp(DEFAULT_SUPPORT.whatsapp)); setMessage({ ok: false, text: e instanceof Error ? e.message : "Falha ao carregar." }); });
  }, []);

  if (!form) return <section className={card}><p className="text-sm text-zinc-500">Carregando…</p></section>;

  const set = (patch: Partial<SupportSettings>) => { setForm({ ...form, ...patch }); setMessage(null); };
  const preview = supportWhatsappLink({ ...form, whatsapp: normalizeWhatsapp(phone) }, "DB-000123");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setMessage(null);
    try {
      const r = await fetch("/api/admin/support", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, whatsapp: phone }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Não foi possível salvar.");
      setForm(d);
      setPhone(formatWhatsapp(d.whatsapp));
      setMessage({ ok: true, text: "Suporte salvo. Já aparece na área do cliente." });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Não foi possível salvar." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-bold text-white">Canais de atendimento</h2>
            <p className="mt-1 max-w-2xl text-sm text-zinc-500">Aparecem na área do cliente (Suporte e cada pedido). O botão de WhatsApp abre a conversa já com o número do pedido.</p>
          </div>
          <span className="gd-status" data-state={form.whatsapp ? "teal" : "ochre"}><i aria-hidden="true" />{form.whatsapp ? "WhatsApp ativo" : "Sem WhatsApp"}</span>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className={lbl}>WhatsApp</span>
            <input className={input} inputMode="tel" autoComplete="off" placeholder="(61) 99292-6551" value={phone} onChange={(e) => { setPhone(e.target.value); setMessage(null); }} />
            <span className="mt-1 block text-xs text-zinc-500">Com DDD. Número de outro país: comece com + e o código do país.</span>
          </label>
          <label className="block">
            <span className={lbl}>E-mail</span>
            <input className={input} type="email" placeholder="atendimento@sualoja.com.br" value={form.email} onChange={(e) => set({ email: e.target.value })} />
          </label>
          <label className="block md:col-span-2">
            <span className={lbl}>Endereço</span>
            <textarea className={area} placeholder="Rua, número, bairro, cidade – UF, CEP" value={form.address} onChange={(e) => set({ address: e.target.value })} />
          </label>
          <label className="block">
            <span className={lbl}>Horário de atendimento (opcional)</span>
            <input className={input} placeholder="Seg. a sex., 9h às 18h · Sáb., 9h às 13h" value={form.hours} onChange={(e) => set({ hours: e.target.value })} />
          </label>
          <label className="block">
            <span className={lbl}>Mensagem inicial do WhatsApp</span>
            <input className={input} value={form.message} onChange={(e) => set({ message: e.target.value })} />
            <span className="mt-1 block text-xs text-zinc-500"><code className="text-zinc-300">{"{pedido}"}</code> vira o número do pedido.</span>
          </label>
        </div>

        {preview && (
          <p className="mt-4 text-xs text-zinc-500">
            Teste: <a href={preview} target="_blank" rel="noreferrer" className="font-bold text-dino-red hover:underline">abrir conversa de exemplo</a>
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving} className="h-11 rounded-xl bg-dino-red px-5 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-60">{saving ? "Salvando…" : "Salvar suporte"}</button>
        {message && <p role="status" className={`text-sm font-semibold ${message.ok ? "text-emerald-400" : "text-red-400"}`}>{message.text}</p>}
      </div>
    </form>
  );
}
