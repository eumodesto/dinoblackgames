"use client";

import { useState } from "react";
import { maxInstallmentOption, maxInterestFreeOption, type InstallmentPlan } from "@/lib/installments";
import { computePrices, installmentsFor, type PriceRule, type TemplatePricing } from "@/lib/variant-templates";
import { brl, type OptionDef, type VariantRow } from "./variant-form";

const cell = "h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm text-white outline-none focus:border-dino-red";
const mini = "text-[10px] font-bold uppercase tracking-wide text-zinc-500";
const seg = (on: boolean) => `h-9 min-w-10 px-2.5 text-xs font-bold transition ${on ? "bg-dino-red text-white" : "text-zinc-400 hover:text-white"}`;
const toNumber = (v: string) => { const n = Number(String(v).replace(",", ".")); return v.trim() && Number.isFinite(n) && n > 0 ? n : null; };

/** Desconto em % ou R$ (botões lado a lado e o valor). */
function RuleField({ title, hint, rule, onChange }: { title: string; hint: string; rule: PriceRule; onChange: (r: PriceRule) => void }) {
  return (
    <div className="grid gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <span className="text-sm font-bold text-white">{title}</span>
      <div className="flex items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-lg border border-zinc-700" role="group" aria-label={`${title}: tipo`}>
          <button type="button" className={seg(rule.mode === "pct")} aria-pressed={rule.mode === "pct"} onClick={() => onChange({ ...rule, mode: "pct" })}>%</button>
          <button type="button" className={seg(rule.mode === "fixed")} aria-pressed={rule.mode === "fixed"} onClick={() => onChange({ ...rule, mode: "fixed" })}>R$</button>
        </div>
        <input aria-label={`${title} (${rule.mode === "pct" ? "porcentagem" : "reais"})`} className={`${cell} max-w-[120px]`} type="number" min="0" max={rule.mode === "pct" ? 99 : undefined} step="0.01"
          value={rule.value || ""} placeholder="0" onChange={(e) => onChange({ ...rule, value: Math.max(0, Number(e.target.value) || 0) })} />
      </div>
      <span className="text-[11px] text-zinc-500">{hint}</span>
    </div>
  );
}

