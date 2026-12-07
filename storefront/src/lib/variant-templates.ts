import type { OptionDisplay } from "./variant-options";

/** Uma opção do modelo (Cor, Armazenamento…). O código fica fixo depois de salvo: é o elo com os produtos. */
export type TemplateOption = { code: string; name: string; display: OptionDisplay; values: { label: string; swatch?: string | null; price?: number }[] };
/**
 * Preços de uma combinação do modelo. O admin digita só o preço base; o resto sai das regras do modelo:
 * price = base − desconto, compareAt = base (riscado na loja quando há desconto), cashPrice = price − desconto do Pix.
 */
export type TemplateVariant = { options: Record<string, string>; base?: number | null; price: number | null; compareAt: number | null; cashPrice: number | null };

/** Desconto em porcentagem do valor ou em reais. */
export type PriceRule = { mode: "pct" | "fixed"; value: number };
/**
 * Parcelas: "gateway" segue o Mercado Pago (máximo da loja e juros do gateway); "custom" define o máximo e até
 * quantas parcelas a loja assume os juros (o cliente paga juros do gateway acima disso).
 */
export type InstallmentRule = { mode: "gateway" | "custom"; max: number; interestFree: number };
export type TemplatePricing = { discount: PriceRule; pix: PriceRule; installments: InstallmentRule };

export type VariantTemplate = { id: string; name: string; options: TemplateOption[]; variants: TemplateVariant[]; pricing: TemplatePricing; updatedAt: string; products: number };

export const defaultPricing = (): TemplatePricing => ({
  discount: { mode: "pct", value: 0 }, pix: { mode: "pct", value: 0 }, installments: { mode: "gateway", max: 12, interestFree: 0 },
});

const num = (v: unknown, max: number) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0; };
const rule = (r: unknown): PriceRule => {
  const o = (r ?? {}) as Record<string, unknown>;
  const mode = o.mode === "fixed" ? "fixed" : "pct";
  return { mode, value: Math.round(num(o.value, mode === "pct" ? 99 : 10_000_000) * 100) / 100 };
};

/** Lê as regras gravadas (ou vindas do formulário), com valores dentro dos limites. */
export function normalizePricing(raw: unknown): TemplatePricing {
  const o = (raw ?? {}) as Record<string, unknown>;
  const i = (o.installments ?? {}) as Record<string, unknown>;
  const max = Math.trunc(num(i.max ?? 12, 12)) || 1;
  return {
    discount: rule(o.discount), pix: rule(o.pix),
    installments: { mode: i.mode === "custom" ? "custom" : "gateway", max, interestFree: Math.min(max, Math.trunc(num(i.interestFree, 12))) },
  };
}

const cents = (n: number) => Math.round(n * 100) / 100;
const off = (value: number, r: PriceRule) => (r.value > 0 ? (r.mode === "pct" ? value * (r.value / 100) : r.value) : 0);

/** Preço de venda, preço riscado e preço no Pix a partir do preço base e das regras. */
export function computePrices(base: number | null, pricing: TemplatePricing): Pick<TemplateVariant, "price" | "compareAt" | "cashPrice"> {
  if (base == null || !(base > 0)) return { price: null, compareAt: null, cashPrice: null };
  const price = cents(Math.max(0, base - off(base, pricing.discount)));
  const cash = pricing.pix.value > 0 ? cents(price - off(price, pricing.pix)) : null;
  return { price, compareAt: price < base ? cents(base) : null, cashPrice: cash != null && cash > 0 && cash < price ? cash : null };
}

/** Preço padrão do modelo para uma combinação do produto (só as opções do modelo contam). */
export function templateDefault(t: Pick<VariantTemplate, "options" | "variants">, combo: Record<string, string>): TemplateVariant | null {
  const codes = t.options.filter((o) => o.display !== "multiselect").map((o) => o.code);
  if (!codes.every((c) => c in combo)) return null;
  return t.variants.find((v) => v.price != null && codes.every((c) => v.options[c] === combo[c])) ?? null;
}

/** Parcelas que o produto recebe do modelo: máximo por variação e até quantas a loja assume os juros. */
export function installmentsFor(pricing: TemplatePricing): { maxInstallments: number; interestFree: number } {
  return pricing.installments.mode === "custom"
    ? { maxInstallments: pricing.installments.max, interestFree: pricing.installments.interestFree }
    : { maxInstallments: 12, interestFree: 0 };
}
