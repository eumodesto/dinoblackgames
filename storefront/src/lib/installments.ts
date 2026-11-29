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

export type InstallmentOption = {
  installments: number;
  /** Juros (%) que o cliente paga nesta parcela (0 = sem juros). */
  rate: number;
  amount: number;
  total: number;
  interestFree: boolean;
  /** Sem juros porque a loja assume (o gateway cobraria juros nesta parcela). */
  storePays: boolean;
};

/**
 * Opções de parcelamento para um valor, respeitando o limite do produto e o da loja.
 * interestFree = até quantas parcelas a loja assume os juros (cadastro do produto): nelas o cliente paga só o preço.
 */
export function installmentOptions(plan: InstallmentPlan, price: number, productMax = 12, interestFree = 0): InstallmentOption[] {
  const limit = Math.min(plan.max, productMax, plan.rates.length);
  const out: InstallmentOption[] = [];
  for (let n = 1; n <= limit; n++) {
    const gateway = plan.rates[n - 1];
    if (!(gateway >= 0)) continue;
    const storePays = n <= interestFree && gateway > 0;
    const rate = n <= interestFree ? 0 : gateway;
    const total = Math.round(price * (1 + rate / 100) * 100) / 100;
    out.push({ installments: n, rate, amount: Math.round((total / n) * 100) / 100, total, interestFree: rate === 0, storePays });
  }
  return out;
}

/** A maior parcela possível para o valor (a que o card mostra). */
export function maxInstallmentOption(plan: InstallmentPlan, price: number, productMax = 12, interestFree = 0): InstallmentOption | null {
  const options = installmentOptions(plan, price, productMax, interestFree);
  return options.length > 1 ? options[options.length - 1] : null;
}

/** A maior parcela sem juros (para o selo "até Nx sem juros"); null se não houver ao menos 2x sem juros. */
export function maxInterestFreeOption(plan: InstallmentPlan, price: number, productMax = 12, interestFree = 0): InstallmentOption | null {
  const free = installmentOptions(plan, price, productMax, interestFree).filter((o) => o.interestFree && o.installments > 1);
  return free.length ? free[free.length - 1] : null;
}
