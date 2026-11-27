"use client";

import { useEffect, useState } from "react";

export type PickedMedia = { url: string; alt: string; width: number | null; height: number | null };
type Asset = PickedMedia & { id: string; name: string };

/** Janela para escolher imagens já enviadas (Galeria). Com `multiple`, marca várias e confirma de uma vez. */
export function MediaPicker({ open, onClose, onPick, multiple = false }: { open: boolean; onClose: () => void; onPick: (items: PickedMedia[]) => void; multiple?: boolean }) {
  const [items, setItems] = useState<Asset[]>([]);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [perPage, setPerPage] = useState(48);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<Asset[]>([]);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(q); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true); setError("");
    const params = new URLSearchParams({ pagina: String(page) });
    if (query.trim()) params.set("q", query.trim());
    fetch(`/api/admin/media?${params}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Não foi possível carregar a galeria.");
        if (alive) { setItems(data.items); setTotal(data.total); setPerPage(data.perPage); }
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [open, page, query]);

  useEffect(() => {
    if (!open) { setChosen([]); return; }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const pick = (a: Asset) => {
    if (!multiple) { onPick([a]); onClose(); return; }
    setChosen((c) => (c.some((x) => x.id === a.id) ? c.filter((x) => x.id !== a.id) : [...c, a]));
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Escolher da galeria" className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-white">Escolher da galeria</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg px-2 text-xl leading-none text-zinc-400 hover:text-white">×</button>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pelo nome do arquivo ou descrição" aria-label="Buscar imagens" autoFocus className="h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red sm:max-w-sm" />
          <p role="status" className="text-xs text-zinc-500">{loading ? "Carregando…" : error || `${total} ${total === 1 ? "imagem" : "imagens"}`}</p>
        </div>
        <ul className="grid min-h-0 flex-1 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4 md:grid-cols-6">
          {items.map((a) => {
            const on = chosen.some((x) => x.id === a.id);
            return (
              <li key={a.id}>
                <button type="button" onClick={() => pick(a)} aria-pressed={multiple ? on : undefined} title={a.name} className={`relative block aspect-square w-full overflow-hidden rounded-lg border-2 bg-zinc-950 transition ${on ? "border-dino-red" : "border-transparent hover:border-zinc-500"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- miniatura no admin */}
                  <img src={a.url} alt={a.alt} loading="lazy" className="h-full w-full object-cover" />
                  {on && <span className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-dino-red text-xs font-black text-white">{chosen.findIndex((x) => x.id === a.id) + 1}</span>}
                </button>
              </li>
            );
          })}
          {!loading && items.length === 0 && <li className="col-span-full py-10 text-center text-sm text-zinc-500">Nenhuma imagem encontrada.</li>}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {pages > 1 ? (
            <div className="flex items-center gap-2 text-xs">
              <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-zinc-700 px-3 py-1.5 font-bold text-zinc-300 disabled:opacity-40">Anterior</button>
              <span className="text-zinc-400">{page} de {pages}</span>
              <button type="button" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-zinc-700 px-3 py-1.5 font-bold text-zinc-300 disabled:opacity-40">Próxima</button>
            </div>
          ) : <span />}
          {multiple && (
            <button type="button" disabled={chosen.length === 0} onClick={() => { onPick(chosen); onClose(); }} className="h-10 rounded-xl bg-dino-red px-5 text-sm font-bold text-white hover:bg-dino-red-hover disabled:opacity-50">
              {chosen.length > 1 ? `Adicionar ${chosen.length} imagens` : "Adicionar imagem"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
