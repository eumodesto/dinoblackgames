"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Props = { id: string; name: string; email: string; phone: string | null; blocked: boolean };
type Msg = { ok: boolean; text: string } | null;

const input = "h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red";
const card = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5";

async function call(url: string, method: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, data: { error: "Sem conexão. Tente novamente." } };
  }
}

function Note({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p role="status" className={`text-xs font-semibold ${msg.ok ? "text-emerald-400" : "text-amber-300"}`}>{msg.text}</p>;
}

/** Gestão da conta do cliente: dados, bloqueio e senha (definir agora ou enviar o link de recuperação). */
export function CustomerActions({ id, name, email, phone, blocked }: Props) {
  const router = useRouter();
  const [form, setForm] = useState({ name, email, phone: phone ?? "" });
  const [saving, setSaving] = useState(false);
  const [dataMsg, setDataMsg] = useState<Msg>(null);
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockMsg, setBlockMsg] = useState<Msg>(null);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [pwBusy, setPwBusy] = useState<"set" | "link" | null>(null);
  const [pwMsg, setPwMsg] = useState<Msg>(null);
  const dirty = form.name !== name || form.email !== email || form.phone !== (phone ?? "");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (form.email.trim().toLowerCase() !== email.toLowerCase() && !window.confirm(`Trocar o e-mail de login para ${form.email.trim()}? O cliente passa a entrar com o novo e-mail.`)) return;
    setSaving(true); setDataMsg(null);
    const { ok, data } = await call(`/api/admin/customers/${id}`, "PATCH", { name: form.name, email: form.email, phone: form.phone || null });
    setSaving(false);
    setDataMsg(ok ? { ok: true, text: "Dados salvos." } : { ok: false, text: String(data.error ?? "Não foi possível salvar.") });
    if (ok) router.refresh();
  }

  async function toggleBlock() {
    const next = !blocked;
    if (!window.confirm(next ? `Bloquear ${name || email}? O cliente não consegue mais entrar na conta (pedidos e e-mails de pedido continuam).` : `Desbloquear ${name || email}?`)) return;
    setBlockBusy(true); setBlockMsg(null);
    const { ok, data } = await call(`/api/admin/customers/${id}`, "PATCH", { blocked: next });
    setBlockBusy(false);
    setBlockMsg(ok ? { ok: true, text: next ? "Conta bloqueada." : "Conta desbloqueada." } : { ok: false, text: String(data.error ?? "Não foi possível alterar.") });
    if (ok) router.refresh();
  }

  async function setNow(event: React.FormEvent) {
    event.preventDefault();
    if (!window.confirm("Definir esta senha agora? A senha atual do cliente deixa de valer.")) return;
    setPwBusy("set"); setPwMsg(null);
    const { ok, data } = await call(`/api/admin/customers/${id}/password`, "POST", { mode: "set", password });
    setPwBusy(null);
    setPwMsg(ok ? { ok: true, text: "Senha definida. Passe a senha ao cliente por um canal seguro." } : { ok: false, text: String(data.error ?? "Não foi possível definir a senha.") });
    if (ok) setPassword("");
  }

  async function sendLink() {
    if (!window.confirm(`Enviar o link de redefinição de senha para ${email}?`)) return;
    setPwBusy("link"); setPwMsg(null);
    const { ok, data } = await call(`/api/admin/customers/${id}/password`, "POST", { mode: "link" });
    setPwBusy(null);
    setPwMsg(ok ? { ok: true, text: data.via === "resend" ? "Link enviado pelo e-mail da loja." : "Link enviado pelo e-mail padrão do Supabase." } : { ok: false, text: String(data.error ?? "Não foi possível enviar.") });
  }

  function generate() {
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.getRandomValues(new Uint32Array(12));
    let next = Array.from(bytes, (b) => chars[b % chars.length]).join("");
    if (!/\d/.test(next)) next = next.slice(0, 11) + "7";
    setPassword(next); setShow(true);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={save} className={`${card} space-y-3`}>
        <h2 className="font-bold text-white">Dados do cliente</h2>
        <label className="block text-xs font-semibold text-zinc-400">Nome
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} required className={`${input} mt-1`} />
        </label>
        <label className="block text-xs font-semibold text-zinc-400">E-mail (login)
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required className={`${input} mt-1`} />
        </label>
        <label className="block text-xs font-semibold text-zinc-400">Telefone / WhatsApp
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={30} inputMode="tel" className={`${input} mt-1`} />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={!dirty || saving} className="h-11 rounded-xl bg-dino-red px-4 text-sm font-bold text-white hover:bg-dino-red-hover disabled:opacity-50">{saving ? "Salvando…" : "Salvar dados"}</button>
          <Note msg={dataMsg} />
        </div>
      </form>

      <div className={`${card} space-y-3`}>
        <h2 className="font-bold text-white">Senha</h2>
        <button type="button" onClick={sendLink} disabled={pwBusy !== null || blocked}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 text-sm font-bold text-white hover:border-zinc-500 disabled:opacity-50">
          {pwBusy === "link" ? "Enviando…" : "Enviar link de recuperação"}
        </button>
        {blocked && <p className="text-xs text-zinc-500">Desbloqueie a conta para enviar o link.</p>}
        <form onSubmit={setNow} className="space-y-2 border-t border-zinc-800 pt-3">
          <label className="block text-xs font-semibold text-zinc-400" htmlFor={`pw-${id}`}>Ou defina uma nova senha agora</label>
          <div className="flex gap-2">
            <input id={`pw-${id}`} type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} maxLength={72} autoComplete="new-password" placeholder="Mínimo 8, com letras e números" className={`${input} min-w-0 flex-1 font-mono`} />
            <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show} className="h-11 shrink-0 rounded-xl border border-zinc-700 px-3 text-xs font-bold text-zinc-300 hover:text-white">{show ? "Ocultar" : "Mostrar"}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={generate} className="h-10 rounded-xl border border-zinc-700 px-3 text-xs font-bold text-zinc-300 hover:text-white">Gerar senha</button>
            <button type="submit" disabled={password.length < 8 || pwBusy !== null} className="h-10 rounded-xl bg-zinc-100 px-4 text-xs font-bold text-zinc-950 hover:bg-white disabled:opacity-50">{pwBusy === "set" ? "Salvando…" : "Definir senha"}</button>
          </div>
        </form>
        <Note msg={pwMsg} />
      </div>

      <div className={`${card} space-y-3 ${blocked ? "border-red-500/40" : ""}`}>
        <h2 className="font-bold text-white">Acesso à conta</h2>
        <p className="text-sm text-zinc-400">{blocked ? "Conta bloqueada: o cliente não consegue entrar nem renovar a sessão." : "Conta ativa. Bloquear impede o login; pedidos e e-mails de pedido continuam funcionando."}</p>
        <button type="button" onClick={toggleBlock} disabled={blockBusy}
          className={`h-11 w-full rounded-xl px-4 text-sm font-bold disabled:opacity-50 ${blocked ? "bg-emerald-600 text-white hover:bg-emerald-500" : "border border-red-500/50 text-red-300 hover:bg-red-500/10"}`}>
          {blockBusy ? "Aguarde…" : blocked ? "Desbloquear conta" : "Bloquear conta"}
        </button>
        <Note msg={blockMsg} />
      </div>
    </div>
  );
}
