"use client";

import { useId, useState } from "react";
import { formatBRL } from "@/lib/types";
import { installmentOptions, type InstallmentPlan } from "@/lib/installments";

const FALLBACK: InstallmentPlan = { rates: Array.from({ length: 12 }, () => 0), max: 12, source: "fallback" };

/**
 * Parcelamento na página do produto, logo abaixo do preço: um resumo de uma linha e a tabela completa recolhida.
 * Sincroniza três fontes: o teto de parcelas do produto, as parcelas sem juros que a loja assume (cadastro do
 * produto) e os juros reais do Mercado Pago para as demais. Produto com 0 ou 1 parcela não mostra nada.
 */
export function InstallmentTable({ price, productMax, interestFree, plan }: { price: number; productMax: number; interestFree: number; plan?: InstallmentPlan }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (plan?.source === "fallback") {
    return (
      <div className="mt-3 rounded-2xl border border-gray-200 bg-white px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-950">
        <p className="text-sm font-bold text-gray-900 dark:text-white">Parcelamento no cartão de crédito</p>
        <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Consulte as condições e os juros aplicados pelo Mercado Pago no checkout.</p>
      </div>
    );
  }
  const options = installmentOptions(plan ?? FALLBACK, price, productMax, interestFree);
  if (options.length < 2) return null;

  const top = options[options.length - 1];
  const free = options.filter((o) => o.interestFree);
  const topFree = free[free.length - 1];
  const firstPaid = options.find((o) => !o.interestFree);
  // Duas colunas quando a lista é longa: a tabela fica baixa e cabe ao lado da foto.
  const half = options.length > 6 ? Math.ceil(options.length / 2) : options.length;
  const columns = half < options.length ? [options.slice(0, half), options.slice(half)] : [options];

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-gray-50 dark:hover:bg-zinc-900"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-dino-red/10 text-dino-red" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h4" /></svg>
        </span>
        <span className="min-w-0 flex-1 text-sm leading-tight">
          {topFree && topFree.installments > 1 ? (
            <span className="block font-bold text-gray-900 dark:text-white">
              Até {topFree.installments}x de <span className="font-mono">{formatBRL(topFree.amount)}</span> <span className="text-emerald-700 dark:text-emerald-400">sem juros</span>
            </span>
          ) : (
            <span className="block font-bold text-gray-900 dark:text-white">
              Até {top.installments}x de <span className="font-mono">{formatBRL(top.amount)}</span>
            </span>
          )}
          <span className="block text-xs text-gray-500 dark:text-zinc-400">
            {top.interestFree
              ? "no cartão de crédito"
              : topFree && topFree.installments > 1
                ? <>ou até {top.installments}x de <span className="font-mono">{formatBRL(top.amount)}</span> com juros</>
                : <>com juros · total <span className="font-mono">{formatBRL(top.total)}</span></>}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-dino-red">
          {open ? "Fechar" : "Ver parcelas"}
          <svg viewBox="0 0 24 24" className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
        </span>
      </button>

      <div id={panelId} hidden={!open} className="border-t border-gray-100 dark:border-zinc-800">
        <div className={`grid ${columns.length > 1 ? "sm:grid-cols-2 sm:divide-x" : ""} divide-gray-100 dark:divide-zinc-800`}>
          {columns.map((column, c) => (
            <table key={c} className="w-full text-xs">
              {c === 0 && <caption className="sr-only">Parcelamento no cartão de crédito</caption>}
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800/80">
                {column.map((o) => (
                  <tr key={o.installments} className={o.interestFree ? "bg-emerald-50/60 dark:bg-emerald-500/5" : ""}>
                    <th scope="row" className="w-10 py-1.5 pl-3.5 pr-1 text-left font-black text-gray-900 dark:text-white">{o.installments}x</th>
                    <td className="py-1.5 pr-2 font-mono font-semibold text-gray-900 dark:text-white">{formatBRL(o.amount)}</td>
                    <td className="py-1.5 pr-3.5 text-right">
                      {o.interestFree
                        ? <span className="font-bold text-emerald-700 dark:text-emerald-400">sem juros</span>
                        : <span className="text-gray-500 dark:text-zinc-400"><span className="font-mono">{formatBRL(o.total)}</span></span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
        <p className="border-t border-gray-100 px-3.5 py-2 text-[11px] leading-snug text-gray-500 dark:border-zinc-800 dark:text-zinc-500">
          Cartão de crédito pelo Mercado Pago.
          {free.length > 1 && firstPaid ? ` Até ${topFree.installments}x a loja assume os juros; a partir de ${firstPaid.installments}x, valem os juros do cartão (total na coluna da direita).` : ""}
          {!firstPaid ? " Todas as parcelas sem juros." : ""}
          {free.length <= 1 && firstPaid ? " Total com juros na coluna da direita." : ""}
        </p>
      </div>
    </div>
  );
}
