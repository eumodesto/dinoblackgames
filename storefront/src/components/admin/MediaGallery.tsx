"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Asset = {
  id: string; url: string; path: string; name: string; alt: string; origin: string;
  width: number | null; height: number | null; bytes: number | null; createdAt: string; inUse: boolean;
};

const ORIGIN_LABEL: Record<string, string> = { produto: "Produto", categoria: "Categoria", destaque: "Destaque", banner: "Banner", galeria: "Galeria", outro: "Outra" };

const kb = (bytes: number | null) => (bytes == null ? "" : bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export default function MediaGallery() {
  const [items, setItems] = useState<Asset[]>([]);
  const [total, setTotal] = useState(0);
  const [perPage, setPerPage] = useState(48);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [selected, setSelected] = useState<Asset | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const synced = useRef(false);

  // A busca espera a pessoa parar de digitar.
  useEffect(() => {
    const t = setTimeout(() => { setQuery(q); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ pagina: String(page) });
    if (query.trim()) params.set("q", query.trim());
    // Ao abrir a página, sincroniza com todas as imagens que o site usa hoje.
    if (!synced.current) { params.set("sincronizar", "1"); synced.current = true; }
    try {
      const response = await fetch(`/api/admin/media?${params}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Não foi possível carregar a galeria.");
      setItems(data.items); setTotal(data.total); setPerPage(data.perPage);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Não foi possível carregar a galeria.");
    } finally {
      setLoading(false);
    }
  }, [page, query]);

  useEffect(() => { void load(); }, [load]);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true); setMessage(""); setDragging(false);
    const list = Array.from(files);
    try {
      // A rota aceita até 10 por vez: envia em lotes.
      for (let i = 0; i < list.length; i += 10) {
        const body = new FormData();
        body.set("name", "galeria");
        body.set("origin", "galeria");
        list.slice(i, i + 10).forEach((f) => body.append("files", f));
        const response = await fetch("/api/admin/uploads", { method: "POST", body });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "Falha no envio.");
      }
      setMessage(list.length === 1 ? "Imagem enviada." : `${list.length} imagens enviadas.`);
      setQ(""); setQuery(""); setPage(1);
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Falha no envio.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function copy(asset: Asset) {
    try {
      await navigator.clipboard.writeText(asset.url);
      setCopied(asset.id);
      setTimeout(() => setCopied((c) => (c === asset.id ? null : c)), 1800);
    } catch {
      window.prompt("Copie o link da imagem:", asset.url);
    }
  }

  async function saveAlt(asset: Asset, alt: string) {
    const response = await fetch(`/api/admin/media/${asset.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ alt }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return setMessage(data.error ?? "Não foi possível salvar a descrição.");
    setItems((list) => list.map((a) => (a.id === asset.id ? { ...a, alt } : a)));
    setSelected((s) => (s && s.id === asset.id ? { ...s, alt } : s));
    setMessage("Descrição salva.");
  }

  async function remove(asset: Asset) {
    if (!window.confirm(`Excluir "${asset.name}"? O arquivo é apagado do armazenamento e o link deixa de funcionar.`)) return;
    const response = await fetch(`/api/admin/media/${asset.id}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return setMessage(data.error ?? "Não foi possível excluir.");
    setSelected(null);
    setMessage("Imagem excluída.");
    await load();
  }

  const pages = Math.max(1, Math.ceil(total / perPage));

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files); }}
        className={`flex flex-wrap items-center gap-3 rounded-2xl border border-dashed p-5 transition ${dragging ? "border-dino-red bg-dino-red/10" : "border-zinc-700 bg-zinc-900/60"}`}
      >
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(e.target.files)} />
        <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="h-11 rounded-xl bg-dino-red px-5 text-sm font-bold text-white transition hover:bg-dino-red-hover disabled:opacity-50">
          {uploading ? "Enviando…" : "Enviar imagens"}
        </button>
        <span className="text-sm text-zinc-400">ou arraste para cá. JPG, PNG ou WebP até 4 MB; viram WebP otimizado.</span>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pelo nome do arquivo ou descrição" aria-label="Buscar imagens" className="h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red sm:max-w-sm" />
        <p role="status" className="text-xs text-zinc-500">{loading ? "Carregando…" : `${total} ${total === 1 ? "imagem" : "imagens"}`}{message && ` · ${message}`}</p>
      </div>

      {!loading && items.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-10 text-center text-sm text-zinc-500">Nenhuma imagem encontrada.</div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {items.map((a) => (
            <li key={a.id} className="group overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/60">
              <button type="button" onClick={() => setSelected(a)} className="relative block aspect-square w-full overflow-hidden bg-zinc-950" aria-label={`Detalhes de ${a.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- miniatura no admin */}
                <img src={a.url} alt={a.alt} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                <span className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${a.inUse ? "bg-emerald-500/90 text-white" : "bg-zinc-800/90 text-zinc-300"}`}>{a.inUse ? "Em uso" : "Sem uso"}</span>
              </button>
              <div className="space-y-2 p-2.5">
                <p className="truncate text-xs font-semibold text-zinc-200" title={a.name}>{a.name}</p>
                <p className="text-[11px] text-zinc-500">{ORIGIN_LABEL[a.origin] ?? a.origin}{a.width ? ` · ${a.width}×${a.height}` : ""}{a.bytes ? ` · ${kb(a.bytes)}` : ""}</p>
                <button type="button" onClick={() => void copy(a)} className="h-8 w-full rounded-lg border border-zinc-700 text-xs font-bold text-zinc-200 transition hover:border-dino-red hover:text-white">
                  {copied === a.id ? "Link copiado!" : "Copiar link"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)} className="rounded-xl border border-zinc-700 px-4 py-2 font-bold text-zinc-300 disabled:opacity-40">Anterior</button>
          <span className="text-zinc-400">Página {page} de {pages}</span>
          <button type="button" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)} className="rounded-xl border border-zinc-700 px-4 py-2 font-bold text-zinc-300 disabled:opacity-40">Próxima</button>
        </div>
      )}

      {selected && <MediaDetails asset={selected} copied={copied === selected.id} onClose={() => setSelected(null)} onCopy={() => void copy(selected)} onSaveAlt={(alt) => void saveAlt(selected, alt)} onDelete={() => void remove(selected)} />}
    </div>
  );
}

function MediaDetails({ asset, copied, onClose, onCopy, onSaveAlt, onDelete }: { asset: Asset; copied: boolean; onClose: () => void; onCopy: () => void; onSaveAlt: (alt: string) => void; onDelete: () => void }) {
  const [alt, setAlt] = useState(asset.alt);
  useEffect(() => setAlt(asset.alt), [asset]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Imagem ${asset.name}`} className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div className="grid max-h-[90vh] w-full max-w-4xl gap-5 overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-5 md:grid-cols-[1.2fr_1fr]" onClick={(e) => e.stopPropagation()}>
        <div className="grid place-items-center overflow-hidden rounded-xl bg-zinc-950">
          {/* eslint-disable-next-line @next/next/no-img-element -- pré-visualização no admin */}
          <img src={asset.url} alt={asset.alt} className="max-h-[70vh] w-full object-contain" />
        </div>
        <div className="space-y-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <p className="break-all font-semibold text-white">{asset.name}</p>
            <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg px-2 text-lg leading-none text-zinc-400 hover:text-white">×</button>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-zinc-400">
            <dt>Origem</dt><dd className="text-zinc-200">{ORIGIN_LABEL[asset.origin] ?? asset.origin}</dd>
            {asset.width && <><dt>Tamanho</dt><dd className="text-zinc-200">{asset.width}×{asset.height} px</dd></>}
            {asset.bytes && <><dt>Peso</dt><dd className="text-zinc-200">{kb(asset.bytes)}</dd></>}
            <dt>Enviada em</dt><dd className="text-zinc-200">{new Date(asset.createdAt).toLocaleString("pt-BR")}</dd>
            <dt>Uso</dt><dd className={asset.inUse ? "text-emerald-400" : "text-zinc-200"}>{asset.inUse ? "Em uso no site" : "Não está em uso"}</dd>
          </dl>
          <label className="block text-xs font-bold uppercase tracking-wide text-zinc-400">Link da imagem
            <input readOnly value={asset.url} onFocus={(e) => e.currentTarget.select()} className="mt-1 h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 font-mono text-[11px] text-zinc-200" />
          </label>
          <button type="button" onClick={onCopy} className="h-10 w-full rounded-xl bg-dino-red text-sm font-bold text-white hover:bg-dino-red-hover">{copied ? "Link copiado!" : "Copiar link"}</button>
          <label className="block text-xs font-bold uppercase tracking-wide text-zinc-400">Descrição (texto alternativo)
            <input value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={300} placeholder="Ex.: Console PS5 branco com controle" className="mt-1 h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red" />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={alt === asset.alt} onClick={() => onSaveAlt(alt)} className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-bold text-zinc-200 hover:text-white disabled:opacity-40">Salvar descrição</button>
            <a href={asset.url} target="_blank" rel="noreferrer" className="text-xs font-bold text-zinc-300 hover:text-white">Abrir em nova aba ↗</a>
          </div>
          <div className="border-t border-zinc-800 pt-4">
            <button type="button" disabled={asset.inUse} onClick={onDelete} className="text-xs font-bold text-red-400 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40">Excluir imagem</button>
            {asset.inUse && <p className="mt-1 text-[11px] text-zinc-500">Imagens em uso não podem ser excluídas.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
