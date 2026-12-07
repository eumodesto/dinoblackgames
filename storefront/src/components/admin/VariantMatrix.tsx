"use client";

import { useMemo, useRef, useState } from "react";
import { DragGrip } from "./DragGrip";
import { AdminSelect } from "./AdminSelect";
import { MediaPicker, type PickedMedia } from "./MediaPicker";
import { brl, type OptionDef, type VariantRow } from "./variant-form";

const cell = "h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm text-white outline-none focus:border-dino-red";
const ghost = "rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:border-dino-red hover:text-white disabled:opacity-40";
const mini = "text-[10px] font-bold uppercase tracking-wide text-zinc-500";

type Field = "price" | "compareAt" | "cashPrice" | "stock" | "minStock" | "maxInstallments";
type Op = "set" | "inc_pct" | "dec_pct" | "inc_abs" | "dec_abs" | "pct_below" | "clear";

const FIELDS: { value: Field; label: string; money: boolean }[] = [
  { value: "price", label: "Preço", money: true },
  { value: "compareAt", label: "Preço original", money: true },
  { value: "cashPrice", label: "Preço no Pix", money: true },
  { value: "stock", label: "Estoque", money: false },
  { value: "minStock", label: "Estoque mínimo", money: false },
  { value: "maxInstallments", label: "Parcelas", money: false },
];

function opsFor(field: Field): { value: Op; label: string }[] {
  if (field === "maxInstallments" || field === "minStock") return [{ value: "set", label: "Definir" }];
  if (field === "stock") return [{ value: "set", label: "Definir" }, { value: "inc_abs", label: "Somar" }, { value: "dec_abs", label: "Subtrair" }];
  const base: { value: Op; label: string }[] = [
    { value: "set", label: "Definir valor (R$)" },
    { value: "inc_pct", label: "Aumentar %" }, { value: "dec_pct", label: "Diminuir %" },
    { value: "inc_abs", label: "Somar R$" }, { value: "dec_abs", label: "Subtrair R$" },
  ];
  if (field === "cashPrice") return [...base, { value: "pct_below", label: "% abaixo do preço" }, { value: "clear", label: "Remover preço Pix" }];
  if (field === "compareAt") return [...base, { value: "pct_below", label: "% acima do preço" }, { value: "clear", label: "Remover preço original" }];
  return base;
}

const money2 = (n: number) => String(Math.max(0, Math.round(n * 100) / 100));

/** Novo valor do campo para uma variação, conforme a operação em massa. */
function applyOp(v: VariantRow, field: Field, op: Op, raw: number): string {
  if (op === "clear") return "";
  const price = Number(v.price) || 0;
  if (field === "maxInstallments") return String(Math.min(12, Math.max(0, Math.trunc(raw) || 0)));
  if (field === "stock" || field === "minStock") {
    const cur = Math.trunc(Number(v[field]) || 0);
    const n = op === "inc_abs" ? cur + raw : op === "dec_abs" ? cur - raw : raw;
    return String(Math.max(0, Math.trunc(n)));
  }
  if (op === "pct_below") return field === "compareAt" ? money2(price * (1 + raw / 100)) : money2(price * (1 - raw / 100));
  const cur = Number(v[field]) || (field === "price" ? 0 : price);
  switch (op) {
    case "inc_pct": return money2(cur * (1 + raw / 100));
    case "dec_pct": return money2(cur * (1 - raw / 100));
    case "inc_abs": return money2(cur + raw);
    case "dec_abs": return money2(cur - raw);
    default: return money2(raw);
  }
}

type Props = {
  variants: VariantRow[];
  options: OptionDef[];
  media: { url: string; alt: string }[];
  extras: boolean;
  hasOptions: boolean;
  onPatch: (key: string, patch: Partial<VariantRow>) => void;
  onBulk: (keys: Set<string>, update: (v: VariantRow) => Partial<VariantRow>) => void;
  onAddMedia: (item: PickedMedia) => void;
  /** Reordenar linhas (só quando há uma variação; com várias, a ordem segue as variações e os valores). */
  onMoveRow?: (from: number, to: number) => void;
};

