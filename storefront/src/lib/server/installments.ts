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
  // Consultar as condições é uma operação de leitura e também funciona com
  // credencial de teste; não é necessário habilitar cobranças reais para isso.
  if (!rt.accessToken) throw new Error("Mercado Pago sem Access Token.");
  const url = `${rt.apiBase}/v1/payment_methods/installments?amount=${REFERENCE_AMOUNT}&payment_method_id=${REFERENCE_BRAND}&payment_type_id=credit_card`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${rt.accessToken}` }, signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!response.ok) throw new Error(`Mercado Pago respondeu HTTP ${response.status}.`);
  const data = (await response.json()) as { payer_costs?: { installments: number; installment_rate?: number; total_amount?: number; installment_amount?: number }[] }[];
  const costs = data?.[0]?.payer_costs ?? [];
  if (costs.length === 0) throw new Error("Mercado Pago não devolveu parcelas.");
  const top = Math.max(...costs.map((c) => c.installments));
  const rates: number[] = [];
  for (let n = 1; n <= top; n++) {
    const cost = costs.find((c) => c.installments === n);
    // Parcela que o gateway não oferece fica marcada como -1 e some da tabela.
    if (!cost) {
      rates.push(-1);
      continue;
    }
    // O total/valor da parcela é a fonte de verdade do que o cliente paga.
    // `installment_rate` pode vir zerado em algumas contas mesmo quando o
    // gateway já devolve um total diferente do preço à vista.
    const total = Number(cost.total_amount);
    const installment = Number(cost.installment_amount);
    const gatewayRate = Number(cost.installment_rate);
    const rate = total > 0
      ? Math.max(0, ((total / REFERENCE_AMOUNT) - 1) * 100)
      : installment > 0
        ? Math.max(0, ((installment * n / REFERENCE_AMOUNT) - 1) * 100)
        : Math.max(0, gatewayRate || 0);
    rates.push(Math.round(rate * 10000) / 10000);
  }
  return rates;
}

// Guarda por 5 minutos entre as instâncias para refletir rapidamente mudanças
// na configuração do Mercado Pago. A chave versionada também descarta a tabela
// antiga que podia permanecer por até 1 hora.
const cachedRates = unstable_cache(fetchRates, ["mp-installment-rates-v2"], { revalidate: 300, tags: ["mp-installments"] });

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
