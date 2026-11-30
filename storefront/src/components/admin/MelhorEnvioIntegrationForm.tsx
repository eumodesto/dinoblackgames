"use client";

import { useCallback, useEffect, useState } from "react";
import { CarrierServicePicker } from "./CarrierServicePicker";

const input = "mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-dino-red";
const primary = "rounded-xl bg-dino-red px-4 py-2.5 text-sm font-bold text-white transition hover:bg-dino-red-hover disabled:opacity-50";
const ghost = "rounded-xl border border-zinc-700 px-4 py-2.5 text-sm font-bold text-zinc-200 transition hover:border-zinc-500 hover:text-white disabled:opacity-50";

type Settings = {
  enabled: boolean;
  environment: "sandbox" | "production";
  authMode: "token" | "oauth";
  role: "primary" | "fallback" | "combined";
  originCep: string;
  contactEmail: string;
  services: string;
  receipt: boolean;
  ownHand: boolean;
  extraDays: number;
  clientId: string;
  tokenHint: string | null;
  tokenUnreadable: boolean;
  clientSecretHint: string | null;
  oauthConnected: boolean;
  oauthExpiresAt: string | null;
  lastTest: { ok: boolean; at: string; message: string } | null;
};
type View = { settings: Settings; canSeal: boolean; envToken: boolean; superfrete: boolean };
type TestResult = { ok: boolean; message: string; options?: { name: string; price: number; time: string }[] };

