"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, LayoutTemplate, Pencil, RotateCcw, Trash2 } from "lucide-react";
import type { VariantTemplate } from "@/lib/variant-templates";
import { AdminSelect } from "./AdminSelect";
import { swatchOf } from "./VariantOptionEditor";
import type { OptionDef } from "./variant-form";

const ghost = "inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:border-dino-red hover:text-white disabled:opacity-40";
const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${on ? "border-dino-red bg-dino-red/15 text-white" : "border-zinc-700 text-zinc-400 hover:border-zinc-500"}`;

function ValueChip({ label, swatch, on, onClick }: { label: string; swatch: string | null; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={chip(on)} aria-pressed={on} onClick={onClick}>
      {on ? <Check aria-hidden="true" className="h-3 w-3" /> : null}
      {swatch && <span aria-hidden="true" className="h-3 w-3 rounded-full ring-1 ring-black/20" style={{ background: swatch }} />}
      {label}
    </button>
  );
}

/** "Usar modelo": escolhe um modelo salvo e quais valores o produto tem; o produto herda opções e preços. */
export function TemplatePicker({ templates, usedIds, onAdd }: { templates: VariantTemplate[]; usedIds: Set<string>; onAdd: (t: VariantTemplate, values: Record<string, string[]>) => void }) {
  const [pick, setPick] = useState("");
  const [values, setValues] = useState<Record<string, string[]>>({});
  const free = templates.filter((t) => !usedIds.has(t.id));
  const t = free.find((x) => x.id === pick);
  if (!templates.length) {
    return <p className="text-xs text-zinc-500">Sem modelos de variação ainda. <Link href="/admin/variacoes/novo" className="font-semibold text-zinc-300 underline">Criar um modelo</Link></p>;
  }
  if (!free.length) return null;
  const choose = (id: string) => {
    setPick(id);
    const next = free.find((x) => x.id === id);
    setValues(next ? Object.fromEntries(next.options.map((o) => [o.code, o.values.map((v) => v.label)])) : {});
  };
  const toggle = (code: string, label: string) => setValues((cur) => {
    const list = cur[code] ?? [];
    return { ...cur, [code]: list.includes(label) ? list.filter((l) => l !== label) : [...list, label] };
  });
  const ready = t && t.options.every((o) => (values[o.code] ?? []).length > 0);
  return (
    <div className="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <LayoutTemplate aria-hidden="true" className="h-4 w-4 text-zinc-400" />
        <span className="text-sm font-bold text-white">Usar modelo</span>
        <div className="min-w-[200px] flex-1 sm:max-w-xs">
          <AdminSelect value={pick} onValueChange={choose} aria-label="Modelo de variação" options={[{ value: "", label: "Escolha um modelo..." }, ...free.map((x) => ({ value: x.id, label: x.name }))]} />
        </div>
      </div>
      {t && (
        <>
          {t.options.map((o) => (
            <div key={o.code} className="flex flex-wrap items-center gap-1.5">
              <span className="min-w-[96px] text-[11px] font-semibold text-zinc-400">{o.name}:</span>
              {o.values.map((v) => (
                <ValueChip key={v.label} label={v.label} swatch={swatchOf(v)} on={(values[o.code] ?? []).includes(v.label)} onClick={() => toggle(o.code, v.label)} />
              ))}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500">{ready ? "Marque só os valores que este produto tem." : "Marque pelo menos um valor em cada opção."}</span>
            <button type="button" className="gd-primary" disabled={!ready} onClick={() => { onAdd(t, values); setPick(""); setValues({}); }}>Adicionar ao produto</button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Opção vinda de um modelo: só marcar e desmarcar valores (nomes, cores e preços vêm do modelo).
 * "Personalizar" solta a opção do modelo e abre o editor completo.
 */
export function TemplateOptionCard({ option, template, customCount, onValues, onDetach, onRemove, onRestore }: {
  option: OptionDef; template: VariantTemplate | undefined; customCount: number;
  onValues: (labels: string[]) => void; onDetach: () => void; onRemove: () => void; onRestore: () => void;
}) {
  const source = template?.options.find((o) => o.code === option.code);
  // Valores do modelo, na ordem do modelo, mais os que o produto tem e o modelo não tem mais.
  const all = [...(source?.values ?? []), ...option.values.filter((v) => !source?.values.some((s) => s.label === v.label))];
  const has = new Set(option.values.map((v) => v.label));
  const toggle = (label: string) => {
    const next = has.has(label) ? [...has].filter((l) => l !== label) : [...has, label];
    if (next.length) onValues(all.map((v) => v.label).filter((l) => next.includes(l)));
  };
  return (
    <div className="grid gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <strong className="text-sm text-white">{option.name}</strong>
          <span className="ml-2 text-[11px] text-zinc-500">modelo {template ? <Link href={`/admin/variacoes/${template.id}`} className="underline hover:text-zinc-300">{template.name}</Link> : "(excluído)"}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={ghost} onClick={onDetach} title="Soltar do modelo e editar só neste produto"><Pencil aria-hidden="true" className="h-3.5 w-3.5" />Personalizar</button>
          <button type="button" className={ghost} onClick={onRemove} aria-label={`Remover ${option.name}`}><Trash2 aria-hidden="true" className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {all.map((v) => <ValueChip key={v.label} label={v.label} swatch={swatchOf(v)} on={has.has(v.label)} onClick={() => toggle(v.label)} />)}
      </div>
      {customCount > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
          {customCount} preço{customCount === 1 ? "" : "s"} personalizado{customCount === 1 ? "" : "s"} neste produto (o modelo não os altera).
          <button type="button" className={ghost} onClick={onRestore}><RotateCcw aria-hidden="true" className="h-3 w-3" />Voltar aos preços do modelo</button>
        </p>
      )}
    </div>
  );
}
