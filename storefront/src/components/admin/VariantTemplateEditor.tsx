"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Layers, Trash2, TriangleAlert } from "lucide-react";
import { optionCode } from "@/lib/catalog-normalize";
import { emptyPresets, isDisplay, presetByName, type SavedPresets } from "@/lib/variant-options";
import type { InstallmentPlan } from "@/lib/installments";
import { defaultPricing, type TemplatePricing, type VariantTemplate } from "@/lib/variant-templates";
import { TemplatePricingPanel } from "./TemplatePricing";
import { VariantOptionEditor } from "./VariantOptionEditor";
import { combinable, combine, emptyVariant, newOptionUid, orderRows, variantKey, type OptionDef, type VariantRow } from "./variant-form";

type LinkedProduct = { id: string; name: string; status: string; sku: string; custom: number; variants: number };
type Applied = { id: string; name: string; ok: boolean; prices: number; error?: string };

const STATUS: Record<string, string> = { published: "Publicado", draft: "Rascunho", scheduled: "Agendado", archived: "Arquivado" };
const ghost = "rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:border-dino-red hover:text-white disabled:opacity-40";
const money = (v: number | null | undefined) => (v == null ? "" : String(v));

function fromTemplate(t: VariantTemplate): { options: OptionDef[]; rows: VariantRow[] } {
  const options: OptionDef[] = t.options.map((o) => ({
    uid: newOptionUid(), code: o.code, name: o.name, draft: "", custom: !presetByName(o.name),
    display: isDisplay(o.display) ? o.display : "buttons",
    values: o.values.map((v) => ({ label: v.label, swatch: v.swatch ?? null, price: Number(v.price ?? 0) })),
  }));
  // Na tela do modelo, `price` da linha guarda o preço base (o resto é calculado pelas regras).
  const saved: VariantRow[] = t.variants.map((v) => ({ ...emptyVariant(), key: variantKey(v.options), options: v.options, price: money(v.base ?? v.compareAt ?? v.price) }));
  const rows = combine(options, saved).map((r) => (saved.some((s) => s.key === r.key) ? r : { ...r, price: "" }));
  return { options, rows: orderRows(options, rows) };
}

