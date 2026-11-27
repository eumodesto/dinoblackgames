"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const input = "mt-1.5 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red disabled:opacity-60";
const lbl = "text-[11px] font-bold uppercase tracking-wide text-zinc-500";
const card = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5";

export function ProfileForm({ initial }: { initial: { name: string; email: string; phone: string } }) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [resetMsg, setResetMsg] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/account/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, phone }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Não foi possível salvar.");
      setMsg({ ok: true, text: "Dados atualizados." });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Não foi possível salvar." });
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    setResetMsg("Enviando…");
    const r = await fetch("/api/account/recover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: initial.email }) }).catch(() => null);
    setResetMsg(r?.ok ? `Enviamos o link para trocar a senha em ${initial.email}.` : "Não foi possível enviar agora. Tente de novo em instantes.");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <form onSubmit={save} className={card}>
        <h2 className="font-bold text-white">Dados pessoais</h2>
        <p className="mt-1 text-sm text-zinc-500">Usados para contato sobre seus pedidos. O endereço de entrega é escolhido a cada compra.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="block md:col-span-2">
            <span className={lbl}>Nome completo</span>
            <input className={input} required maxLength={120} autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); setMsg(null); }} />
          </label>
          <label className="block">
            <span className={lbl}>E-mail (login)</span>
            <input className={input} value={initial.email} disabled readOnly />
          </label>
          <label className="block">
            <span className={lbl}>Celular (WhatsApp)</span>
            <input className={input} type="tel" inputMode="tel" autoComplete="tel" placeholder="(61) 90000-0000" value={phone} onChange={(e) => { setPhone(e.target.value); setMsg(null); }} />
          </label>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className="h-11 rounded-xl bg-dino-red px-5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60">{busy ? "Salvando…" : "Salvar"}</button>
          {msg && <p role="status" className={`text-sm font-semibold ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}
        </div>
      </form>

      <section className={card}>
        <h2 className="font-bold text-white">Senha</h2>
        <p className="mt-1 text-sm text-zinc-500">Enviamos um link para o seu e-mail para criar uma senha nova.</p>
        <button type="button" onClick={resetPassword} className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-xl border border-zinc-700 px-4 text-sm font-bold text-zinc-300 hover:text-white">Trocar senha</button>
        {resetMsg && <p role="status" className="mt-3 text-sm text-zinc-400">{resetMsg}</p>}
      </section>
    </div>
  );
}