export function VariantMatrix({ variants, options, media, extras, hasOptions, onPatch, onBulk, onAddMedia, onMoveRow }: Props) {
  const tableRef = useRef<HTMLTableSectionElement>(null);
  const cardsRef = useRef<HTMLUListElement>(null);
  const [rowDrag, setRowDrag] = useState<number | null>(null);
  const movable = Boolean(onMoveRow) && variants.length > 1;
  const rowGrip = (i: number, v: VariantRow, scope: typeof tableRef | typeof cardsRef) => movable && onMoveRow
    ? <DragGrip index={i} count={variants.length} name={label(v)} attr="data-ridx" scope={scope} onMove={onMoveRow} onDragging={setRowDrag} />
    : null;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [field, setField] = useState<Field>("price");
  const [op, setOp] = useState<Op>("set");
  const [amount, setAmount] = useState("");
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const [flash, setFlash] = useState("");
  // Paginação: produtos com muitas variações ficam leves de editar (a edição em massa continua valendo para todas).
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(variants.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const pageRows = variants.slice(start, start + pageSize);

  const keys = useMemo(() => new Set(variants.map((v) => v.key)), [variants]);
  const sel = useMemo(() => new Set([...selected].filter((k) => keys.has(k))), [selected, keys]);
  const allOn = sel.size > 0 && sel.size === variants.length;
  // Nome da linha na ordem das variações (a mesma da página do produto).
  const label = (v: VariantRow) => options.filter((o) => o.code in v.options).map((o) => v.options[o.code]).concat(Object.entries(v.options).filter(([k]) => !options.some((o) => o.code === k)).map(([, x]) => x)).join(" · ") || "Produto";
  const fields = FIELDS.filter((f) => extras || f.value !== "cashPrice");
  const ops = opsFor(field);
  const needsAmount = op !== "clear";

  const toggle = (k: string) => setSelected((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const byValue = (code: string, value: string) => {
    const match = variants.filter((v) => v.options[code] === value).map((v) => v.key);
    const every = match.every((k) => sel.has(k));
    setSelected((cur) => { const n = new Set([...cur].filter((k) => keys.has(k))); for (const k of match) { if (every) n.delete(k); else n.add(k); } return n; });
  };

  function apply() {
    const raw = Number(String(amount).replace(",", "."));
    if (needsAmount && (!Number.isFinite(raw) || amount === "")) return setFlash("Informe um valor.");
    const target = sel.size ? sel : keys;
    onBulk(target, (v) => ({ [field]: applyOp(v, field, op, raw) }));
    setFlash(`${FIELDS.find((f) => f.value === field)?.label} atualizado em ${target.size} ${target.size === 1 ? "variação" : "variações"}.`);
    setTimeout(() => setFlash(""), 2500);
  }

  const groups = options.filter((o) => o.display !== "multiselect" && o.values.length);

  const photoButton = (v: VariantRow) => {
    const photo = v.imageUrl ? media.find((m) => m.url === v.imageUrl) ?? { url: v.imageUrl, alt: "" } : null;
    return (
      <div className="relative h-10 w-10 shrink-0">
        <button type="button" onClick={() => setPhotoFor(v.key)} aria-label={`Escolher a foto de ${label(v)}`} title="Escolher a foto desta variação na Galeria"
          className="grid h-10 w-10 place-items-center overflow-hidden rounded-lg border border-zinc-700 bg-zinc-950 text-[10px] font-bold text-zinc-500 transition hover:border-dino-red">
          {photo ? /* eslint-disable-next-line @next/next/no-img-element -- pré-visualização no admin */ <img src={photo.url} alt="" className="h-full w-full object-cover" /> : "Foto"}
        </button>
        {photo && <button type="button" onClick={() => onPatch(v.key, { imageUrl: "" })} aria-label={`Tirar a foto de ${label(v)}`} className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-zinc-800 text-[9px] text-zinc-300 ring-1 ring-zinc-600 hover:bg-red-600 hover:text-white">✕</button>}
      </div>
    );
  };

  const cashInfo = (v: VariantRow) => {
    const price = Number(v.price); const cash = Number(v.cashPrice);
    const bad = v.cashPrice !== "" && (!Number.isFinite(cash) || cash <= 0 || (price > 0 && cash >= price));
    const off = v.cashPrice !== "" && !bad && price > 0 ? Math.round((1 - cash / price) * 100) : 0;
    return { bad, off };
  };

  const inputs = (v: VariantRow) => {
    const { bad, off } = cashInfo(v);
    return {
      price: <input aria-label={`Preço de ${label(v)}`} className={cell} type="number" step="0.01" min="0" required value={v.price} onChange={(e) => onPatch(v.key, { price: e.target.value })} />,
      compareAt: <input aria-label={`Preço original de ${label(v)}`} className={cell} type="number" step="0.01" min="0" value={v.compareAt} onChange={(e) => onPatch(v.key, { compareAt: e.target.value })} />,
      cashPrice: <>
        <input aria-label={`Preço no Pix de ${label(v)}`} aria-invalid={bad} className={`${cell} ${bad ? "!border-red-500" : ""}`} type="number" step="0.01" min="0" placeholder="Sem desconto" value={v.cashPrice} onChange={(e) => onPatch(v.key, { cashPrice: e.target.value })} />
        {bad ? <span className="mt-0.5 block text-[10px] font-semibold text-red-300">Use um valor menor que o preço</span> : off > 0 ? <span className="mt-0.5 block text-[10px] font-semibold text-emerald-400">{off}% abaixo do preço</span> : null}
      </>,
      stock: <input aria-label={`Estoque de ${label(v)}`} className={cell} type="number" min="0" value={v.stock} onChange={(e) => onPatch(v.key, { stock: e.target.value })} />,
      minStock: <input aria-label={`Estoque mínimo de ${label(v)}`} className={cell} type="number" min="0" value={v.minStock} onChange={(e) => onPatch(v.key, { minStock: e.target.value })} />,
      maxInstallments: <input aria-label={`Parcelas de ${label(v)}`} className={cell} type="number" min="0" max="12" title="0 = sem parcelamento" value={v.maxInstallments} onChange={(e) => onPatch(v.key, { maxInstallments: e.target.value })} />,
    };
  };

  const totalStock = variants.reduce((s, v) => s + (Number(v.stock) || 0), 0);
  const prices = variants.map((v) => Number(v.price)).filter((n) => n > 0);

  return (
    <div className="grid gap-3">
      {hasOptions && variants.length > 1 && (
        <div className="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-white">Edição em massa</p>
              <p className="text-[11px] text-zinc-500">{variants.length} variações · estoque total {totalStock}{prices.length ? ` · de ${brl(Math.min(...prices))} a ${brl(Math.max(...prices))}` : ""}</p>
            </div>
            <div className="flex gap-1.5">
              <button type="button" className={ghost} onClick={() => setSelected(new Set(variants.map((v) => v.key)))} disabled={allOn}>Selecionar todas</button>
              <button type="button" className={ghost} onClick={() => setSelected(new Set())} disabled={sel.size === 0}>Limpar seleção</button>
            </div>
          </div>

          {groups.map((o) => (
            <div key={o.code} className="flex flex-wrap items-center gap-1.5">
              <span className="min-w-[88px] text-[11px] font-semibold text-zinc-400">{o.name}:</span>
              {o.values.map((val) => {
                const match = variants.filter((v) => v.options[o.code] === val.label);
                const on = match.length > 0 && match.every((v) => sel.has(v.key));
                return (
                  <button key={val.label} type="button" onClick={() => byValue(o.code, val.label)} aria-pressed={on}
                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${on ? "border-dino-red bg-dino-red/15 text-white" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}>
                    {val.label} <span className="text-zinc-500">({match.length})</span>
                  </button>
                );
              })}
            </div>
          ))}

          <div className="grid gap-2 sm:grid-cols-[minmax(150px,1fr)_minmax(170px,1fr)_minmax(110px,0.8fr)_auto] sm:items-end">
            <label className="block"><span className={mini}>Campo</span><div className="mt-1"><AdminSelect value={field} onValueChange={(v) => { setField(v as Field); setOp("set"); }} aria-label="Campo da edição em massa" options={fields.map((f) => ({ value: f.value, label: f.label }))} /></div></label>
            <label className="block"><span className={mini}>Operação</span><div className="mt-1"><AdminSelect value={op} onValueChange={(v) => setOp(v as Op)} aria-label="Operação da edição em massa" options={ops} /></div></label>
            <label className="block"><span className={mini}>Valor</span>
              <input className={`${cell} mt-1 !h-11`} type="number" step="0.01" min="0" disabled={!needsAmount} value={amount} onChange={(e) => setAmount(e.target.value)}
                placeholder={op.includes("pct") ? "%" : FIELDS.find((f) => f.value === field)?.money ? "R$" : "Qtd."} aria-label="Valor da edição em massa"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }} />
            </label>
            <button type="button" onClick={apply} className="h-11 rounded-xl bg-dino-red px-4 text-sm font-bold text-white hover:bg-dino-red-hover">
              Aplicar em {sel.size || variants.length}
            </button>
          </div>
          <p className="text-[11px] text-zinc-500" role="status">{flash || (sel.size ? `${sel.size} selecionada(s). Toque nos valores acima para selecionar por grupo.` : "Sem seleção, a alteração vale para todas as variações.")}</p>
        </div>
      )}

      {/* Telas grandes: tabela */}
      <div className="hidden overflow-x-auto md:block">
        <table className={`w-full text-left text-sm ${extras ? "min-w-[940px]" : "min-w-[680px]"}`}>
          <thead><tr className="text-[11px] uppercase tracking-wide text-zinc-500">
            {movable && <th className="w-7 pb-2"><span className="sr-only">Ordem</span></th>}
            {hasOptions && variants.length > 1 && <th className="w-8 pb-2 pr-2"><input type="checkbox" aria-label="Selecionar todas" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(variants.map((v) => v.key)))} className="accent-red-600" /></th>}
            <th className="pb-2 pr-2 font-bold">{hasOptions ? "Variação" : "Produto"}</th>
            {extras && <th className="pb-2 pr-2 font-bold">Foto</th>}
            <th className="pb-2 pr-2 font-bold">Preço (R$) *</th>
            <th className="pb-2 pr-2 font-bold">Preço original</th>
            {extras && <th className="pb-2 pr-2 font-bold">Preço no Pix</th>}
            <th className="pb-2 pr-2 font-bold">Estoque</th><th className="pb-2 pr-2 font-bold">Mínimo</th><th className="pb-2 font-bold">Parcelas</th>
          </tr></thead>
          <tbody ref={tableRef}>{pageRows.map((v, n) => {
            const i = start + n;
            const f = inputs(v);
            return (
              <tr key={v.key} data-ridx={i} className={`border-t border-zinc-800 ${rowDrag === i ? "bg-dino-red/10 outline outline-1 outline-dino-red/60" : sel.has(v.key) ? "bg-dino-red/5" : ""}`}>
                {movable && <td className="py-2 align-middle">{rowGrip(i, v, tableRef)}</td>}
                {hasOptions && variants.length > 1 && <td className="py-2 pr-2 align-middle"><input type="checkbox" aria-label={`Selecionar ${label(v)}`} checked={sel.has(v.key)} onChange={() => toggle(v.key)} className="accent-red-600" /></td>}
                <td className="py-2 pr-2 align-middle"><div className="font-semibold text-white">{label(v)}</div>{v.sku && <div className="font-mono text-[11px] text-zinc-500">{v.sku}</div>}</td>
                {extras && <td className="py-2 pr-2">{photoButton(v)}</td>}
                <td className="py-2 pr-2">{f.price}</td>
                <td className="py-2 pr-2">{f.compareAt}</td>
                {extras && <td className="py-2 pr-2">{f.cashPrice}</td>}
                <td className="py-2 pr-2">{f.stock}</td>
                <td className="py-2 pr-2">{f.minStock}</td>
                <td className="py-2">{f.maxInstallments}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>

      {/* Celular: um cartão por variação */}
      <ul ref={cardsRef} className="grid gap-2 md:hidden">
        {pageRows.map((v, n) => {
          const i = start + n;
          const f = inputs(v);
          return (
            <li key={v.key} data-ridx={i} className={`rounded-xl border p-3 ${rowDrag === i ? "border-dino-red ring-2 ring-dino-red/40" : sel.has(v.key) ? "border-dino-red/60 bg-dino-red/5" : "border-zinc-800 bg-zinc-950"}`}>
              <div className="flex items-center gap-2">
                {rowGrip(i, v, cardsRef)}
                {hasOptions && variants.length > 1 && <input type="checkbox" aria-label={`Selecionar ${label(v)}`} checked={sel.has(v.key)} onChange={() => toggle(v.key)} className="h-4 w-4 accent-red-600" />}
                {extras && photoButton(v)}
                <div className="min-w-0 flex-1"><div className="truncate font-semibold text-white">{label(v)}</div>{v.sku && <div className="truncate font-mono text-[11px] text-zinc-500">{v.sku}</div>}</div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="block"><span className={mini}>Preço *</span>{f.price}</label>
                <label className="block"><span className={mini}>Original</span>{f.compareAt}</label>
                {extras && <label className="col-span-2 block"><span className={mini}>Preço no Pix</span>{f.cashPrice}</label>}
                <label className="block"><span className={mini}>Estoque</span>{f.stock}</label>
                <label className="block"><span className={mini}>Mínimo</span>{f.minStock}</label>
                <label className="block"><span className={mini}>Parcelas</span>{f.maxInstallments}</label>
              </div>
            </li>
          );
        })}
      </ul>

      {variants.length > 25 && (
        <nav aria-label="Páginas das variações" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-400">
          <span>Mostrando <strong className="text-white">{start + 1}–{Math.min(start + pageSize, variants.length)}</strong> de <strong className="text-white">{variants.length}</strong> variações</span>
          <div className="flex items-center gap-1">
            <button type="button" className={pagerBtn} onClick={() => setPage(1)} disabled={current === 1} aria-label="Primeira página">«</button>
            <button type="button" className={pagerBtn} onClick={() => setPage(current - 1)} disabled={current === 1} aria-label="Página anterior">‹</button>
            {pageList(current, pages).map((p, k) => p === 0
              ? <span key={`gap-${k}`} className="px-1 text-zinc-600">…</span>
              : <button key={p} type="button" onClick={() => setPage(p)} aria-current={p === current ? "page" : undefined}
                  className={`${pagerBtn} ${p === current ? "!border-dino-red bg-dino-red/15 text-white" : ""}`}>{p}</button>)}
            <button type="button" className={pagerBtn} onClick={() => setPage(current + 1)} disabled={current === pages} aria-label="Próxima página">›</button>
            <button type="button" className={pagerBtn} onClick={() => setPage(pages)} disabled={current === pages} aria-label="Última página">»</button>
          </div>
          <label className="flex items-center gap-2">Por página
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} className="h-8 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs text-white outline-none focus:border-dino-red" aria-label="Variações por página">
              {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </nav>
      )}

      {hasOptions && variants.length > 1 && (
        <p className="text-[11px] text-zinc-500">{movable ? "Arraste as linhas pela alça para definir a ordem na página do produto." : "A ordem das linhas segue a ordem das variações e dos valores acima (arraste-os para mudar); é a mesma ordem da página do produto."}</p>
      )}

      <MediaPicker
        open={photoFor !== null}
        onClose={() => setPhotoFor(null)}
        onPick={([item]) => {
          if (!item || !photoFor) return;
          onAddMedia(item); // a foto da variação precisa estar na galeria do produto
          onPatch(photoFor, { imageUrl: item.url });
        }}
      />
    </div>
  );
}

const pagerBtn = "grid h-8 min-w-8 place-items-center rounded-lg border border-zinc-700 px-2 text-xs font-bold text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40";

/** Números de página com reticências (0 = "…"): sempre a primeira, a última e as vizinhas da atual. */
function pageList(current: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, pages, current - 1, current, current + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((p, i) => { if (i > 0 && p - sorted[i - 1] > 1) out.push(0); out.push(p); });
  return out;
}
