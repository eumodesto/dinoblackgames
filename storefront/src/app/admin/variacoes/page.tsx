import Link from "next/link";
import { Layers } from "lucide-react";
import { listTemplates, templatesSupported } from "@/lib/server/variant-templates";

export const dynamic = "force-dynamic";

const combos = (options: { display: string; values: unknown[] }[]) =>
  options.filter((o) => o.display !== "multiselect").reduce((n, o) => n * Math.max(1, o.values.length), 1);

/** Modelos de variação: opções e preços configurados uma vez e usados em vários produtos. */
export default async function VariantTemplatesPage() {
  const supported = await templatesSupported();
  const templates = supported ? await listTemplates() : [];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-black text-white">Modelos de variação</h1>
          <p className="mt-1 text-sm text-zinc-500">Configure as variações de um tipo de produto uma vez e use em quantos produtos quiser.</p>
        </div>
        {supported && <Link href="/admin/variacoes/novo" className="rounded-xl bg-dino-red px-4 py-2.5 text-sm font-bold text-white transition hover:bg-dino-red-hover">Novo modelo</Link>}
      </div>

      {!supported ? (
        <p className="gd-panel text-sm text-zinc-400">Atualize o banco (migration 20261207000034) para usar os modelos de variação.</p>
      ) : templates.length === 0 ? (
        <div className="gd-panel grid justify-items-center gap-3 py-12 text-center">
          <Layers aria-hidden="true" className="h-7 w-7 text-zinc-500" />
          <p className="max-w-md text-sm text-zinc-400">Nenhum modelo ainda. Crie um, como &quot;Play3&quot; com Cor e Armazenamento, e escolha-o ao cadastrar o produto.</p>
          <Link href="/admin/variacoes/novo" className="gd-secondary">Criar o primeiro modelo</Link>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <li key={t.id}>
              <Link href={`/admin/variacoes/${t.id}`} className="gd-panel block h-full transition hover:ring-1 hover:ring-dino-red/60">
                <div className="flex items-start justify-between gap-2">
                  <strong className="text-base text-white">{t.name}</strong>
                  <span className="shrink-0 text-[11px] font-semibold text-zinc-500">{t.products} produto{t.products === 1 ? "" : "s"}</span>
                </div>
                <ul className="mt-2 space-y-1 text-xs text-zinc-400">
                  {t.options.map((o) => (
                    <li key={o.code} className="truncate"><span className="font-semibold text-zinc-300">{o.name}:</span> {o.values.map((v) => v.label).join(", ")}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-zinc-500">{combos(t.options)} combinaç{combos(t.options) === 1 ? "ão" : "ões"} · {t.variants.filter((v) => v.price != null).length} com preço padrão</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
