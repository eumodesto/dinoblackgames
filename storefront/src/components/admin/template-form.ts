import { installmentsFor, templateDefault, type VariantTemplate } from "@/lib/variant-templates";
import type { OptionDef, VariantRow } from "./variant-form";

const money = (v: number | null | undefined) => (v == null ? "" : String(v));

/** O modelo (e o preço padrão) que vale para uma linha do produto: o primeiro modelo ligado que tem preço para ela. */
export function templateFor(row: VariantRow, options: OptionDef[], templates: VariantTemplate[]) {
  const ids = [...new Set(options.map((o) => o.templateId).filter(Boolean))] as string[];
  for (const id of ids) {
    const t = templates.find((x) => x.id === id);
    const def = t ? templateDefault(t, row.options) : null;
    if (t && def) return { template: t, def };
  }
  return null;
}

/** Linhas sem preço personalizado recebem preço, riscado, Pix e parcelas do modelo. */
export function withTemplatePrices(rows: VariantRow[], options: OptionDef[], templates: VariantTemplate[]): VariantRow[] {
  if (!options.some((o) => o.templateId) || !templates.length) return rows;
  return rows.map((row) => {
    if (row.priceCustom) return row;
    const hit = templateFor(row, options, templates);
    if (!hit) return row;
    const next = { price: money(hit.def.price), compareAt: money(hit.def.compareAt), cashPrice: money(hit.def.cashPrice), maxInstallments: String(installmentsFor(hit.template.pricing).maxInstallments) };
    return next.price === row.price && next.compareAt === row.compareAt && next.cashPrice === row.cashPrice && next.maxInstallments === row.maxInstallments ? row : { ...row, ...next };
  });
}

/** Mudou algum preço de uma linha que segue o modelo? Então ela vira personalizada. */
export function markCustom(row: VariantRow, patch: Partial<VariantRow>, options: OptionDef[], templates: VariantTemplate[]): Partial<VariantRow> {
  const touched = (["price", "compareAt", "cashPrice"] as const).some((k) => k in patch && patch[k] !== row[k]);
  return touched && !row.priceCustom && templateFor(row, options, templates) ? { ...patch, priceCustom: true } : patch;
}
