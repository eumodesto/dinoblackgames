"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, Eye, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { GooeyFilter } from "@/components/ui/liquid-toggle";
import { BulkEditPanel } from "./BulkEditPanel";
import { ProductStatusCell } from "./ProductStatusCell";

export type ProductRow = { id: string; slug: string; name: string; sku: string; condition: string; categoryName: string; price: number; available: number; status: string; image: string | null };

const CONDITION_LABEL: Record<string, string> = { novo: "Novo", seminovo: "Seminovo", raridade: "Raridade", pre_venda: "Pré-venda" };
const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Lista de produtos com seleção múltipla e edição em lote (preço, promoção, publicação, categoria e mais). */
export function ProductsTable({ products, categories }: { products: ProductRow[]; categories: { id: string; label: string }[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState(false);
  const [notice, setNotice] = useState("");
  const master = useRef<HTMLInputElement>(null);
  const ids = useMemo(() => products.map((p) => p.id), [products]);
  const chosen = ids.filter((id) => selected.has(id)); // só o que está na página atual
  const all = chosen.length === ids.length && ids.length > 0;

  // A seleção vale para a página aberta: mudou o filtro ou a página, recomeça.
  const signature = ids.join(",");
  useEffect(() => { setSelected(new Set()); setPanel(false); }, [signature]);
  useEffect(() => { if (master.current) master.current.indeterminate = chosen.length > 0 && !all; }, [chosen.length, all]);

  const toggle = (id: string) => setSelected((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const toggleAll = () => setSelected(all ? new Set() : new Set(ids));
  const box = "h-4 w-4 cursor-pointer accent-[#da2230]";
  const [duplicating, setDuplicating] = useState<string | null>(null);
  const [error, setError] = useState("");

  // Exclusão (uma linha ou a seleção): primeiro conta o que sai de vez e o que só pode ser arquivado; depois confirma.
  type DeleteCheck = { found: number; deletable: number; archived: { id: string; name: string; reason: "sold" | "kit" }[] };
  const [toDelete, setToDelete] = useState<ProductRow[] | null>(null);
  const [check, setCheck] = useState<DeleteCheck | null>(null);
  const [deleting, setDeleting] = useState(false);
  const checkRun = useRef(0); // só vale a resposta da última conferência (cancelar e abrir outra não mistura)
  const closeDelete = () => { checkRun.current++; setToDelete(null); setCheck(null); };
  async function askDelete(rows: ProductRow[]) {
    setNotice(""); setError(""); setPanel(false);
    setToDelete(rows); setCheck(null);
    const run = ++checkRun.current;
    try {
      const res = await fetch("/api/admin/products/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: rows.map((r) => r.id), dryRun: true }) });
      const data = await res.json().catch(() => ({}));
      if (run !== checkRun.current) return;
      if (!res.ok) throw new Error(data.error ?? "Não foi possível conferir os produtos.");
      setCheck(data);
    } catch (e) {
      if (run !== checkRun.current) return;
      setToDelete(null);
      setError(e instanceof Error ? e.message : "Não foi possível conferir os produtos.");
    }
  }
  async function confirmDelete() {
    if (!toDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/admin/products/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: toDelete.map((r) => r.id) }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Não foi possível excluir.");
      const parts = [
        data.deleted ? `${data.deleted} produto${data.deleted === 1 ? " excluído" : "s excluídos"}` : "",
        data.archived ? `${data.archived} arquivado${data.archived === 1 ? "" : "s"} (já vendido${data.archived === 1 ? "" : "s"} ou em kit)` : "",
      ].filter(Boolean);
      setNotice(`${parts.join(" e ")}.`);
      closeDelete(); setSelected(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível excluir.");
    } finally {
      setDeleting(false);
    }
  }
  const one = toDelete?.length === 1 ? toDelete[0] : null;

  async function duplicate(p: ProductRow) {
    if (duplicating) return;
    setDuplicating(p.id);
    setError("");
    try {
      const res = await fetch(`/api/admin/products/${p.id}/duplicate`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Não foi possível duplicar.");
      // Abre a cópia (rascunho) para ajustar nome, fotos e estoque antes de publicar.
      router.push(`/admin/produtos/${data.id}?copia=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível duplicar.");
      setDuplicating(null);
    }
  }

  return (
    <div className="space-y-3">
      <GooeyFilter />
      {notice && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm font-semibold text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm font-semibold text-red-300">{error}</p>}

      {chosen.length > 0 && (
        <div className="sticky top-[calc(var(--gd-sticky-top,69px)+58px)] z-20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dino-red/40 bg-zinc-900/95 px-4 py-3 shadow-xl backdrop-blur">
            <p className="text-sm font-bold text-white">{chosen.length} selecionado{chosen.length === 1 ? "" : "s"}{all && ids.length > 1 ? " (a página toda)" : ""}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { setNotice(""); setPanel((v) => !v); }} aria-expanded={panel} className="h-10 rounded-xl bg-dino-red px-4 text-sm font-bold text-white hover:bg-dino-red-hover">{panel ? "Fechar edição" : "Editar em lote"}</button>
              <button type="button" onClick={() => void askDelete(products.filter((p) => selected.has(p.id)))} className="inline-flex h-10 items-center gap-2 rounded-xl border border-red-500/40 px-4 text-sm font-bold text-red-300 hover:bg-red-500/10 hover:text-red-200"><Trash2 size={15} aria-hidden />Excluir</button>
              <button type="button" onClick={() => setSelected(new Set())} className="h-10 rounded-xl border border-zinc-700 px-4 text-sm font-bold text-zinc-200 hover:text-white">Limpar seleção</button>
            </div>
          </div>
          {panel && (
            <BulkEditPanel
              ids={chosen}
              categories={categories}
              onClose={() => setPanel(false)}
              onDone={(message) => { setNotice(message); setPanel(false); setSelected(new Set()); router.refresh(); }}
            />
          )}
        </div>
      )}

      {toDelete && (
        <div role="alertdialog" aria-labelledby="del-title" aria-describedby="del-text" className="sticky top-[calc(var(--gd-sticky-top,69px)+58px)] z-30 rounded-2xl border border-red-500/40 bg-zinc-900/95 p-4 shadow-xl backdrop-blur">
          <p id="del-title" className="text-sm font-bold text-white">{one ? `Excluir "${one.name}"?` : `Excluir ${toDelete.length} produtos?`}</p>
          <div id="del-text" className="mt-1 space-y-1 text-xs leading-5 text-zinc-400">
            {!check ? <p>Conferindo pedidos e kits…</p> : (
              <>
                {check.deletable > 0 && <p><strong className="text-red-300">{check.deletable === check.found && one ? "Ele sai" : `${check.deletable} sa${check.deletable === 1 ? "i" : "em"}`} de vez</strong>, com variações, fotos do produto e estoque. Não dá para desfazer.</p>}
                {check.archived.length > 0 && (
                  <p><strong className="text-amber-300">{check.archived.length === 1 && one ? "Ele vai" : `${check.archived.length} ${check.archived.length === 1 ? "vai" : "vão"}`} para Arquivados</strong> em vez de sair: {check.archived.length === 1 ? (check.archived[0].reason === "sold" ? "já foi vendido" : "faz parte de um kit") : "já foram vendidos ou fazem parte de um kit"}, e o histórico dos pedidos depende {check.archived.length === 1 ? "dele" : "deles"}.
                    {!one && <span className="block text-zinc-500">{check.archived.slice(0, 4).map((a) => a.name).join(", ")}{check.archived.length > 4 ? ` e mais ${check.archived.length - 4}` : ""}</span>}
                  </p>
                )}
              </>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void confirmDelete()} disabled={!check || deleting} className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-bold text-white hover:bg-red-500 disabled:opacity-50">
              <Trash2 size={15} aria-hidden />{deleting ? "Excluindo…" : check && check.deletable === 0 ? "Arquivar" : "Excluir"}
            </button>
            <button type="button" onClick={closeDelete} disabled={deleting} className="h-10 rounded-xl border border-zinc-700 px-4 text-sm font-bold text-zinc-200 hover:text-white">Cancelar</button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-800 bg-zinc-900">
            <tr>
              <th className="w-10 py-3 pl-4"><input ref={master} type="checkbox" checked={all} onChange={toggleAll} aria-label="Selecionar todos os produtos da página" className={box} /></th>
              <th className="px-4 py-3 font-bold text-zinc-400">Produto</th>
              <th className="hidden px-4 py-3 font-bold text-zinc-400 xl:table-cell">SKU</th>
              <th className="hidden px-4 py-3 font-bold text-zinc-400 lg:table-cell">Categoria</th>
              <th className="px-4 py-3 font-bold text-zinc-400">Preço</th>
              <th className="hidden px-4 py-3 font-bold text-zinc-400 sm:table-cell">Estoque</th>
              <th className="px-4 py-3 font-bold text-zinc-400">Na loja</th>
              <th className="w-12 py-3 pr-2 text-right font-bold text-zinc-400 lg:w-36 lg:pr-4"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800 bg-zinc-950">
            {products.length === 0 && <tr><td colSpan={8}className="px-4 py-10 text-center text-zinc-500">Nenhum produto encontrado.</td></tr>}
            {products.map((p) => (
              <tr key={p.id} className={`transition ${selected.has(p.id) ? "bg-dino-red/5" : "hover:bg-zinc-900/50"}`}>
                <td className="w-10 py-3 pl-4"><input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Selecionar ${p.name}`} className={box} /></td>
                <td className="p-0">
                  <Link href={`/admin/produtos/${p.id}`} aria-label={`Editar ${p.name}`} className="flex min-w-0 items-center gap-3 px-4 py-3 hover:text-dino-red">
                    {p.image ? <Image src={p.image} alt="" width={40} height={40} className="h-10 w-10 rounded-lg bg-zinc-900 object-cover" /> : <div className="h-10 w-10 rounded-lg bg-zinc-800" />}
                    <div><div className="font-semibold text-white">{p.name}</div><div className="text-xs text-zinc-500">{CONDITION_LABEL[p.condition] ?? p.condition}</div></div>
                  </Link>
                </td>
                <td className="hidden px-4 py-3 font-mono text-xs text-zinc-500 xl:table-cell">{p.sku}</td>
                <td className="hidden px-4 py-3 text-zinc-400 lg:table-cell">{p.categoryName}</td>
                <td className="px-2 py-3 font-mono font-semibold text-white sm:px-4">{money(p.price)}</td>
                <td className="hidden px-4 py-3 sm:table-cell"><span className={`font-semibold ${p.available > 5 ? "text-emerald-400" : p.available > 0 ? "text-amber-400" : "text-red-400"}`}>{p.available}</span></td>
                <td className="px-2 py-3 sm:px-4"><ProductStatusCell id={p.id} name={p.name} status={p.status} /></td>
                <td className="py-3 pr-2 sm:pr-4">
                  {/* Em tela pequena os ícones ficam um sobre o outro, para a tabela caber sem cortar. */}
                  <div className="flex flex-col items-end justify-center gap-1.5 lg:flex-row lg:items-center lg:justify-end">
                    <a href={`/produto/${p.slug}?preview=1`} target="_blank" rel="noopener" title="Ver como o cliente vê" aria-label={`Ver ${p.name} como o cliente vê (abre em outra aba)`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-zinc-700 text-zinc-300 transition hover:border-dino-red hover:text-white">
                      <Eye size={16} aria-hidden />
                    </a>
                    <button type="button" onClick={() => void duplicate(p)} disabled={duplicating !== null} title="Duplicar como rascunho" aria-label={`Duplicar ${p.name} como rascunho`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-zinc-700 text-zinc-300 transition hover:border-dino-red hover:text-white disabled:opacity-50">
                      {duplicating === p.id ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-500 border-t-white" aria-hidden /> : <Copy size={16} aria-hidden />}
                    </button>
                    <button type="button" onClick={() => void askDelete([p])} disabled={deleting} title="Excluir" aria-label={`Excluir ${p.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-zinc-700 text-zinc-300 transition hover:border-red-500 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50">
                      <Trash2 size={16} aria-hidden />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
