"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { AdminSelect } from "./AdminSelect";
import type { OptionDef } from "./variant-form";
import { optionCode } from "@/lib/catalog-normalize";
import {
  OPTION_DISPLAYS, OPTION_PRESETS, colorSwatch, isColorOption, isHex, presetByName,
  type OptionDisplay, type OptionValueDef, type SavedPresets,
} from "@/lib/variant-options";

const label = "text-xs font-bold uppercase tracking-wide text-zinc-400";
const cell = "h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm text-white outline-none focus:border-dino-red";
const ghost = "rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:border-dino-red hover:text-white disabled:opacity-40";

type Props = {
  option: OptionDef;
  takenCodes: Set<string>;
  presets: SavedPresets;
  /** O banco já aceita tipo de campo, cor exata e acréscimo (migration 21). */
  typed: boolean;
  onChange: (patch: Partial<OptionDef>) => void;
  onRemove: () => void;
  /** Troca o nome de um valor mantendo as combinações já cadastradas (preço, estoque, fotos). */
  onRenameValue?: (from: string, to: string) => void;
};

/** Cor de um valor: a escolhida no seletor ou, sem ela, a deduzida do nome ("Azul" → azul). */
export const swatchOf = (v: OptionValueDef) => (isHex(v.swatch) ? v.swatch : colorSwatch(v.label));

