import "server-only";
import { unstable_cache } from "next/cache";
import type { InstallmentPlan } from "@/lib/installments";
import { getMpRuntime, getMpSettings } from "./mp-settings";

export { installmentOptions, maxInstallmentOption, maxInterestFreeOption, type InstallmentOption, type InstallmentPlan } from "@/lib/installments";

/**
 * Tabela de juros do parcelamento no cartão, vinda do Mercado Pago (o que o cliente paga de verdade no checkout).
 * O Mercado Pago aplica a taxa conforme a configuração da conta: parcelas que a loja absorve vêm com taxa 0 ("sem juros").
 * A taxa é um percentual sobre o valor (não depende do preço), então uma consulta serve para todos os produtos.
 */

const REFERENCE_AMOUNT = 1000;
const REFERENCE_BRAND = "visa";

async function fetchRates(): Promise<number[]> {
  const rt = await getMpRuntime();
  if (rt.mode !== "live" || !rt.accessToken) throw new Error("Mercado Pago sem credenciais reais.");
  const url = `${rt.apiBase}/v1/payment_methods/installments?amount=${REFERENCE_AMOUNT}&payment_method_id=${REFERENCE_BRAND}&payment_type_id=credit_card`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${rt.accessToken}` }, signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!response.ok) throw new Error(`Mercado Pago respondeu HTTP ${response.status}.`);
  const data = (await response.json()) as { payer_costs?: { installments: number; installment_rate: number }[] }[];
  const costs = data?.[0]?.payer_costs ?? [];
  if (costs.length === 0) throw new Error("Mercado Pago não devolveu parcelas.");
  const top = Math.max(...costs.map((c) => c.installments));
  const rates: number[] = [];
  for (let n = 1; n <= top; n++) {
    const cost = costs.find((c) => c.installments === n);
    // Parcela que o gateway não oferece fica marcada como -1 e some da tabela.
    rates.push(cost ? Number(cost.installment_rate) || 0 : -1);
  }
  return rates;
}

// Guarda por 1 hora entre todas as instâncias (mudança na conta do Mercado Pago aparece em até 1h). Erro não entra no cache (a próxima visita tenta de novo).
const cachedRates = unstable_cache(fetchRates, ["mp-installment-rates-v1"], { revalidate: 3600, tags: ["mp-installments"] });

export async function getInstallmentPlan(): Promise<InstallmentPlan> {
  const settings = await getMpSettings();
  const max = settings.methods.credit_card ? settings.maxInstallments : 1;
  try {
    const rates = await cachedRates();
    return { rates, max, source: "gateway" };
  } catch (e) {
    console.warn("[installments]", e instanceof Error ? e.message : e);
    return { rates: Array.from({ length: max }, () => 0), max, source: "fallback" };
  }
}