/** Regras de preço do modelo e a tabela com o preço base de cada combinação (o resto é calculado). */
export function TemplatePricingPanel({ pricing, onPricing, rows, options, plan, onBase }: {
  pricing: TemplatePricing; onPricing: (p: TemplatePricing) => void;
  rows: VariantRow[]; options: OptionDef[]; plan: InstallmentPlan | null;
  /** Grava o preço base (campo `price` da linha) de uma ou de várias combinações. */
  onBase: (keys: Set<string> | null, value: string) => void;
}) {
  const [fill, setFill] = useState("");
  const inst = pricing.installments;
  const product = installmentsFor(pricing);
  const label = (v: VariantRow) => options.filter((o) => o.code in v.options).map((o) => v.options[o.code]).join(" · ") || "Produto";
  const gatewayMax = plan ? Math.min(plan.max, plan.rates.length) : 12;

  const installmentText = (price: number | null) => {
    if (!plan || price == null) return "—";
    const top = maxInstallmentOption(plan, price, product.maxInstallments, product.interestFree);
    if (!top) return "À vista";
    const free = maxInterestFreeOption(plan, price, product.maxInstallments, product.interestFree);
    return free && free.installments === top.installments
      ? `${top.installments}x de ${brl(top.amount)} sem juros`
      : `${top.installments}x de ${brl(top.amount)}${free ? ` · ${free.installments}x sem juros` : ""}`;
  };

  return (
    <div className="grid gap-3">
      <div className="grid gap-3 md:grid-cols-3">
        <RuleField title="Desconto" hint="Sai do preço base. A loja mostra o preço base riscado." rule={pricing.discount} onChange={(discount) => onPricing({ ...pricing, discount })} />
        <RuleField title="Desconto no Pix" hint="Sai do preço com desconto, só no pagamento via Pix." rule={pricing.pix} onChange={(pix) => onPricing({ ...pricing, pix })} />
        <div className="grid gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <span className="text-sm font-bold text-white">Parcelas</span>
          <div className="inline-flex w-fit overflow-hidden rounded-lg border border-zinc-700" role="group" aria-label="Cálculo das parcelas">
            <button type="button" className={seg(inst.mode === "gateway")} aria-pressed={inst.mode === "gateway"} onClick={() => onPricing({ ...pricing, installments: { ...inst, mode: "gateway" } })}>Mercado Pago</button>
            <button type="button" className={seg(inst.mode === "custom")} aria-pressed={inst.mode === "custom"} onClick={() => onPricing({ ...pricing, installments: { ...inst, mode: "custom", max: Math.min(inst.max, gatewayMax) || gatewayMax } })}>Personalizado</button>
          </div>
          {inst.mode === "custom" ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="block"><span className={mini}>Até</span>
                <input aria-label="Máximo de parcelas" className={`${cell} w-20`} type="number" min="1" max="12" value={inst.max}
                  onChange={(e) => { const max = Math.min(12, Math.max(1, Math.trunc(Number(e.target.value)) || 1)); onPricing({ ...pricing, installments: { ...inst, max, interestFree: Math.min(inst.interestFree, max) } }); }} />
              </label>
              <label className="block"><span className={mini}>Sem juros até</span>
                <input aria-label="Parcelas sem juros (a loja assume os juros)" className={`${cell} w-20`} type="number" min="0" max={inst.max} value={inst.interestFree}
                  onChange={(e) => onPricing({ ...pricing, installments: { ...inst, interestFree: Math.min(inst.max, Math.max(0, Math.trunc(Number(e.target.value)) || 0)) } })} />
              </label>
            </div>
          ) : null}
          <span className="text-[11px] text-zinc-500">
            {!plan ? "Carregando a tabela do Mercado Pago..."
              : plan.source === "fallback" ? "O Mercado Pago não respondeu agora; a prévia usa parcelas sem juros."
              : inst.mode === "gateway" ? `Segue a conta do Mercado Pago: até ${gatewayMax}x, com os juros do gateway.`
              : `Acima de ${inst.interestFree || 1}x o cliente paga os juros do Mercado Pago${inst.max > gatewayMax ? ` (a loja permite até ${gatewayMax}x)` : ""}.`}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className={mini}>Preço base para todas</span>
          <input aria-label="Preço base para todas as combinações" className={`${cell} w-40`} type="number" min="0" step="0.01" value={fill} placeholder="R$"
            onChange={(e) => setFill(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (fill) onBase(null, fill); } }} />
        </label>
        <button type="button" className="gd-secondary h-10" disabled={!fill} onClick={() => onBase(null, fill)}>Aplicar em {rows.length}</button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead><tr className="text-[11px] uppercase tracking-wide text-zinc-500">
            <th className="pb-2 pr-2 font-bold">Variação</th>
            <th className="pb-2 pr-2 font-bold">Preço base (R$)</th>
            <th className="pb-2 pr-2 font-bold">Com desconto</th>
            <th className="pb-2 pr-2 font-bold">No Pix</th>
            <th className="pb-2 font-bold">Parcelas</th>
          </tr></thead>
          <tbody>{rows.map((v) => {
            const p = computePrices(toNumber(v.price), pricing);
            return (
              <tr key={v.key} className="border-t border-zinc-800">
                <td className="py-2 pr-2 font-semibold text-white">{label(v)}</td>
                <td className="py-2 pr-2"><input aria-label={`Preço base de ${label(v)}`} className={`${cell} max-w-[140px]`} type="number" min="0" step="0.01" placeholder="Definir no produto" value={v.price} onChange={(e) => onBase(new Set([v.key]), e.target.value)} /></td>
                <td className="py-2 pr-2">{p.price == null ? <span className="text-zinc-600">—</span> : <><strong className="text-white">{brl(p.price)}</strong>{p.compareAt && <span className="ml-1.5 text-xs text-zinc-500 line-through">{brl(p.compareAt)}</span>}</>}</td>
                <td className="py-2 pr-2">{p.cashPrice == null ? <span className="text-zinc-600">—</span> : <strong className="text-emerald-400">{brl(p.cashPrice)}</strong>}</td>
                <td className="py-2 text-xs text-zinc-300">{installmentText(p.price)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
