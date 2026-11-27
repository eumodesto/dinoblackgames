"use client";

import { useEffect, useState, type ReactNode } from "react";
import { MP_ENVIRONMENT_LABEL, type MpEnvironment } from "@/lib/mp-config";

export type GatewaySide = {
  publicKey: string;
  accessTokenHint: string | null;
  accessTokenUnreadable: boolean;
  webhookSecretHint: string | null;
  webhookSecretUnreadable: boolean;
  updatedAt: string | null;
};
export type GatewayView = {
  enabled: boolean;
  environment: MpEnvironment;
  test: GatewaySide;
  production: GatewaySide;
  lastTest: { ok: boolean; at: string; message: string; environment: MpEnvironment } | null;
};
export type EnvFallback = { mode: "simulated" | "live"; accessToken: boolean; publicKey: boolean; webhookSecret: boolean };

const card = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6";
const input = "mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 font-mono text-sm text-white outline-none focus:border-dino-red";
// O admin-glass.css põe contorno azul de foco que outline-none não vence.
const noOutline = { outline: "none" } as const;
const ENVS: MpEnvironment[] = ["test", "production"];

function when(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function Field({ label, hint, children }: { label: string; hint: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm text-zinc-300">
      {label}
      {children}
      <span className="mt-1.5 block text-xs text-zinc-500">{hint}</span>
    </label>
  );
}

function secretHint(hint: string | null, unreadable: boolean, what: string) {
  if (unreadable) return <span className="text-red-300">O {what} salvo não abre mais (a chave de cifra do servidor mudou). Digite de novo.</span>;
  if (hint) return <>Salvo: <code className="text-zinc-300">{hint}</code>. Deixe vazio para manter; o valor nunca volta inteiro para o navegador.</>;
  return <>Nenhum {what} salvo neste ambiente.</>;
}

/**
 * Credenciais do Mercado Pago digitadas no painel: um par por ambiente, segredos cifrados no servidor.
 * Desligado, o checkout usa as variáveis de ambiente (MP_MODE, MP_ACCESS_TOKEN...) como antes.
 */
export default function MercadoPagoCredentialsForm({
  gateway,
  canSeal,
  envFallback,
  onSaved,
  onTest,
  testing,
}: {
  gateway: GatewayView;
  canSeal: boolean;
  envFallback: EnvFallback;
  onSaved: (payload: unknown) => void;
  onTest: () => Promise<void>;
  testing: boolean;
}) {
  const [enabled, setEnabled] = useState(gateway.enabled);
  const [environment, setEnvironment] = useState<MpEnvironment>(gateway.environment);
  const [editing, setEditing] = useState<MpEnvironment>(gateway.environment);
  const [publicKey, setPublicKey] = useState(gateway[gateway.environment].publicKey);
  const [accessToken, setAccessToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Ao trocar a aba, mostra a Public Key salva daquele ambiente e limpa os segredos digitados.
  useEffect(() => {
    setPublicKey(gateway[editing].publicKey);
    setAccessToken("");
    setWebhookSecret("");
  }, [editing, gateway]);

  const side = gateway[editing];
  const dirty =
    enabled !== gateway.enabled || environment !== gateway.environment || publicKey.trim() !== side.publicKey || Boolean(accessToken.trim()) || Boolean(webhookSecret.trim());

  async function send(extra: Record<string, unknown> = {}) {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/mercadopago", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, environment, editing, publicKey: publicKey.trim(), accessToken: accessToken.trim(), webhookSecret: webhookSecret.trim(), ...extra }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Não foi possível salvar.");
      setAccessToken("");
      setWebhookSecret("");
      onSaved(body);
      setMessage({ ok: true, text: extra.clear ? `Credenciais de ${MP_ENVIRONMENT_LABEL[editing].toLowerCase()} removidas.` : "Credenciais salvas. Use “Testar conexão” para conferir." });
      return true;
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Não foi possível salvar." });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    const goingLive = enabled && environment === "production" && (!gateway.enabled || gateway.environment !== "production");
    if (goingLive && !window.confirm("Com o ambiente de Produção ativo, os pagamentos do checkout passam a ser cobranças REAIS. Continuar?")) return;
    await send();
  }

  async function clear() {
    if (!window.confirm(`Remover as credenciais de ${MP_ENVIRONMENT_LABEL[editing].toLowerCase()} salvas no painel?`)) return;
    const turnOff = enabled && environment === editing;
    if (turnOff) setEnabled(false);
    await send({ clear: true, ...(turnOff ? { enabled: false } : {}) });
  }

  const fallbackText =
    envFallback.accessToken && envFallback.publicKey
      ? `Desligado, valem as variáveis do servidor (MP_MODE=${envFallback.mode}).`
      : envFallback.mode === "simulated"
        ? "Desligado, o checkout fica no modo simulado (sem cobrança), como hoje."
        : "Desligado, valem as variáveis do servidor, que estão incompletas.";

  return (
    <section className={card} aria-labelledby="mp-cred-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="mp-cred-title" className="text-lg font-bold text-white">Credenciais</h2>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">
            Copie de Mercado Pago → Suas integrações → sua aplicação → Credenciais (teste ou produção). O Access Token e o segredo do webhook vão cifrados para o banco e nunca voltam inteiros para esta tela.
          </p>
        </div>
        {gateway.lastTest && (
          <span role="status" className={`rounded-full border px-3 py-1 text-xs font-bold ${gateway.lastTest.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-red-500/30 bg-red-500/10 text-red-300"}`}>
            Último teste ({MP_ENVIRONMENT_LABEL[gateway.lastTest.environment].toLowerCase()}): {gateway.lastTest.ok ? "ok" : "falhou"} · {when(gateway.lastTest.at)}
          </span>
        )}
      </div>

      {!canSeal && (
        <p className="mt-4 rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-xs leading-5 text-red-200">
          O servidor não tem chave de cifra (<code>SETTINGS_ENCRYPTION_KEY</code> ou <code>SUPABASE_SERVICE_ROLE_KEY</code>): não é possível guardar segredos pelo painel.
        </p>
      )}

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${enabled ? "border-dino-red/60 bg-dino-red/5" : "border-zinc-800 bg-zinc-950"}`}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="mt-1 h-4 w-4 accent-[#da2230]" />
          <span>
            <span className="block font-bold text-white">Usar as credenciais do painel</span>
            <span className="mt-0.5 block text-xs text-zinc-500">{fallbackText}</span>
          </span>
        </label>
        <fieldset className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <legend className="px-1 text-xs font-bold uppercase tracking-wider text-zinc-500">Ambiente ativo</legend>
          <div className="mt-1 flex gap-2" role="radiogroup">
            {ENVS.map((e) => (
              <label key={e} className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold transition ${environment === e ? (e === "production" ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-300" : "border-amber-500/60 bg-amber-500/10 text-amber-200") : "border-zinc-700 text-zinc-400"}`}>
                <input type="radio" name="mp-env" value={e} checked={environment === e} onChange={() => { setEnvironment(e); setEditing(e); }} className="sr-only" />
                {MP_ENVIRONMENT_LABEL[e]}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-zinc-500">{environment === "test" ? "Teste: pagamentos com cartões e contas de teste, sem dinheiro real." : "Produção: cobranças reais."}</p>
        </fieldset>
      </div>

      <div className="mt-6 flex gap-1 border-b border-zinc-800" role="tablist" aria-label="Ambiente das credenciais">
        {ENVS.map((e) => (
          <button key={e} type="button" role="tab" aria-selected={editing === e} onClick={() => setEditing(e)} className={`-mb-px rounded-t-lg border-b-2 px-4 py-2 text-sm font-bold transition ${editing === e ? "border-dino-red text-white" : "border-transparent text-zinc-500 hover:text-zinc-300"}`}>
            Credenciais de {MP_ENVIRONMENT_LABEL[e].toLowerCase()}
            {gateway[e].accessTokenHint && gateway[e].publicKey ? <span className="ml-2 text-emerald-400" aria-label="salvas">●</span> : null}
          </button>
        ))}
      </div>

      <div className="mt-5 grid gap-4">
        <Field label="Public Key" hint="Pública: vai para o navegador, onde o formulário de cartão gera o token. Precisa ser do mesmo ambiente e da mesma aplicação do Access Token.">
          <input value={publicKey} onChange={(e) => setPublicKey(e.target.value)} autoComplete="off" spellCheck={false} placeholder="APP_USR-… ou TEST-…" className={input} style={noOutline} />
        </Field>
        <Field label="Access Token" hint={secretHint(side.accessTokenHint, side.accessTokenUnreadable, "Access Token")}>
          <input type="password" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} autoComplete="new-password" spellCheck={false} placeholder={side.accessTokenHint ? "•••••••• (mantém o salvo)" : "Cole o Access Token"} className={input} style={noOutline} />
        </Field>
        <Field label="Segredo do webhook (assinatura secreta)" hint={<>{secretHint(side.webhookSecretHint, side.webhookSecretUnreadable, "segredo")} Fica em Suas integrações → Webhooks, depois de salvar a URL. Sem ele, em produção as notificações são recusadas.</>}>
          <input type="password" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} autoComplete="new-password" spellCheck={false} placeholder={side.webhookSecretHint ? "•••••••• (mantém o salvo)" : "Cole a assinatura secreta"} className={input} style={noOutline} />
        </Field>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={saving || !dirty || (!canSeal && Boolean(accessToken || webhookSecret))} className="rounded-xl bg-dino-red px-4 py-2.5 text-sm font-bold text-white transition hover:bg-dino-red-hover disabled:opacity-50">
          {saving ? "Salvando…" : "Salvar credenciais"}
        </button>
        <button type="button" onClick={() => void onTest()} disabled={testing || dirty} title={dirty ? "Salve antes de testar" : undefined} className="rounded-xl border border-zinc-600 px-4 py-2.5 text-sm font-bold text-white transition hover:border-dino-red disabled:opacity-50">
          {testing ? "Testando…" : `Testar conexão (${MP_ENVIRONMENT_LABEL[environment].toLowerCase()})`}
        </button>
        {(side.accessTokenHint || side.publicKey || side.webhookSecretHint) && (
          <button type="button" onClick={clear} disabled={saving} className="rounded-xl px-3 py-2.5 text-sm font-semibold text-zinc-400 underline-offset-4 hover:text-red-300 hover:underline disabled:opacity-50">
            Remover credenciais de {MP_ENVIRONMENT_LABEL[editing].toLowerCase()}
          </button>
        )}
      </div>
      {message && <p role="status" className={`mt-3 text-xs font-semibold ${message.ok ? "text-emerald-400" : "text-red-300"}`}>{message.text}</p>}
      <p className="mt-4 text-xs leading-5 text-zinc-500">
        O teste só faz leituras na API (conta, meios de pagamento e Public Key): nada é cobrado. Sem credenciais no painel, ele confere as variáveis <code className="text-zinc-300">MP_ACCESS_TOKEN</code> e <code className="text-zinc-300">NEXT_PUBLIC_MP_PUBLIC_KEY</code>.
      </p>
    </section>
  );
}
