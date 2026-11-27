"use client";

import type { VariantRow } from "./variant-form";

type DimField = "weightGrams" | "heightMm" | "widthMm" | "lengthMm";

/** Campo do formulário → coluna em product_variants. */
export const DIM_FIELDS: [DimField, string][] = [
  ["weightGrams", "weight_grams"],
  ["heightMm", "height_mm"],
  ["widthMm", "width_mm"],
  ["lengthMm", "length_mm"],
];

const TITLES: Record<DimField, string> = { weightGrams: "Peso (g)", heightMm: "Altura (mm)", widthMm: "Largura (mm)", lengthMm: "Compr. (mm)" };
const cell = "h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-dino-red";

/**
 * Medidas por variação (opcional). Vazio = usa as medidas do produto, mostradas como dica no campo.
 * Útil quando uma edição vem com caixa maior (ex.: bundle com dois controles).
 */
export default function VariantDimensions({ variants, defaults, onPatch }: {
  variants: VariantRow[];
  defaults: Record<string, string>;
  onPatch: (key: string, patch: Partial<VariantRow>) => void;
}) {
  const name = (v: VariantRow) => Object.values(v.options).join(" · ") || "Produto";
  const custom = variants.filter((v) => DIM_FIELDS.some(([f]) => v[f])).length;
  return (
    <details className="md:col-span-4 rounded-xl border border-zinc-800 bg-zinc-950/40" open={custom > 0}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-zinc-200">
        Medidas por variação <span className="font-normal text-zinc-500">· opcional{custom ? ` · ${custom} com medida própria` : ""}</span>
      </summary>
      <div className="overflow-x-auto px-4 pb-4">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-zinc-500">
              <th className="py-2 pr-2 font-bold">Variação</th>
              {DIM_FIELDS.map(([f]) => <th key={f} className="py-2 pr-2 font-bold">{TITLES[f]}</th>)}
            </tr>
          </thead>
          <tbody>
            {variants.map((v) => (
              <tr key={v.key} className="border-t border-zinc-800">
                <td className="py-2 pr-2 text-zinc-300">{name(v)}</td>
                {DIM_FIELDS.map(([f]) => (
                  <td key={f} className="py-2 pr-2">
                    <input
                      aria-label={`${TITLES[f]} de ${name(v)}`}
                      className={cell}
                      type="number"
                      min="0"
                      placeholder={defaults[f] || "Padrão"}
                      value={v[f] ?? ""}
                      onChange={(e) => onPatch(v.key, { [f]: e.target.value })}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-zinc-500">Deixe vazio para usar as medidas do produto acima.</p>
      </div>
    </details>
  );
}