/** Cria ou edita um modelo de variação. Ao salvar um modelo em uso, o admin escolhe quais produtos recebem a mudança. */
export function VariantTemplateEditor({ templateId }: { templateId?: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(Boolean(templateId));
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState("");
  const [options, setOptions] = useState<OptionDef[]>([]);
  const [rows, setRows] = useState<VariantRow[]>([emptyVariant()]);
  const [typed, setTyped] = useState(false);
  const [presets, setPresets] = useState<SavedPresets>(emptyPresets);
  const [pricing, setPricing] = useState<TemplatePricing>(defaultPricing);
  const [plan, setPlan] = useState<InstallmentPlan | null>(null);
  const [products, setProducts] = useState<LinkedProduct[]>([]);
  // Opções já salvas: o código fica fixo (é o elo com os produtos), mesmo se o nome mudar.
  const savedCodes = useRef<Set<string>>(new Set());
  const savedLabels = useRef<Record<string, string[]>>({});
  // Renomeações desde o último salvar: código → nome salvo → nome novo (levadas aos produtos escolhidos).
  const [renames, setRenames] = useState<Record<string, Record<string, string>>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<Applied[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function loadTemplate(t: VariantTemplate, linked: LinkedProduct[]) {
    const built = fromTemplate(t);
    setName(t.name);
    setOptions(built.options);
    setRows(built.rows);
    setPricing(t.pricing ?? defaultPricing());
    setProducts(linked);
    savedCodes.current = new Set(t.options.map((o) => o.code));
    savedLabels.current = Object.fromEntries(t.options.map((o) => [o.code, o.values.map((v) => v.label)]));
    setRenames({});
  }

  useEffect(() => {
    fetch("/api/admin/products").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setTyped(Boolean(d.optionTypes)); }).catch(() => {});
    fetch("/api/admin/variant-templates/plan").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.plan) setPlan(d.plan); }).catch(() => {});
    fetch("/api/admin/products/presets").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.presets) setPresets(d.presets); }).catch(() => {});
    if (!templateId) return;
    fetch(`/api/admin/variant-templates/${templateId}`).then(async (r) => {
      if (!r.ok) { setMissing(true); return; }
      const d = await r.json();
      loadTemplate(d.template, d.products ?? []);
    }).catch(() => setMessage("Não foi possível carregar o modelo.")).finally(() => setLoading(false));
  }, [templateId]);

  const updateOptions = (next: OptionDef[]) => { setOptions(next); setRows((cur) => orderRows(next, combine(next, cur))); };
  const addOption = () => updateOptions([...options, { uid: newOptionUid(), code: "", name: "", display: "buttons", values: [], draft: "" }]);
  const patchOption = (index: number, patch: Partial<OptionDef>) => {
    const prev = options[index];
    const next = options.map((o, i) => (i === index ? { ...o, ...patch } : o));
    if (patch.name !== undefined && !savedCodes.current.has(prev.code)) next[index].code = optionCode(patch.name);
    const from = prev.code; const to = next[index].code;
    if (from && to && from !== to) {
      setRows((cur) => cur.map((v) => {
        if (!(from in v.options)) return v;
        const o = { ...v.options, [to]: v.options[from] };
        delete o[from];
        return { ...v, options: o, key: variantKey(o) };
      }));
    }
    const labels = (o: OptionDef) => o.values.map((v) => v.label).join("\u0000");
    const recombine = labels(prev) !== labels(next[index]) || from !== to || (prev.display === "multiselect") !== (next[index].display === "multiselect");
    if (recombine) updateOptions(next); else setOptions(next);
  };
  const renameValue = (index: number, from: string, to: string) => {
    const option = options[index];
    const code = option.code || optionCode(option.name);
    setRows((cur) => cur.map((v) => {
      if (v.options[code] !== from) return v;
      const o = { ...v.options, [code]: to };
      return { ...v, options: o, key: variantKey(o) };
    }));
    if (savedCodes.current.has(code)) {
      setRenames((cur) => {
        const map = { ...(cur[code] ?? {}) };
        const orig = Object.keys(map).find((k) => map[k] === from) ?? (savedLabels.current[code]?.includes(from) ? from : null);
        if (orig) map[orig] = to;
        return { ...cur, [code]: map };
      });
    }
    updateOptions(options.map((o, i) => (i === index ? { ...o, values: o.values.map((v) => (v.label === from ? { ...v, label: to } : v)) } : o)));
  };

  const body = () => ({
    name: name.trim(),
    options: options.filter((o) => o.name.trim() && o.values.length).map((o) => ({
      code: o.code || optionCode(o.name), name: o.name.trim(), display: o.display,
      values: o.values.map((v) => ({ label: v.label, swatch: v.swatch ?? null, price: o.display === "multiselect" ? v.price ?? 0 : 0 })),
    })),
    pricing,
    variants: rows.map((r) => ({ options: r.options, base: r.price })),
  });

  async function save(applyTo: string[]) {
    setSaving(true); setMessage(""); setResults(null);
    const cleanRenames = Object.fromEntries(Object.entries(renames).map(([code, map]) => [code, Object.fromEntries(Object.entries(map).filter(([a, b]) => a !== b))]).filter(([, map]) => Object.keys(map).length));
    const res = await fetch(templateId ? `/api/admin/variant-templates/${templateId}` : "/api/admin/variant-templates", {
      method: templateId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body(), ...(templateId ? { applyTo, renames: cleanRenames } : {}) }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setSaving(false);
    setApplyOpen(false);
    if (!res || !res.ok) return setMessage(data.error ?? "Não foi possível salvar o modelo.");
    if (!templateId) { router.replace(`/admin/variacoes/${data.template.id}`); router.refresh(); return; }
    const fresh = await fetch(`/api/admin/variant-templates/${templateId}`).then((r) => r.json()).catch(() => null);
    loadTemplate(fresh?.template ?? data.template, fresh?.products ?? products);
    setResults(data.applied ?? []);
    setMessage(applyTo.length ? "" : "Modelo salvo. Os produtos continuam como estavam.");
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (templateId && products.length) {
      setChosen(new Set(products.filter((p) => p.status !== "archived").map((p) => p.id)));
      setApplyOpen(true);
    } else {
      void save([]);
    }
  }

  async function remove() {
    setSaving(true);
    const res = await fetch(`/api/admin/variant-templates/${templateId}`, { method: "DELETE" }).catch(() => null);
    setSaving(false);
    if (!res || !res.ok) return setMessage("Não foi possível excluir o modelo.");
    router.push("/admin/variacoes"); router.refresh();
  }

  if (loading) return <p className="text-zinc-400">Carregando modelo...</p>;
  if (missing) return <p className="text-zinc-400">Modelo não encontrado. <Link className="underline" href="/admin/variacoes">Ver os modelos</Link></p>;
  const hasCombos = combinable(options).length > 0;
  const renamedCount = Object.values(renames).reduce((n, m) => n + Object.entries(m).filter(([a, b]) => a !== b).length, 0);

  return (
    <form onSubmit={submit} className="grid gap-4">
      {templateId && <h1 className="font-display text-3xl font-black text-white">{name || "Modelo"}</h1>}

      <section className="gd-panel grid gap-3">
        <label className="block max-w-md">
          <span className="text-xs font-bold uppercase tracking-wide text-zinc-400">Nome do modelo</span>
          <input className="mt-1 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Play3" maxLength={80} required />
        </label>
      </section>

      <section className="gd-panel grid gap-3">
        <header className="gd-panel-head !mb-0">
          <div><h2>Variações</h2><p>Opções que o cliente escolhe. No produto, você marca quais valores ele tem.</p></div>
          {options.length > 0 && <button type="button" className={ghost} onClick={addOption}>+ Outra opção</button>}
        </header>
        {options.length === 0 ? (
          <div className="grid justify-items-center gap-3 rounded-xl border border-dashed border-zinc-700 px-4 py-10 text-center">
            <Layers aria-hidden="true" className="h-7 w-7 text-zinc-500" />
            <button type="button" className="gd-secondary" onClick={addOption}>+ Adicionar opção</button>
          </div>
        ) : options.map((option, index) => (
          <VariantOptionEditor
            key={option.uid ?? index}
            option={option}
            order={index + 1}
            typed={typed}
            presets={presets}
            takenCodes={new Set(options.filter((_, i) => i !== index).map((o) => o.code || optionCode(o.name)))}
            onChange={(patch) => patchOption(index, patch)}
            onRenameValue={(from, to) => renameValue(index, from, to)}
            onRemove={() => updateOptions(options.filter((_, i) => i !== index))}
          />
        ))}
      </section>

      {(hasCombos || options.length > 0) && (
        <section className="gd-panel grid gap-3">
          <header className="gd-panel-head !mb-0"><div><h2>Preços</h2><p>Digite o preço base; desconto, Pix e parcelas são calculados pelas regras. Vazio = o preço é definido no produto.</p></div></header>
          <TemplatePricingPanel pricing={pricing} onPricing={setPricing} rows={rows} options={options} plan={plan}
            onBase={(keys, value) => setRows((cur) => cur.map((v) => (!keys || keys.has(v.key) ? { ...v, price: value } : v)))} />
        </section>
      )}

      {templateId && (
        <section className="gd-panel grid gap-2">
          <header className="gd-panel-head !mb-0"><div><h2>Produtos que usam este modelo</h2><p>{products.length ? "Ao salvar, você escolhe quais recebem a mudança." : "Nenhum ainda. Escolha o modelo na aba Variações do produto."}</p></div></header>
          {products.length > 0 && (
            <ul className="divide-y divide-zinc-800 text-sm">
              {products.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/admin/produtos/${p.id}`} className="font-semibold text-white hover:underline">{p.name}</Link>
                  <span className="text-xs text-zinc-500">{STATUS[p.status] ?? p.status}{p.custom ? ` · ${p.custom} preço${p.custom === 1 ? "" : "s"} personalizado${p.custom === 1 ? "" : "s"}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {results && results.length > 0 && (
        <div role="status" className="gd-panel grid gap-1 text-sm">
          <p className="font-bold text-white">Modelo aplicado</p>
          {results.map((r) => (
            <p key={r.id} className={`flex items-center gap-2 text-xs ${r.ok ? "text-zinc-300" : "text-red-300"}`}>
              {r.ok ? <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-emerald-400" /> : <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" />}
              {r.name}: {r.ok ? `${r.prices} preço${r.prices === 1 ? "" : "s"} atualizado${r.prices === 1 ? "" : "s"}` : r.error}
            </p>
          ))}
        </div>
      )}
      {message && <p role="status" className="text-sm text-zinc-300">{message}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {templateId ? (
          confirmDelete ? (
            <span className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              Excluir o modelo? Os produtos ficam com as opções e preços que já têm.
              <button type="button" className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" disabled={saving} onClick={remove}>Excluir</button>
              <button type="button" className={ghost} onClick={() => setConfirmDelete(false)}>Cancelar</button>
            </span>
          ) : <button type="button" className={`${ghost} inline-flex items-center gap-1.5`} onClick={() => setConfirmDelete(true)}><Trash2 aria-hidden="true" className="h-3.5 w-3.5" />Excluir modelo</button>
        ) : <span />}
        <button type="submit" className="gd-primary" disabled={saving}>{saving ? "Salvando..." : templateId ? "Salvar modelo" : "Criar modelo"}</button>
      </div>

      {applyOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={(e) => { if (e.target === e.currentTarget) setApplyOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="apply-title" className="grid max-h-[85vh] w-full max-w-lg gap-3 overflow-auto rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl">
            <div>
              <h2 id="apply-title" className="text-base font-bold text-white">Levar a mudança para quais produtos?</h2>
              <p className="mt-1 text-xs leading-5 text-zinc-400">
                Os marcados recebem nomes, cores e preços do modelo{renamedCount ? ` (e ${renamedCount} valor${renamedCount === 1 ? "" : "es"} renomeado${renamedCount === 1 ? "" : "s"})` : ""}.
                Preços personalizados no produto são mantidos. Estoque, fotos e textos não mudam. Os desmarcados ficam como estão.
              </p>
            </div>
            <div className="flex gap-2 text-xs">
              <button type="button" className={ghost} onClick={() => setChosen(new Set(products.map((p) => p.id)))}>Marcar todos</button>
              <button type="button" className={ghost} onClick={() => setChosen(new Set())}>Desmarcar todos</button>
            </div>
            <ul className="grid gap-1">
              {products.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-800/60">
                    <input type="checkbox" className="h-4 w-4 accent-red-600" checked={chosen.has(p.id)}
                      onChange={() => setChosen((cur) => { const n = new Set(cur); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} />
                    <span className="min-w-0 flex-1 truncate text-white">{p.name}</span>
                    <span className="shrink-0 text-[11px] text-zinc-500">{STATUS[p.status] ?? p.status}{p.custom ? ` · ${p.custom} personalizado${p.custom === 1 ? "" : "s"}` : ""}</span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={ghost} onClick={() => setApplyOpen(false)} disabled={saving}>Cancelar</button>
              <button type="button" className="gd-secondary" onClick={() => save([])} disabled={saving}>Salvar só o modelo</button>
              <button type="button" className="gd-primary" onClick={() => save([...chosen])} disabled={saving || chosen.size === 0}>
                {saving ? "Aplicando..." : `Salvar e aplicar em ${chosen.size}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
