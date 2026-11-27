import type { OptionDisplay, OptionValueDef } from "@/lib/variant-options";

/** Uma opção no formulário do produto (Cor, Armazenamento, Desbloqueio…). */
export type OptionDef = { code: string; name: string; display: OptionDisplay; values: OptionValueDef[]; draft: string; custom?: boolean };

/** Uma combinação vendável (preço e estoque próprios). */
export type VariantRow = {
  key: string; id?: string; sku?: string; options: Record<string, string>;
  price: string; compareAt: string; cashPrice: string; imageUrl: string; stock: string; minStock: string; maxInstallments: string;
};

export const variantKey = (options: Record<string, string>) => JSON.stringify(Object.entries(options).sort(([a], [b]) => a.localeCompare(b)));
export const emptyVariant = (): VariantRow => ({ key: "single", options: {}, price: "", compareAt: "", cashPrice: "", imageUrl: "", stock: "0", minStock: "0", maxInstallments: "10" });

/** Opções que geram combinações (adicionais ficam de fora). */
export const combinable = (options: OptionDef[]) => options.filter((o) => o.display !== "multiselect" && o.name.trim() && o.values.length);

/** Todas as combinações das opções (Condição × Armazenamento…), mantendo preço/estoque já digitados. */
export function combine(options: OptionDef[], previous: VariantRow[]): VariantRow[] {
  const usable = combinable(options);
  if (usable.length === 0) return [previous[0] ? { ...previous[0], key: "single", options: {} } : emptyVariant()];
  let combos: Record<string, string>[] = [{}];
  for (const option of usable) combos = combos.flatMap((base) => option.values.map((value) => ({ ...base, [option.code]: value.label })));
  const byKey = new Map(previous.map((v) => [variantKey(v.options), v]));
  const template = previous[0];
  return combos.map((combo) => {
    const key = variantKey(combo);
    return byKey.get(key) ?? { ...emptyVariant(), key, options: combo, price: template?.price ?? "", maxInstallments: template?.maxInstallments ?? "10" };
  });
}

export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
