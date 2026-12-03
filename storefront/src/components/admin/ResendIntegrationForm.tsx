"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const input = "mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-dino-red";

type KeyStatus = { keySource: "admin" | "env" | null; keyHint: string | null; keyUnreadable: boolean };

/** Conexão com o Resend: chave de API (cifrada no banco), remetente e equipe. Os templates ficam na tela de e-mails. */
export default function ResendIntegrationForm() {
  const [loaded, setLoaded] = useState(false);
  const [from, setFrom] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [admins, setAdmins] = useState("");
  const [saved, setSaved] = useState({ from: "", replyTo: "", admins: "" });
  const [configured, setConfigured] = useState(false);
  const [status, setStatus] = useState("Carregando configuração…");
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState<KeyStatus>({ keySource: null, keyHint: null, keyUnreadable: false });
  const [newKey, setNewKey] = useState("");
  const [keyStatus, setKeyStatus] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  const readKey = (data: Partial<KeyStatus>) => setKey({ keySource: data.keySource ?? null, keyHint: data.keyHint ?? null, keyUnreadable: Boolean(data.keyUnreadable) });

  async function saveKey(remove: boolean) {
    if (remove && !window.confirm("Remover a chave salva no painel? Os e-mails param, a menos que exista RESEND_API_KEY no ambiente.")) return;
    setSavingKey(true);
    setKeyStatus(remove ? "Removendo…" : "Salvando chave…");
    try {
      const response = await fetch("/api/admin/email/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(remove ? { removeApiKey: true } : { apiKey: newKey }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Não foi possível salvar a chave.");
      readKey(data);
      setConfigured(Boolean(data.configured));
      setNewKey("");
      setKeyStatus(remove ? "Chave removida." : "Chave salva.");
    } catch (error) {
      setKeyStatus(error instanceof Error ? error.message : "Não foi possível salvar a chave.");
    } finally {
      setSavingKey(false);
    }
  }

  useEffect(() => {
    fetch("/api/admin/email/settings")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Não foi possível carregar a configuração.");
        setFrom(data.from ?? "");
        setReplyTo(data.replyTo ?? "");
        const list = ((data.adminRecipients ?? []) as string[]).join("\n");
        setAdmins(list);
        setSaved({ from: data.from ?? "", replyTo: data.replyTo ?? "", admins: list });
        setConfigured(Boolean(data.configured));
        readKey(data);
        setStatus("");
        setLoaded(true);
      })
      .catch((error: Error) => setStatus(error.message));
  }, []);

  async function save() {
    setSaving(true);
    setStatus("Salvando…");
    try {
      const response = await fetch("/api/admin/email/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, replyTo, adminRecipients: admins }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Não foi possível salvar.");
      setConfigured(Boolean(data.configured));
      const list = ((data.adminRecipients ?? []) as string[]).join("\n");
      setAdmins(list);
      setSaved({ from, replyTo, admins: list });
      setStatus("Remetente salvo.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  if (!loaded) return <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">{status}</div>;
  const dirty = from !== saved.from || replyTo !== saved.replyTo || admins !== saved.admins;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">Resend</h2>
            <p className="mt-1 text-sm text-zinc-500">Todos os e-mails da loja saem por aqui. A chave fica salva cifrada e nunca é exibida de novo.</p>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs font-bold ${configured ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-amber-500/30 bg-amber-500/10 text-amber-400"}`}>
            {configured ? "Configurado" : !key.keySource ? "Chave pendente" : "Remetente pendente"}
          </span>
        </div>
        <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
          <p className="text-sm font-semibold text-zinc-200">Chave de API</p>
          <p className="mt-1 text-xs text-zinc-500">
            {key.keySource === "admin" && <>Chave salva no painel: <code className="text-zinc-300">{key.keyHint}</code></>}
            {key.keySource === "env" && <>Usando a variável <code>RESEND_API_KEY</code> do servidor (<code className="text-zinc-300">{key.keyHint}</code>). Uma chave salva aqui passa a ter prioridade.</>}
            {!key.keySource && "Nenhuma chave configurada. Crie em resend.com → API Keys, com acesso de envio."}
          </p>
          <div className="mt-3 rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 text-xs leading-5 text-zinc-400">
            <p className="font-semibold text-zinc-200">Como gerar a chave</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4">
              <li>Abra o painel do Resend em <a href="https://resend.com/api-keys" target="_blank" rel="noreferrer" className="font-bold text-zinc-200 underline underline-offset-2 hover:text-white">API Keys ↗</a>.</li>
              <li>Clique em <strong className="text-zinc-300">Create API Key</strong>, dê um nome e mantenha a permissão de envio.</li>
              <li>Copie a chave gerada, que começa com <code className="text-zinc-300">re_</code>, e cole no campo abaixo.</li>
            </ol>
            <p className="mt-2 text-amber-200/80">O Resend mostra a chave completa uma única vez. Não compartilhe nem a coloque no código-fonte.</p>
          </div>
          {key.keyUnreadable && <p className="mt-2 text-xs text-amber-400">A chave salva não pôde ser lida (a chave de cifra do servidor mudou). Digite a chave de novo.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <input type="password" value={newKey} onChange={(event) => setNewKey(event.target.value)} placeholder={key.keySource === "admin" ? "Colar nova chave para substituir" : "re_..."} autoComplete="off" spellCheck={false} className={`${input} mt-0 max-w-md flex-1 font-mono`} />
            <button type="button" onClick={() => saveKey(false)} disabled={savingKey || !newKey.trim()} className="rounded-xl bg-dino-red px-4 py-2.5 text-sm font-bold text-white transition hover:bg-dino-red-hover disabled:opacity-50">{savingKey ? "Salvando…" : "Salvar chave"}</button>
            {key.keySource === "admin" && <button type="button" onClick={() => saveKey(true)} disabled={savingKey} className="text-sm font-bold text-zinc-400 hover:text-white disabled:opacity-50">Remover</button>}
            {keyStatus && <span role="status" className="text-xs text-zinc-400">{keyStatus}</span>}
          </div>
        </div>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="text-sm text-zinc-300">Remetente
            <input value={from} onChange={(event) => setFrom(event.target.value)} placeholder="DinoBlack Games <noreply@seudominio.com>" className={input} />
          </label>
          <label className="text-sm text-zinc-300">Responder para (opcional)
            <input value={replyTo} onChange={(event) => setReplyTo(event.target.value)} placeholder="atendimento@seudominio.com" className={input} />
          </label>
        </div>
        <label className="mt-4 block text-sm text-zinc-300">E-mails da equipe (um por linha)
          <textarea value={admins} onChange={(event) => setAdmins(event.target.value)} rows={3} placeholder={"vendas@seudominio.com\nfinanceiro@seudominio.com"} spellCheck={false} className={`${input} font-mono text-xs leading-5`} />
          <span className="mt-1.5 block text-xs text-zinc-500">Recebem os avisos de novo pedido, pagamento pendente, cancelamento, troca e estorno. Cada aviso pode ser ligado ou desligado em Configurações → E-mails.</span>
        </label>
        <p className="mt-4 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs leading-5 text-blue-200">O remetente precisa ser de um domínio verificado no Resend (resend.com → Domains). Depois de salvar, envie um teste em “Editar templates e enviar teste”.</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={saving || !dirty} className="rounded-xl bg-dino-red px-4 py-2.5 text-sm font-bold text-white transition hover:bg-dino-red-hover disabled:opacity-50">{saving ? "Salvando…" : "Salvar remetente"}</button>
          <Link href="/admin/configuracoes/integracoes/email" className="text-sm font-bold text-zinc-300 hover:text-white">Editar templates e enviar teste →</Link>
          {status && <span role="status" className="text-xs text-zinc-400">{status}</span>}
        </div>
      </section>
    </div>
  );
}
