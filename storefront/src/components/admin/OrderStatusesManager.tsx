"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ORDER_STATUS_LABEL, TONE_CLASS, type StatusTone } from "@/lib/order-status";
import {
  CUSTOM_BASES, CUSTOM_STATUS_TEMPLATE, DEFAULT_CUSTOMER_COPY, SYSTEM_EMAIL_TEMPLATE, TONES, customCode, normalizeStatusConfig,
  type StatusDef,
} from "@/lib/order-status-config";
import { AdminSelect } from "./AdminSelect";
import { DragGrip } from "./DragGrip";

const card = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5";
const input = "mt-1.5 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red";
const area = "mt-1.5 min-h-[88px] w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-dino-red";
const lbl = "text-[11px] font-bold uppercase tracking-wide text-zinc-500";
const DOT: Record<StatusTone, string> = { wait: "bg-amber-400", info: "bg-sky-400", ok: "bg-emerald-400", bad: "bg-red-400" };

/** O que cada etapa faz no sistema: ajuda a escolher a etapa de um status personalizado. */
const BASE_HINT: Record<string, string> = {
  paid: "Pagamento já aprovado e estoque baixado. Ex.: Aguardando confirmação de dados, Separando itens.",
  preparing: "Pedido em separação. Ex.: Em teste técnico, Aguardando peça, Embalando.",
  shipped: "Pedido despachado. Ex.: Aguardando retirada na loja, Em rota com o motoboy.",
  delivered: "Pedido entregue. Ex.: Retirado na loja, Instalação concluída.",
  exchange_requested: "Troca em andamento. Ex.: Produto recebido para análise, Troca aprovada.",
  returned: "Pedido devolvido. Ex.: Aguardando conferência da devolução.",
};

type Loaded = { statuses: StatusDef[]; customSupported: boolean; extended: boolean };

function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3 ${disabled ? "opacity-50" : ""}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#da2230]" />
      <span><span className="block text-sm font-bold text-white">{label}</span>{hint && <span className="mt-0.5 block text-xs leading-5 text-zinc-500">{hint}</span>}</span>
    </label>
  );
}

