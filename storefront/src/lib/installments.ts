/**
 * Parcelamento no cartão (sem dependências de servidor: a página do produto calcula no navegador ao trocar de variação).
 * A tabela de juros vem do Mercado Pago (src/lib/server/installments.ts).
 */
export type InstallmentPlan = {
  /** rates[n - 1] = juros (%) sobre o valor em n parcelas; -1 = parcela que o gateway não oferece. */
  rates: number[];
  /** Máximo de parcelas permitido no checkout (Configurações → Mercado Pago). */
  max: number;
  /** De onde veio: o gateway, ou a regra antiga (sem juros) quando o gateway não respondeu. */
  source: "gateway" | "fallback";
};

export type InstallmentOption = { installments: number; rate: number; amount: number; total: number; interestFree: boolean };

/** Opções de parcelamento para um valor, respeitando o limite do produto e o da loja. */
export function installmentOptions(plan: InstallmentPlan, price: number, productMax = 12): InstallmentOption[] {
  const limit = Math.min(plan.max, productMax, plan.rates.length);
  const out: InstallmentOption[] = [];
  for (let n = 1; n <= limit; n++) {
    const rate = plan.rates[n - 1];
    if (!(rate >= 0)) continue;
    const total = Math.round(price * (1 + rate / 100) * 100) / 100;
    out.push({ installments: n, rate, amount: Math.round((total / n) * 100) / 100, total, interestFree: rate === 0 });
  }
  return out;
}

/** A maior parcela possível para o valor (a que o card mostra). */
export function maxInstallmentOption(plan: InstallmentPlan, price: number, productMax = 12): InstallmentOption | null {
  const options = installmentOptions(plan, price, productMax);
  return options.length > 1 ? options[options.length - 1] : null;
}