export function VariantOptionEditor({ option, takenCodes, presets, typed, onChange, onRemove, onRenameValue, dragHandle, order }: Props & { dragHandle?: ReactNode; order?: number }) {
  const preset = presetByName(option.name);
  const code = option.code || optionCode(option.name);
  const isColor = isColorOption(code, option.name);
  const isAddon = option.display === "multiselect";
  const [hex, setHex] = useState("#2563eb");
  const [colorName, setColorName] = useState("");

  const has = (l: string) => option.values.some((v) => v.label.toLowerCase() === l.toLowerCase());

  const addValue = (v: OptionValueDef) => {
    const value = v.label.trim();
    if (!value || has(value)) return;
    onChange({ values: [...option.values, { ...v, label: value }], draft: "" });
  };
  const patchValue = (i: number, patch: Partial<OptionValueDef>) => onChange({ values: option.values.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const removeValue = (i: number) => onChange({ values: option.values.filter((_, j) => j !== i) });

  // Renomear no próprio chip: clique no nome, Enter (ou sair do campo) confirma, Esc cancela.
  const [editing, setEditing] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [editError, setEditError] = useState("");
  const startEdit = (i: number) => { setEditing(i); setEditText(option.values[i].label); setEditError(""); };
  const cancelEdit = () => { setEditing(null); setEditError(""); };
  const commitEdit = () => {
    if (editing === null) return;
    const from = option.values[editing]?.label;
    const to = editText.trim();
    if (!from || !to || to === from) return cancelEdit();
    if (option.values.some((v, j) => j !== editing && v.label.toLowerCase() === to.toLowerCase())) {
      setEditError(`Já existe o valor "${to}".`);
      return;
    }
    if (onRenameValue) onRenameValue(from, to); else patchValue(editing, { label: to });
    cancelEdit();
  };

  // Ordem dos valores = ordem na página do produto. Arrastar com o mouse (o valor inteiro) ou pela alça ⠿
  // (toque), ou focar a alça e usar as setas.
  const listRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const moveValue = (from: number, to: number) => {
    if (from === to || to < 0 || to >= option.values.length) return;
    const next = [...option.values];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange({ values: next });
  };
  const focusGrip = (i: number) => requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-grip="${i}"]`)?.focus());
  const dragProps = (i: number) => ({
    "data-vidx": i,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, label, button:not([data-grip])")) return;
      if (e.pointerType !== "mouse" && !t.closest("[data-grip]")) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag(i);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (drag === null) return;
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-vidx]");
      if (!el || !listRef.current?.contains(el)) return;
      const to = Number(el.dataset.vidx);
      if (to !== drag) { moveValue(drag, to); setDrag(to); }
    },
    onPointerUp: () => setDrag(null),
    onPointerCancel: () => setDrag(null),
  });
  const gripKeys = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = i + step;
    if (to < 0 || to >= option.values.length) return;
    moveValue(i, to);
    focusGrip(to);
  };
  const grip = (i: number, name: string) => (
    <button type="button" data-grip={i} aria-label={`Mover ${name} (use as setas)`} title="Arraste para mudar a ordem" onKeyDown={gripKeys(i)}
      className="grid h-6 w-4 shrink-0 cursor-grab touch-none place-items-center rounded text-zinc-500 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-dino-red active:cursor-grabbing">
      <svg aria-hidden viewBox="0 0 10 16" className="h-3.5 w-2.5" fill="currentColor"><circle cx="3" cy="3" r="1.3" /><circle cx="7" cy="3" r="1.3" /><circle cx="3" cy="8" r="1.3" /><circle cx="7" cy="8" r="1.3" /><circle cx="3" cy="13" r="1.3" /><circle cx="7" cy="13" r="1.3" /></svg>
    </button>
  );

  // Tipo: pronto (Cor, Memória RAM…), salvo pelo admin (saved:codigo) ou personalizado.
  const savedTypes = presets.types.filter((t) => !takenCodes.has(t.code));
  const typeValue = option.custom
    ? (presets.types.some((t) => t.code === code && t.name === option.name) ? `saved:${code}` : "__custom")
    : preset?.code ?? "";
  const pickType = (v: string) => {
    if (v === "__custom") return onChange({ name: "", custom: true, values: [], display: "buttons" });
    if (v.startsWith("saved:")) {
      const t = presets.types.find((x) => x.code === v.slice(6));
      if (t) onChange({ name: t.name, custom: true, display: typed ? t.display : "buttons", values: t.values.map((x) => ({ ...x })) });
      return;
    }
    const p = OPTION_PRESETS.find((x) => x.code === v);
    if (p) onChange({ name: p.name, custom: false, values: [], display: "buttons" });
  };

  // Adicionais só em variações personalizadas: tipos prontos sempre escolhem a variação.
  const displays = OPTION_DISPLAYS.filter((d) => d.value !== "multiselect" || option.custom);
  const currentDisplay = OPTION_DISPLAYS.find((d) => d.value === option.display);

  return (
    <div className="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
      {dragHandle && (
        <div className="-mb-1 -mt-1 flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          {dragHandle}
          <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">{order}ª na página do produto</span>
          <span className="ml-auto hidden text-[11px] text-zinc-600 sm:inline">Arraste pela alça para mudar a ordem</span>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(200px,240px)_minmax(200px,240px)_1fr_auto] lg:items-start">
        <div>
          <span className={label}>Tipo de variação</span>
          <div className="mt-1"><AdminSelect
            value={typeValue}
            onValueChange={pickType}
            aria-label="Tipo de variação"
            options={[
              { value: "", label: "Escolha o tipo..." },
              ...OPTION_PRESETS.filter((p) => !takenCodes.has(p.code) || p.code === preset?.code).map((p) => ({ value: p.code, label: p.name })),
              ...savedTypes.map((t) => ({ value: `saved:${t.code}`, label: `${t.name} (salva)` })),
              { value: "__custom", label: "Outra (personalizada)..." },
            ]}
          /></div>
          {option.custom && <input className={`${cell} !h-11 mt-2`} value={option.name} placeholder="Nome da variação (ex.: Desbloqueio)" aria-label="Nome da variação personalizada" onChange={(e) => onChange({ name: e.target.value })} />}
          {preset && <p className="mt-1.5 text-[11px] leading-4 text-zinc-500">{preset.hint}</p>}
        </div>

        <div>
          <span className={label}>Como o cliente escolhe</span>
          {typed ? (
            <>
              <div className="mt-1"><AdminSelect
                value={option.display}
                onValueChange={(v) => onChange({ display: v as OptionDisplay })}
                aria-label="Como o cliente escolhe"
                options={displays.map((d) => ({ value: d.value, label: d.value === "buttons" && isColor ? "Bolinhas de cor" : d.label }))}
              /></div>
              <p className="mt-1.5 text-[11px] leading-4 text-zinc-500">{isAddon ? "Não gera combinações: o cliente marca quantos quiser e o acréscimo soma no preço." : currentDisplay?.hint}</p>
            </>
          ) : (
            <p className="mt-2 text-[11px] leading-4 text-zinc-500">Botões. Lista, radio e adicionais ficam disponíveis com a atualização 20261127000021 do banco.</p>
          )}
        </div>

        <div className="sm:col-span-2 lg:col-span-1">
          <span className={label}>{isAddon ? "Adicionais e acréscimo" : "Valores"}</span>
          {isAddon ? (
            <div ref={listRef} className="mt-1 grid gap-1.5">
              {option.values.map((v, i) => (
                <div key={i} {...dragProps(i)} className={`grid grid-cols-[auto_1fr_120px_auto] items-center gap-2 rounded-lg transition ${drag === i ? "bg-zinc-800/80 ring-1 ring-dino-red" : ""}`}>
                  {grip(i, v.label || `adicional ${i + 1}`)}
                  <input aria-label={`Nome do adicional ${i + 1}`} className={cell} value={v.label} onChange={(e) => patchValue(i, { label: e.target.value })} />
                  <label className="relative block">
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-zinc-500">+ R$</span>
                    <input aria-label={`Acréscimo de ${v.label}`} className={`${cell} pl-10`} type="number" min="0" step="0.01" placeholder="0,00" value={v.price ? String(v.price) : ""} onChange={(e) => patchValue(i, { price: Number(e.target.value) || 0 })} />
                  </label>
                  <button type="button" className={`${ghost} !px-2.5`} aria-label={`Remover ${v.label}`} onClick={() => removeValue(i)}>✕</button>
                </div>
              ))}
              <input className={cell} value={option.draft} placeholder={option.values.length ? "Adicionar outro e pressionar Enter" : "Ex.: Controle extra (Enter para adicionar)"} onChange={(e) => onChange({ draft: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" && option.draft.trim()) { e.preventDefault(); addValue({ label: option.draft, price: 0 }); } }} />
              <p className="text-[11px] text-zinc-500">Deixe o acréscimo vazio para um adicional grátis (ex.: brinde). Arraste pela alça para definir a ordem na loja.</p>
            </div>
          ) : (
            <>
            <div ref={listRef} className="gd-chips mt-1">
              {option.values.map((v, i) => {
                const sw = isColor ? swatchOf(v) : null;
                return (
                  <span key={v.label} {...dragProps(i)} className={`gd-chip cursor-grab select-none active:cursor-grabbing ${drag === i ? "opacity-60 ring-1 ring-dino-red" : ""}`}>
                    {grip(i, v.label)}
                    {isColor && typed && (
                      <label title="Escolher a cor exata" className="relative inline-block h-3.5 w-3.5 cursor-pointer overflow-hidden rounded-full border border-white/25" style={{ background: sw ?? "transparent" }}>
                        <input type="color" aria-label={`Cor exata de ${v.label}`} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={isHex(v.swatch) ? v.swatch : "#888888"} onChange={(e) => patchValue(i, { swatch: e.target.value })} />
                      </label>
                    )}
                    {isColor && !typed && sw && <i aria-hidden className="h-3.5 w-3.5 rounded-full border border-white/25" style={{ background: sw }} />}
                    {editing === i ? (
                      <input autoFocus aria-label={`Novo nome de ${v.label}`} className="gd-chip-edit" value={editText}
                        size={Math.max(4, editText.length + 1)}
                        onChange={(e) => { setEditText(e.target.value); setEditError(""); }}
                        onBlur={commitEdit}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.preventDefault(); commitEdit(); }
                          else if (e.key === "Escape") { e.preventDefault(); cancelEdit(); }
                        }} />
                    ) : (
                      <button type="button" className="gd-chip-label" title="Clique para renomear" aria-label={`Renomear ${v.label}`} onClick={() => startEdit(i)}>{v.label}</button>
                    )}
                    <button type="button" aria-label={`Remover ${v.label}`} onClick={() => removeValue(i)}>✕</button>
                  </span>
                );
              })}
              <input className="gd-bare text-sm text-white" value={option.draft} placeholder={option.values.length ? "Adicionar outro valor" : "Digite o valor e pressione Enter"} onChange={(e) => onChange({ draft: e.target.value })}
                onKeyDown={(e) => { if ((e.key === "Enter" || e.key === ",") && option.draft.trim()) { e.preventDefault(); addValue({ label: option.draft }); } }} />
            </div>
            {editError && <p role="alert" className="mt-1 text-[11px] font-semibold text-red-300">{editError}</p>}
            {option.values.length > 0 && <p className="mt-1 text-[11px] text-zinc-500">{option.values.length > 1 ? "Arraste para ordenar como aparecem na loja; clique no nome para renomear." : "Clique no nome para renomear."}</p>}
            </>
          )}
        </div>

        <button type="button" className={`${ghost} justify-self-start lg:mt-6`} onClick={onRemove}>Remover</button>
      </div>

      {isColor && typed && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-zinc-700 p-2">
          <span className="text-[11px] font-semibold text-zinc-400">Cor personalizada:</span>
          <input type="color" aria-label="Escolher cor" className="h-9 w-11 cursor-pointer rounded-lg border border-zinc-700 bg-zinc-950 p-1" value={hex} onChange={(e) => setHex(e.target.value)} />
          <input aria-label="Código da cor" className={`${cell} !w-28 font-mono uppercase`} value={hex} maxLength={7}
            onChange={(e) => { const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`; setHex(v.slice(0, 7)); }} />
          <input aria-label="Nome da cor" className={`${cell} !w-auto min-w-[160px] flex-1`} value={colorName} placeholder="Nome (ex.: Azul Cobalto)"
            onChange={(e) => setColorName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (isHex(hex) && colorName.trim()) { addValue({ label: colorName, swatch: hex.toLowerCase() }); setColorName(""); } } }} />
          <button type="button" className={ghost} disabled={!isHex(hex) || !colorName.trim()} onClick={() => { addValue({ label: colorName, swatch: hex.toLowerCase() }); setColorName(""); }}>Adicionar cor</button>
          {!isHex(hex) && <span className="text-[11px] text-red-300">Use o formato #RRGGBB</span>}
        </div>
      )}
    </div>
  );
}