function Badge({ def }: { def: Pick<StatusDef, "label" | "tone"> }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold ${TONE_CLASS[def.tone]}`}>{def.label || "Sem nome"}</span>;
}

export default function OrderStatusesManager() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [list, setList] = useState<StatusDef[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState("");
  const customRef = useRef<HTMLUListElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/admin/order-statuses", { cache: "no-store" })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error ?? "Falha ao carregar."); return d as Loaded; })
      .then((d) => { setLoaded(d); setList(d.statuses); })
      .catch((e) => setError(e instanceof Error ? e.message : "Falha ao carregar."));
  }, []);

  const system = list.filter((d) => d.system);
  const custom = list.filter((d) => !d.system);
  const dirty = useMemo(() => loaded !== null && JSON.stringify(loaded.statuses) !== JSON.stringify(list), [loaded, list]);

  const patch = (code: string, p: Partial<StatusDef>) => { setList((cur) => cur.map((d) => (d.code === code ? { ...d, ...p } : d))); setMessage(null); };
  const remove = (code: string) => { setList((cur) => cur.filter((d) => d.code !== code)); setOpen(null); setMessage(null); };
  const add = () => {
    const label = "Novo status";
    const code = customCode(`${label} ${custom.length + 1}`, list.map((d) => d.code));
    const def: StatusDef = { code, system: false, base: "preparing", label, tone: "info", active: true, customerTitle: label, customerText: "", visibleToCustomer: true, notifyEmail: true, emailSubject: "", position: list.length };
    setList((cur) => [...cur, def]);
    setOpen(code);
    setMessage(null);
  };
  const moveCustom = (from: number, to: number) => {
    setList((cur) => {
      const sys = cur.filter((d) => d.system);
      const cus = cur.filter((d) => !d.system);
      const [item] = cus.splice(from, 1);
      cus.splice(to, 0, item);
      return [...sys, ...cus];
    });
    setMessage(null);
  };

  async function save() {
    const bad = custom.find((d) => !d.label.trim() || !d.customerTitle.trim());
    if (bad) { setOpen(bad.code); setMessage({ ok: false, text: "Preencha o nome e o título para o cliente de todos os status personalizados." }); return; }
    setSaving(true); setMessage(null);
    try {
      const body = normalizeStatusConfig({ statuses: list });
      const r = await fetch("/api/admin/order-statuses", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Não foi possível salvar.");
      setLoaded((cur) => (cur ? { ...cur, statuses: d.statuses } : cur));
      setList(d.statuses);
      setMessage({ ok: true, text: "Status salvos. A lista de pedidos, a página do cliente e os e-mails já usam os novos textos." });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Não foi possível salvar." });
    } finally {
      setSaving(false);
    }
  }

  if (error) return <section className={card}><p className="text-sm text-red-300">{error}</p></section>;
  if (!loaded) return <section className={card}><p className="text-sm text-zinc-500">Carregando status…</p></section>;

  const editor = (d: StatusDef) => {
    const template = d.system ? SYSTEM_EMAIL_TEMPLATE[d.base] : CUSTOM_STATUS_TEMPLATE;
    return (
      <div className="grid gap-4 border-t border-zinc-800 p-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className={lbl}>Nome no painel</span>
              <input className={input} value={d.label} maxLength={60} onChange={(e) => patch(d.code, { label: e.target.value })} placeholder="Ex.: Aguardando retirada" /></label>
            <div><span className={lbl}>Cor</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Cor de ${d.label}`}>
                {TONES.map((t) => (
                  <button key={t.value} type="button" role="radio" aria-checked={d.tone === t.value} title={t.label} onClick={() => patch(d.code, { tone: t.value })}
                    className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${d.tone === t.value ? "border-white/60 bg-zinc-800 text-white" : "border-zinc-700 text-zinc-400 hover:border-zinc-500"}`}>
                    <span aria-hidden className={`h-3 w-3 rounded-full ${DOT[t.value]}`} />{t.label.split(" ")[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!d.system && (
            <div>
              <span className={lbl}>Etapa do pedido</span>
              <div className="mt-1.5 max-w-sm"><AdminSelect value={d.base} onValueChange={(v) => patch(d.code, { base: v as StatusDef["base"] })} aria-label="Etapa do pedido"
                options={CUSTOM_BASES.map((b) => ({ value: b, label: ORDER_STATUS_LABEL[b] }))} /></div>
              <p className="mt-1.5 text-xs leading-5 text-zinc-500">{BASE_HINT[d.base]} A etapa define o comportamento: pagamento, estoque, remessa, quais status vêm depois e os webhooks.</p>
            </div>
          )}

          <label className="block"><span className={lbl}>Título para o cliente</span>
            <input className={input} value={d.customerTitle} maxLength={120} onChange={(e) => patch(d.code, { customerTitle: e.target.value })} placeholder="Ex.: Seu pedido está pronto para retirada" /></label>
          <label className="block"><span className={lbl}>Descrição para o cliente</span>
            <textarea className={area} value={d.customerText} maxLength={600} onChange={(e) => patch(d.code, { customerText: e.target.value })} placeholder="Próximos passos, prazos, onde retirar…" />
            <span className="mt-1 flex justify-between text-[11px] text-zinc-600"><span>Aparece na página do pedido e no e-mail ({"{{status_title}}"} e {"{{status_description}}"}).</span><span>{d.customerText.length}/600</span></span>
          </label>
          {d.system && (d.customerTitle !== DEFAULT_CUSTOMER_COPY[d.base].title || d.customerText !== DEFAULT_CUSTOMER_COPY[d.base].text) && (
            <button type="button" className="justify-self-start text-xs font-bold text-zinc-400 underline-offset-4 hover:text-white hover:underline" onClick={() => patch(d.code, { customerTitle: DEFAULT_CUSTOMER_COPY[d.base].title, customerText: DEFAULT_CUSTOMER_COPY[d.base].text })}>Voltar ao texto padrão</button>
          )}

          {!d.system && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Switch checked={d.visibleToCustomer} onChange={(v) => patch(d.code, { visibleToCustomer: v })} label="Mostrar ao cliente" hint={`Desligado, o cliente continua vendo “${ORDER_STATUS_LABEL[d.base]}”. Útil para etapas internas.`} />
              <Switch checked={d.notifyEmail} onChange={(v) => patch(d.code, { notifyEmail: v })} label="Avisar o cliente por e-mail" hint="Envia o template “Atualização do pedido” com o título e a descrição acima." />
              {d.notifyEmail && (
                <label className="block sm:col-span-2"><span className={lbl}>Assunto do e-mail (opcional)</span>
                  <input className={input} value={d.emailSubject} maxLength={200} onChange={(e) => patch(d.code, { emailSubject: e.target.value })} placeholder="Vazio = assunto do template (Pedido {{order_number}}: {{status_title}})" /></label>
              )}
              <Switch checked={d.active} onChange={(v) => patch(d.code, { active: v })} label="Status ativo" hint="Desativado, some das opções de mudança; pedidos que já estão nele mantêm o nome." />
            </div>
          )}
        </div>

        <aside className="grid content-start gap-3">
          <div className="rounded-2xl border border-zinc-800 bg-white p-4 text-gray-900">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-400">Prévia para o cliente</p>
            <p className="mt-2 font-display text-lg font-black leading-6">{d.customerTitle || "Título para o cliente"}</p>
            <p className="mt-1 text-xs leading-5 text-gray-600">{d.customerText || "A descrição aparece aqui."}</p>
            {!d.system && !d.visibleToCustomer && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">Oculto: o cliente vê “{ORDER_STATUS_LABEL[d.base]}”.</p>}
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 text-xs leading-5 text-zinc-400">
            <p className="font-bold text-white">E-mail</p>
            {template ? (
              <p className="mt-1">{d.system ? "Usa o template próprio deste status." : d.notifyEmail ? "Usa o template padrão “Atualização do pedido”." : "Nenhum e-mail é enviado."} O layout, o botão e a lista de produtos ficam em <Link href="/admin/configuracoes/integracoes/email" className="font-bold text-dino-red hover:underline">Configurações → E-mails</Link>.</p>
            ) : (
              <p className="mt-1">Este status não envia e-mail ao cliente.</p>
            )}
          </div>
          {!d.system && (
            <button type="button" onClick={() => { if (window.confirm(`Excluir o status “${d.label}”? Pedidos que estão nele passam a mostrar “${ORDER_STATUS_LABEL[d.base]}”.`)) remove(d.code); }}
              className="h-10 rounded-xl border border-red-500/30 text-xs font-bold text-red-300 transition hover:bg-red-500/10">Excluir status</button>
          )}
        </aside>
      </div>
    );
  };

  const row = (d: StatusDef, grip?: React.ReactNode) => {
    const expanded = open === d.code;
    const email = d.system ? Boolean(SYSTEM_EMAIL_TEMPLATE[d.base]) : d.notifyEmail;
    return (
      <>
        <div className="flex items-center gap-3 p-3">
          {grip}
          <button type="button" onClick={() => setOpen(expanded ? null : d.code)} aria-expanded={expanded}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-dino-red">
            <Badge def={d} />
            {!d.system && <span className="text-[11px] text-zinc-500">na etapa <strong className="text-zinc-300">{ORDER_STATUS_LABEL[d.base]}</strong></span>}
            <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">{d.customerTitle}</span>
            <span className="flex items-center gap-1.5 text-[11px]">
              {email && <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-semibold text-zinc-300" title="Envia e-mail ao cliente">✉ e-mail</span>}
              {!d.system && !d.visibleToCustomer && <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-semibold text-zinc-400">interno</span>}
              {!d.system && !d.active && <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-semibold text-zinc-500">inativo</span>}
            </span>
            <span aria-hidden className={`text-zinc-500 transition ${expanded ? "rotate-180" : ""}`}>▾</span>
          </button>
        </div>
        {expanded && editor(d)}
      </>
    );
  };

  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="font-bold text-white">Status do pedido</h2>
            <p className="mt-1 text-sm leading-6 text-zinc-500">Defina como cada status aparece no painel, na página do pedido do cliente e nos e-mails. Crie status próprios para o jeito da loja trabalhar: cada um fica dentro de uma etapa do sistema, que cuida de pagamento, estoque e entrega.</p>
          </div>
          <button type="button" onClick={save} disabled={saving || !dirty} className="h-11 rounded-xl bg-dino-red px-5 text-sm font-bold text-white transition hover:bg-dino-red-hover disabled:opacity-50">{saving ? "Salvando…" : dirty ? "Salvar alterações" : "Salvo"}</button>
        </div>
        {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 text-sm font-semibold ${message.ok ? "text-emerald-400" : "text-red-300"}`}>{message.text}</p>}
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-white">Status personalizados</h3>
            <p className="mt-1 text-xs text-zinc-500">Etapas do seu processo (ex.: Em teste técnico, Aguardando retirada). A ordem aqui é a ordem nas opções de mudança.</p>
          </div>
          <button type="button" onClick={add} className="h-10 rounded-xl border border-zinc-700 px-4 text-xs font-bold text-white transition hover:border-dino-red">+ Novo status</button>
        </div>
        {!loaded.customSupported && (
          <p className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-amber-200">Você já pode criar e salvar status personalizados, mas eles só aparecem nos pedidos depois que a migração <code>20261129000023_order_custom_status.sql</code> for aplicada no Supabase.</p>
        )}
        {custom.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-zinc-700 p-5 text-center text-sm text-zinc-500">Nenhum status personalizado ainda.</p>
        ) : (
          <ul ref={customRef} className="mt-4 grid gap-2">
            {custom.map((d, i) => (
              <li key={d.code} data-sidx={i} className={`rounded-xl border bg-zinc-950/60 ${dragging === i ? "border-dino-red ring-2 ring-dino-red/30" : "border-zinc-800"}`}>
                {row(d, custom.length > 1 ? <DragGrip index={i} count={custom.length} name={d.label} attr="data-sidx" scope={customRef} onMove={moveCustom} onDragging={setDragging} /> : undefined)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card}>
        <h3 className="font-bold text-white">Status do sistema</h3>
        <p className="mt-1 text-xs text-zinc-500">Controlam pagamento, estoque e entrega, por isso não podem ser excluídos. Edite o nome, a cor e o texto que o cliente vê.</p>
        <ul className="mt-4 grid gap-2">
          {system.map((d) => <li key={d.code} className="rounded-xl border border-zinc-800 bg-zinc-950/60">{row(d)}</li>)}
        </ul>
      </section>
    </div>
  );
}
