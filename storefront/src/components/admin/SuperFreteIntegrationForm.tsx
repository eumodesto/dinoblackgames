"use client";

import { useEffect, useState } from "react";
import { CarrierServicePicker } from "./CarrierServicePicker";

const input = "mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-dino-red";
const primary = "rounded-xl bg-dino-red px-4 py-2.5 text-sm font-bold text-white transition hover:bg-dino-red-hover disabled:opacity-50";
const ghost = "rounded-xl border border-zinc-700 px-4 py-2.5 text-sm font-bold text-zinc-200 transition hover:border-zinc-500 hover:text-white disabled:opacity-50";

type Settings = { enabled: boolean; services: string; tokenHint: string | null; tokenUnreadable: boolean; envToken: boolean; lastTest: { ok: boolean; at: string; message: string } | null };
type View = { settings: Settings; canSeal: boolean };
type TestResult = { ok: boolean; message: string; options?: { name: string; price: number; time: string }[] };

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** SuperFrete pelo painel: chave (cifrada no servidor), ligar/desligar, serviços escolhidos e teste. */
export default function SuperFreteIntegrationForm() {
  const [view, setView] = useState<View | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [services, setServices] = useState("");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "test">("");
  const [test, setTest] = useState<TestResult | null>(null);

  const load = (data: View) => {
    setView(data);
    setEnabled(data.settings.enabled);
    setServices(data.settings.services);
  };

  useEffect(() => {
    fetch("/api/admin/shipping/superfrete", { cache: "no-store" })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); load(d); })
      .catch((e) => setStatus(e instanceof Error && e.message ? e.message : "Não foi possível carregar a configuração."));
  }, []);

  if (!view) return <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">{status || "Carregando SuperFrete…"}</div>;
  const s = view.settings;
  const hasKey = Boolean(s.tokenHint) || s.envToken;
  const active = enabled && hasKey;

  async function save(extra: Record<string, unknown> = {}) {
    setBusy("save");
    setStatus("Salvando…");
    try {
      const res = await fetch("/api/admin/shipping/superfrete", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled, services, token, ...extra }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível salvar.");
      load(data);
      setToken("");
      setStatus("Salvo.");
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
    setStatus("");
    setTest(null);
    try {
      const res = await fetch("/api/admin/shipping/superfrete", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível testar.");
      setTest({ ok: data.ok, message: data.message, options: data.options });
      load(data);
    } catch (e) {
      setTest({ ok: false, message: e instanceof Error ? e.message : "Não foi possível testar." });
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">SuperFrete</h2>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">Cotação de frete com as transportadoras do SuperFrete. Só cota: nada é comprado e nenhuma etiqueta é gerada por aqui. O papel dele (reserva, principal ou junto com o Melhor Envio) é escolhido em “Uso”, no Melhor Envio.</p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-bold ${active ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-amber-500/30 bg-amber-500/10 text-amber-400"}`}>
          {active ? (s.tokenHint ? "Ativo (chave do painel)" : "Ativo (variável do servidor)") : !hasKey ? "Sem chave" : "Desligado"}
        </span>
      </div>

      <div className="mt-6 grid gap-4">
        <label className="text-sm text-zinc-300">Chave da API (token)
          <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={s.tokenHint ? `Salva: ${s.tokenHint} (deixe vazio para manter)` : s.envToken ? "Usando SUPERFRETE_TOKEN do servidor (cole aqui para trocar)" : "Cole o token gerado em web.superfrete.com → Integrações"} className={`${input} font-mono`} />
          <span className="mt-1 flex flex-wrap gap-3 text-xs text-zinc-500">
            <span>Guardada cifrada; nunca volta inteira para o navegador.</span>
            {s.tokenHint && <button type="button" className="font-bold text-zinc-400 hover:text-dino-red" disabled={busy !== ""} onClick={() => void save({ clearToken: true })}>Remover chave do painel</button>}
          </span>
          {s.tokenUnreadable && <span className="mt-1 block text-xs text-amber-400">A chave salva não pôde ser lida (a chave de cifra do servidor mudou). Cole-a de novo.</span>}
          {!view.canSeal && <span className="mt-1 block text-xs text-amber-400">O servidor não tem SETTINGS_ENCRYPTION_KEY: não dá para salvar chaves pelo painel.</span>}
        </label>

        <div className="text-sm text-zinc-300">Transportadoras e serviços
          <CarrierServicePicker provider="sf" value={services} onChange={setServices} reloadKey={`${s.tokenHint ?? ""}-${s.envToken}`} emptyLabel="Nenhum marcado: PAC, SEDEX, Mini Envios, Jadlog e Loggi (padrão)" />
          <span className="mt-1 block text-xs text-zinc-500">A lista vem de uma cotação de exemplo no SuperFrete (do seu CEP de origem até São Paulo).</span>
        </div>

        <label className="flex items-center gap-2 text-sm font-semibold text-white">
          <input type="checkbox" className="accent-[#da2230]" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />Usar o SuperFrete na loja
        </label>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="button" className={primary} disabled={busy !== ""} onClick={() => void save()}>{busy === "save" ? "Salvando…" : "Salvar"}</button>
        <button type="button" className={ghost} disabled={busy !== "" || !hasKey} onClick={runTest}>{busy === "test" ? "Testando…" : "Testar conexão"}</button>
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