const PANEL: Record<Settings["environment"], string> = {
  sandbox: "https://sandbox.melhorenvio.com.br",
  production: "https://melhorenvio.com.br",
};
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const maskCep = (v: string) => { const d = v.replace(/\D/g, "").slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Conexão com o Melhor Envio feita pelo painel: credenciais (cifradas no servidor), ambiente, origem e teste. */
export default function MelhorEnvioIntegrationForm({ callbackUrl, flash }: { callbackUrl: string; flash: { message: string; ok: boolean } | null }) {
  const [view, setView] = useState<View | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [token, setToken] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [status, setStatus] = useState(flash?.message ?? "");
  const [busy, setBusy] = useState<"" | "save" | "test">("");
  const [test, setTest] = useState<TestResult | null>(null);

  const load = useCallback((data: View) => {
    setView(data);
    setForm({ ...data.settings, originCep: maskCep(data.settings.originCep) });
  }, []);

  useEffect(() => {
    fetch("/api/admin/shipping/melhor-envio", { cache: "no-store" })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); load(d); })
      .catch((e) => setStatus(e instanceof Error && e.message ? e.message : "Não foi possível carregar a configuração."));
    // Tira ?me= da barra de endereço depois de mostrar a mensagem do retorno do OAuth.
    if (flash) window.history.replaceState(null, "", window.location.pathname);
  }, [load, flash]);

  if (!form || !view) return <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">{status || "Carregando configuração…"}</div>;
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));
  const s = view.settings;
  const envChanged = form.environment !== s.environment;

  async function save(extra: Record<string, unknown> = {}) {
    if (!form) return false;
    setBusy("save");
    setStatus("Salvando…");
    try {
      const res = await fetch("/api/admin/shipping/melhor-envio", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, token, clientSecret, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível salvar.");
      load(data);
      setToken("");
      setClientSecret("");
      setStatus("Configuração salva.");
      return true;
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Não foi possível salvar.");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function runTest() {
    setBusy("test");
    setTest(null);
    setStatus("Testando conexão (cotação de exemplo, sem custo)…");
    try {
      const res = await fetch("/api/admin/shipping/melhor-envio", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Falha no teste.");
      setTest({ ok: data.ok, message: data.message, options: data.options });
      load(data);
      setStatus("");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Falha no teste.");
    } finally {
      setBusy("");
    }
  }

  async function connect() {
    // Salva primeiro (Client ID/Secret e ambiente) e depois vai para a autorização no Melhor Envio.
    if (await save()) window.location.href = "/api/admin/shipping/melhor-envio/authorize";
  }

  const hasCredential = form.authMode === "token" ? Boolean(s.tokenHint && !s.tokenUnreadable) : s.oauthConnected;
  const badge = s.enabled && hasCredential
    ? s.lastTest?.ok === false ? { t: "Ativo · último teste falhou", c: "amber" } : { t: `Ativo · ${s.environment === "sandbox" ? "sandbox" : "produção"}`, c: "emerald" }
    : hasCredential ? { t: "Conectado, desativado", c: "amber" } : { t: "Não conectado", c: "amber" };

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">Melhor Envio</h2>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">Cotação de frete por CEP com as transportadoras da sua conta (Correios, Jadlog, Loggi…). Só cota: nada é comprado e nenhuma etiqueta é gerada por aqui.</p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-bold ${badge.c === "emerald" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-amber-500/30 bg-amber-500/10 text-amber-400"}`}>{badge.t}</span>
      </div>

      {flash && <p role="status" className={`mt-4 rounded-xl border p-3 text-sm ${flash.ok ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-300" : "border-amber-500/30 bg-amber-500/5 text-amber-300"}`}>{flash.message}</p>}
      {!view.canSeal && <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-300">O servidor não tem chave de cifra (<code>SETTINGS_ENCRYPTION_KEY</code>), então não dá para guardar credenciais pelo painel.</p>}

      {/* Ambiente */}
      <fieldset className="mt-6">
        <legend className="text-sm font-semibold text-zinc-200">Ambiente</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {(["sandbox", "production"] as const).map((e) => (
            <label key={e} className={`flex cursor-pointer gap-3 rounded-xl border p-3 text-sm has-[:focus-visible]:border-dino-red ${form.environment === e ? "border-dino-red bg-dino-red/5" : "border-zinc-800 bg-zinc-950/60"}`}>
              <input type="radio" name="me-env" className="mt-0.5 accent-[#da2230]" style={{ outline: "none" }} checked={form.environment === e} onChange={() => set("environment", e)} />
              <span>
                <span className="block font-semibold text-white">{e === "sandbox" ? "Sandbox (testes)" : "Produção"}</span>
                <span className="block text-xs text-zinc-500">{e === "sandbox" ? "Conta separada em sandbox.melhorenvio.com.br, só Correios e Jadlog, preços de teste." : "Sua conta real em melhorenvio.com.br. Preços valem para os clientes."}</span>
              </span>
            </label>
          ))}
        </div>
        {envChanged && <p className="mt-2 text-xs text-amber-400">Credenciais de sandbox e produção são diferentes. Ao salvar, informe o token (ou reconecte) do novo ambiente.</p>}
      </fieldset>

      {/* Credenciais */}
      <fieldset className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
        <legend className="px-1 text-sm font-semibold text-zinc-200">Credenciais</legend>
        <div className="flex flex-wrap gap-2 text-sm">
          {(["token", "oauth"] as const).map((m) => (
            <button key={m} type="button" onClick={() => set("authMode", m)} className={`rounded-full border px-3 py-1.5 font-semibold ${form.authMode === m ? "border-dino-red bg-dino-red/10 text-white" : "border-zinc-700 text-zinc-400 hover:text-white"}`}>
              {m === "token" ? "Token de acesso" : "Aplicativo OAuth2"}
            </button>
          ))}
        </div>

        {form.authMode === "token" ? (
          <div className="mt-4">
            <p className="text-xs leading-5 text-zinc-500">
              No Melhor Envio, abra <a className="text-zinc-300 underline" href={`${PANEL[form.environment]}/painel/gerenciar/tokens`} target="_blank" rel="noreferrer">Integrações → Permissões de acesso</a>, gere um token com a permissão <code className="text-zinc-300">shipping-calculate</code> (Cotação de fretes) e cole aqui.
            </p>
            <p className="mt-3 text-xs text-zinc-400">
              {s.tokenHint ? <>Token salvo: <code className="text-zinc-300">{s.tokenHint}</code></> : view.envToken ? <>Sem token no painel: usando a variável <code>MELHOR_ENVIO_TOKEN</code> do servidor.</> : "Nenhum token salvo."}
            </p>
            {s.tokenUnreadable && <p className="mt-1 text-xs text-amber-400">O token salvo não pôde ser lido (a chave de cifra do servidor mudou). Cole o token de novo.</p>}
            <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} placeholder={s.tokenHint ? "Colar novo token para substituir" : "eyJ0eXAiOiJKV1QiLCJhbGciOi…"} className={`${input} font-mono`} />
            {s.tokenHint && <button type="button" disabled={busy !== ""} className="mt-2 text-xs font-bold text-zinc-400 hover:text-white" onClick={() => { if (window.confirm("Remover o token salvo no painel?")) void save({ clearToken: true, token: "" }); }}>Remover token</button>}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <p className="text-xs leading-5 text-zinc-500">
              Crie um aplicativo em <a className="text-zinc-300 underline" href={`${PANEL[form.environment]}/integracoes/area-dev`} target="_blank" rel="noreferrer">Integrações → Área Dev.</a> com este endereço de retorno (callback), exatamente igual:
            </p>
            <code className="block select-all break-all rounded-lg bg-zinc-900 px-3 py-2 text-xs text-zinc-200">{callbackUrl}</code>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm text-zinc-300">Client ID
                <input value={form.clientId} onChange={(e) => set("clientId", e.target.value.trim())} autoComplete="off" spellCheck={false} className={`${input} font-mono`} />
              </label>
              <label className="text-sm text-zinc-300">Client Secret
                <input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" spellCheck={false} placeholder={s.clientSecretHint ? `Salvo: ${s.clientSecretHint}` : ""} className={`${input} font-mono`} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={primary} disabled={busy !== "" || !view.canSeal || !form.clientId || (!clientSecret && !s.clientSecretHint)} onClick={connect}>
                {s.oauthConnected ? "Reconectar com o Melhor Envio" : "Conectar com o Melhor Envio"}
              </button>
              {s.oauthConnected && <span className="text-xs text-emerald-400">Conta conectada{s.oauthExpiresAt ? ` · token renova sozinho (vence ${when(s.oauthExpiresAt)})` : ""}</span>}
              {s.oauthConnected && <button type="button" className="text-xs font-bold text-zinc-400 hover:text-white" disabled={busy !== ""} onClick={() => void save({ disconnectOauth: true })}>Desconectar</button>}
            </div>
            <p className="text-[11px] text-zinc-500">Permissões pedidas: só cotação de fretes e leitura da conta. O token vale 30 dias e é renovado automaticamente.</p>
          </div>
        )}
      </fieldset>

      {/* Envio */}
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <label className="text-sm text-zinc-300">CEP de origem
          <input inputMode="numeric" value={form.originCep} onChange={(e) => set("originCep", maskCep(e.target.value))} placeholder="00000-000" className={`${input} font-mono`} />
          <span className="mt-1 block text-xs text-zinc-500">De onde os pacotes saem.</span>
        </label>
        <label className="text-sm text-zinc-300">E-mail de contato técnico
          <input type="email" value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} placeholder="tecnico@seudominio.com" className={input} />
          <span className="mt-1 block text-xs text-zinc-500">Vai no cabeçalho User-Agent, exigido pela API.</span>
        </label>
        <label className="text-sm text-zinc-300">Dias de preparo
          <input type="number" min={0} max={30} value={form.extraDays} onChange={(e) => set("extraDays", Number(e.target.value))} className={input} />
          <span className="mt-1 block text-xs text-zinc-500">Somados ao prazo da transportadora.</span>
        </label>
        <div className="text-sm text-zinc-300 md:col-span-3">Transportadoras e serviços
          <CarrierServicePicker provider="me" value={form.services} onChange={(v) => set("services", v)} reloadKey={`${s.environment}-${s.tokenHint ?? ""}-${s.oauthConnected}`} emptyLabel="Nenhum marcado: todos os serviços ativos na sua conta" />
          <span className="mt-1 block text-xs text-zinc-500">Marque só as transportadoras que quer oferecer no checkout. A lista vem da sua conta do Melhor Envio.</span>
        </div>
        <div className="text-sm text-zinc-300 md:col-span-3">Uso
          <select value={form.role} onChange={(e) => set("role", e.target.value as Settings["role"])} className={input}>
            <option value="primary">Principal{view.superfrete ? " (SuperFrete como reserva)" : ""}</option>
            <option value="fallback">Reserva (SuperFrete primeiro)</option>
            <option value="combined">Juntar Melhor Envio e SuperFrete (mais barato de cada serviço)</option>
          </select>
          {form.role === "combined" && <span className="mt-1 block text-xs text-zinc-500">As duas cotam ao mesmo tempo; o cliente vê as opções de ambas e, no mesmo serviço, fica o preço menor. Se uma falhar, valem as opções da outra.</span>}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-6 text-sm text-zinc-300">
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-[#da2230]" checked={form.receipt} onChange={(e) => set("receipt", e.target.checked)} />Aviso de recebimento</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-[#da2230]" checked={form.ownHand} onChange={(e) => set("ownHand", e.target.checked)} />Mão própria (Correios)</label>
        <label className="flex items-center gap-2 font-semibold text-white"><input type="checkbox" className="accent-[#da2230]" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} />Usar o Melhor Envio na loja</label>
      </div>
      <p className="mt-2 text-xs text-zinc-500">Os opcionais encarecem o frete. O seguro usa o valor dos produtos. Peso e medidas vêm do cadastro de cada produto ou variação.</p>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="button" className={primary} disabled={busy !== ""} onClick={() => void save()}>{busy === "save" ? "Salvando…" : "Salvar"}</button>
        <button type="button" className={ghost} disabled={busy !== ""} onClick={runTest}>{busy === "test" ? "Testando…" : "Testar conexão"}</button>
        {status && <span role="status" className="text-xs text-zinc-400">{status}</span>}
      </div>
      <p className="mt-2 text-[11px] text-zinc-500">O teste usa o que está salvo: cota um pacote de 1 kg (20 × 15 × 10 cm) do seu CEP até São Paulo. Não gera custo.</p>

      {test && (
        <div className={`mt-4 rounded-xl border p-4 text-sm ${test.ok ? "border-emerald-500/30 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5"}`} role="status">
          <p className={test.ok ? "text-emerald-300" : "text-amber-300"}>{test.message}</p>
          {test.options?.length ? (
            <ul className="mt-2 divide-y divide-zinc-800 text-zinc-300">
              {test.options.map((o) => <li key={o.name} className="flex justify-between gap-3 py-1.5"><span>{o.name} <span className="text-xs text-zinc-500">· {o.time}</span></span><span className="font-mono">{brl(o.price)}</span></li>)}
            </ul>
          ) : null}
        </div>
      )}
      {!test && s.lastTest && <p className={`mt-4 text-xs ${s.lastTest.ok ? "text-emerald-400" : "text-amber-400"}`}>Último teste ({when(s.lastTest.at)}): {s.lastTest.message}</p>}
    </section>
  );
}
