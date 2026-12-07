"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, CircleDollarSign, FileText, GripVertical, Image as ImageIcon, ImagePlus, Images, Layers, Link2, Save, Settings2, Sparkles, Star, Trash2, Truck, type LucideIcon } from "lucide-react";
import { AdminSelect } from "./AdminSelect";
import { MediaPicker } from "./MediaPicker";
import { RichTextEditor } from "./RichTextEditor";
import { ProductHighlightsSection, defaultUsage, emptyHighlight, emptyHighlights, isoToLocalInput, localInputToIso, type HighlightUsage, type HighlightsState } from "./ProductHighlightsSection";
import { normalizeTags, optionCode, parseSpecsText, parseVideoUrl, specsToText } from "@/lib/catalog-normalize";
import { slugify } from "@/lib/slug";
import type { ProductDetail } from "@/lib/server/catalog";
import { ProductPreview } from "./ProductPreview";
import { emptyPresets, isColorOption, isDisplay, presetByCode, presetByName, resolveImageOption, type OptionValueDef, type SavedPresets } from "@/lib/variant-options";
import { swatchOf } from "./VariantOptionEditor";
import { VariantOptionEditor } from "./VariantOptionEditor";
import { HeaderDock } from "./HeaderDock";
import { VariantMatrix } from "./VariantMatrix";
import VariantDimensions, { DIM_FIELDS } from "./VariantDimensions";
import { combinable, combine, emptyVariant, newOptionUid, orderRows, variantKey, type OptionDef, type VariantRow } from "./variant-form";
import { DragGrip } from "./DragGrip";
import { TemplateOptionCard, TemplatePicker } from "./ProductTemplatePicker";
import { markCustom, templateFor, withTemplatePrices } from "./template-form";
import { installmentsFor, type VariantTemplate } from "@/lib/variant-templates";

type Meta = { categories: { id: string; name: string }[]; locations: { id: string; name: string }[]; tags: string[] };
type Media = { url: string; alt: string; width?: number | null; height?: number | null; bytes?: number | null; optionValue?: string };

const TYPES = [
  ["console", "Console"], ["jogo", "Jogo"], ["acessorio", "Acessório"], ["gift", "Gift Card"], ["hardware", "Hardware"],
  ["pc", "PC Gamer"], ["notebook", "Notebook"], ["periferico", "Periférico"], ["retro", "Retrô"],
] as const;

const input = "mt-1 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red";
const label = "text-xs font-bold uppercase tracking-wide text-zinc-400";
const hint = "mt-1 block text-[11px] leading-4 text-zinc-500";
const ghost = "rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:border-dino-red hover:text-white disabled:opacity-40";

export function AdminProductForm({ productId }: { productId?: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [meta, setMeta] = useState<Meta>({ categories: [], locations: [], tags: [] });
  const [loading, setLoading] = useState(Boolean(productId));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [type, setType] = useState("console");
  const [highlights, setHighlights] = useState<HighlightsState>(emptyHighlights);
  const [usage, setUsage] = useState<HighlightUsage>(defaultUsage);
  const [form, setForm] = useState<Record<string, string>>({ status: "draft", visibility: "visible", condition: "novo", warrantyMonths: "12", weightGrams: "", widthMm: "", heightMm: "", lengthMm: "", videoUrl: "", locationId: "" });
  const [media, setMedia] = useState<Media[]>([]);
  const [urlDraft, setUrlDraft] = useState("");
  const [picking, setPicking] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [options, setOptions] = useState<OptionDef[]>([]);
  const [variants, setVariants] = useState<VariantRow[]>([emptyVariant()]);
  const [extras, setExtras] = useState(false); // preço do Pix e foto por variação (precisa da migration 18 no banco)
  const [typed, setTyped] = useState(false); // tipo de campo, cor exata e adicionais (migration 21)
  const [presets, setPresets] = useState<SavedPresets>(emptyPresets);
  const [templates, setTemplates] = useState<VariantTemplate[]>([]);
  const [inBoxText, setInBoxText] = useState("");
  const [specsText, setSpecsText] = useState("");
  const [faq, setFaq] = useState<{ q: string; a: string }[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [panel, setPanel] = useState<PanelKey>("geral");
  // As abas ficam no HeaderDock (gruda e se une ao cabeçalho). Aqui só o Salvar do rodapé: no celular a
  // navegação de baixo é fixa na tela, e o Salvar fica logo acima dela.
  useEffect(() => {
    const root = document.documentElement;
    const dock = document.querySelector<HTMLElement>(".gd-dock-bottom");
    const place = () => {
      const fixedDock = dock && getComputedStyle(dock).position === "fixed" ? window.innerHeight - dock.getBoundingClientRect().top + 10 : 16;
      root.style.setProperty("--pf-savebar-bottom", `${Math.round(fixedDock)}px`);
    };
    place();
    const watch = new ResizeObserver(place);
    if (dock) watch.observe(dock);
    window.addEventListener("resize", place);
    return () => { watch.disconnect(); window.removeEventListener("resize", place); root.style.removeProperty("--pf-savebar-bottom"); };
  }, []);
  // Galeria por cor (migration 22): opção que comanda as fotos ("" = automático/Cor, "-" = nenhuma) e a aba aberta.
  const [mediaOptions, setMediaOptions] = useState(false);
  const [imageOption, setImageOption] = useState("");
  const [photoTab, setPhotoTab] = useState("all");
  // Dados salvos que o formulário não edita (endereço, destaques do produto, vendidos, nota): só para a prévia.
  const [saved, setSaved] = useState<{ slug: string; highlights: ProductDetail["highlights"]; soldCount: number; rating: number | null } | null>(null);
  const [slugEdited, setSlugEdited] = useState(Boolean(productId));

  useEffect(() => {
    fetch("/api/admin/products").then((r) => r.json()).then((data) => { setMeta({ categories: data.categories ?? [], locations: data.locations ?? [], tags: data.tags ?? [] }); setExtras(Boolean(data.variantExtras)); setTyped(Boolean(data.optionTypes)); setMediaOptions(Boolean(data.mediaOptions)); if (!productId && data.highlightUsage) setUsage(data.highlightUsage); }).catch(() => setMessage("Não foi possível carregar categorias."));
    fetch("/api/admin/products/presets").then((r) => (r.ok ? r.json() : null)).then((data) => { if (data?.presets) setPresets(data.presets); }).catch(() => {});
    fetch("/api/admin/variant-templates").then((r) => (r.ok ? r.json() : null)).then((data) => { if (Array.isArray(data?.templates)) setTemplates(data.templates); }).catch(() => {});
    if (!productId) return;
    fetch(`/api/admin/products/${productId}`).then((r) => r.json()).then((data) => {
      const p = data.product;
      setSlugEdited(true);
      setSaved({ slug: p.slug ?? "", highlights: Array.isArray(p.highlights) ? p.highlights : [], soldCount: Number(p.sold_count ?? 0), rating: p.rating != null ? Number(p.rating) : null });
      const facets = Object.fromEntries((data.facets ?? []).map((f: { key: string; value: string }) => [f.key, f.value]));
      const first = data.variants?.[0] ?? {};
      setType(facets.product_type ?? "console");
      if (data.homeHighlights) {
        const fromApi = (slot: "hero" | "flash") => ({ ...emptyHighlight(), ...data.homeHighlights[slot], endsAt: isoToLocalInput(data.homeHighlights[slot]?.endsAt ?? "") });
        setHighlights({ hero: fromApi("hero"), flash: fromApi("flash") });
      }
      if (data.highlightUsage) setUsage(data.highlightUsage);
      setForm({
        name: p.name ?? "", slug: p.slug ?? "", sku: p.sku ?? "", categoryId: p.category_id ?? "", brand: p.brand ?? "", platform: facets.platform ?? "", releaseYear: facets.release_year ?? "",
        tagline: p.tagline ?? "", description: p.description ?? "", condition: p.condition ?? "novo", status: p.status ?? "draft", visibility: p.visibility ?? "visible",
        warrantyMonths: String(p.warranty_months ?? 12), warrantyText: p.warranty_text ?? "", videoUrl: p.video_url ?? "", badge: p.badge ?? "",
        interestFreeInstallments: String(p.interest_free_installments ?? 0),
        weightGrams: first.weight_grams ? String(first.weight_grams) : "", widthMm: first.width_mm ? String(first.width_mm) : "", heightMm: first.height_mm ? String(first.height_mm) : "", lengthMm: first.length_mm ? String(first.length_mm) : "", locationId: "",
      });
      setInBoxText(((p.in_box ?? []) as string[]).join("\n"));
      setSpecsText(specsToText(p.specs));
      setFaq(((p.faq ?? []) as { q: string; a: string }[]).map((f) => ({ q: f.q, a: f.a })));
      setMedia((data.media ?? []).map((m: Media & { option_value?: string | null }) => ({ url: m.url, alt: m.alt, width: m.width, height: m.height, bytes: m.bytes, ...(m.option_value ? { optionValue: m.option_value } : {}) })));
      setImageOption(typeof p.image_option === "string" ? p.image_option : "");
      setTags(data.tags ?? []);
      const loadedOptions: OptionDef[] = (data.options ?? []).map((o: { code: string; name: string; display?: string; values: (string | OptionValueDef)[] }) => ({
        uid: newOptionUid(), code: o.code, name: o.name, draft: "", custom: !presetByName(o.name),
        ...(data.templates?.options?.[o.code] ? { templateId: data.templates.options[o.code] as string } : {}),
        display: isDisplay(o.display) ? o.display : "buttons",
        values: o.values.map((v) => (typeof v === "string" ? { label: v } : { label: v.label, swatch: v.swatch ?? null, price: Number(v.price ?? 0) })),
      }));
      setOptions(loadedOptions);
      const customKeys = new Set(((data.templates?.custom ?? []) as Record<string, string>[]).map((c) => variantKey(c)));
      // As linhas chegam por preço; aqui seguem a ordem personalizada (variações e valores), como na loja.
      setVariants(orderRows(loadedOptions, (data.variants ?? []).map((v: Record<string, unknown>) => ({
        key: variantKey((v.options ?? {}) as Record<string, string>), priceCustom: customKeys.has(variantKey((v.options ?? {}) as Record<string, string>)), id: v.id as string, sku: v.sku as string, options: (v.options ?? {}) as Record<string, string>,
        price: String(v.price ?? ""), compareAt: v.compare_at && Number(v.compare_at) > Number(v.price) ? String(v.compare_at) : "", cashPrice: v.cash_price ? String(v.cash_price) : "", imageUrl: typeof v.image_url === "string" ? v.image_url : "", stock: String(v.stock ?? 0), minStock: String(v.min_stock ?? 0), maxInstallments: String(v.max_installments ?? 10),
        // Só mostra como medida própria o que difere da medida do produto (a da primeira variação).
        ...Object.fromEntries(DIM_FIELDS.map(([field, column]) => [field, v[column] && v[column] !== first[column] ? String(v[column]) : ""])),
      }))));
    }).finally(() => setLoading(false));
  }, [productId]);

  const set = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const video = useMemo(() => parseVideoUrl(form.videoUrl), [form.videoUrl]);
  const hasOptions = options.length > 0;
  const hasCombos = combinable(options).length > 0;

  // ---- imagens
  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setDragging(false);
    setUploading(true); setMessage("");
    const body = new FormData();
    body.set("name", form.name ?? "");
    Array.from(files).forEach((f) => body.append("files", f));
    const response = await fetch("/api/admin/uploads", { method: "POST", body });
    const data = await response.json().catch(() => ({}));
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!response.ok) return setMessage(data.error ?? "Falha no envio das imagens.");
    setMedia((current) => [...current, ...tagNew(data.files as Media[])]);
  }
  // ---- galeria por cor: qual opção comanda as fotos, seus valores e a aba aberta
  const photoAxis = useMemo(() => {
    const usable = options.filter((o) => o.name.trim() && o.values.length).map((o) => ({ id: o.code || optionCode(o.name), name: o.name.trim(), display: o.display, values: o.values }));
    const choices = usable.filter((o) => o.display !== "multiselect" && o.values.length > 1);
    const id = mediaOptions ? resolveImageOption(imageOption || null, usable) : null;
    const axis = usable.find((o) => o.id === id);
    const auto = mediaOptions ? resolveImageOption(null, usable) : null;
    return { id: axis ? axis.id : null, name: axis?.name ?? "", values: axis?.values ?? [], isColor: axis ? isColorOption(axis.id, axis.name) : false, choices, autoName: usable.find((o) => o.id === auto)?.name ?? null };
  }, [options, mediaOptions, imageOption]);
  const photoValues = photoAxis.values.map((v) => v.label);
  const ownsPhoto = (m: Media) => Boolean(m.optionValue && photoValues.includes(m.optionValue));
  const tab = photoAxis.id && (photoTab === "shared" || photoValues.includes(photoTab)) ? photoTab : "all";
  const tabValue = tab !== "all" && tab !== "shared" ? tab : undefined;
  /** Fotos novas entram na cor da aba aberta (em "Todas" e "Compartilhadas", ficam compartilhadas). */
  const tagNew = (items: Media[]): Media[] => (tabValue ? items.map((m) => ({ ...m, optionValue: tabValue })) : items);
  const showsPhoto = (m: Media) => tab === "all" || (tab === "shared" ? !ownsPhoto(m) : m.optionValue === tab);

  // Arrastar para reordenar: a capa (1ª) fica fixa; as demais trocam de lugar entre si. Troca de capa só pelo botão "Capa".
  const galleryRef = useRef<HTMLUListElement>(null);
  const [imgDrag, setImgDrag] = useState<number | null>(null);
  const imgDragProps = (i: number) => i === 0 ? { "data-midx": i } : {
    "data-midx": i,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, button:not([data-mgrip])")) return;
      if (e.pointerType !== "mouse" && !t.closest("[data-mgrip]")) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setImgDrag(i);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (imgDrag === null) return;
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-midx]");
      if (!el || !galleryRef.current?.contains(el)) return;
      const to = Number(el.dataset.midx);
      if (to >= 1 && to !== imgDrag) { move(imgDrag, to); setImgDrag(to); }
    },
    onPointerUp: () => setImgDrag(null),
    onPointerCancel: () => setImgDrag(null),
  };
  const move = (from: number, to: number) => setMedia((current) => { if (to < 0 || to >= current.length) return current; const next = [...current]; const [item] = next.splice(from, 1); next.splice(to, 0, item); return next; });
  function addUrl() {
    const url = urlDraft.trim();
    if (!/^https?:\/\//i.test(url)) return setMessage("Cole um link de imagem que comece com https://");
    setMedia((current) => [...current, ...tagNew([{ url, alt: form.name ?? "" }])]); setUrlDraft(""); setMessage("");
  }

  // ---- tags
  function addTags(raw: string) {
    const merged = normalizeTags([...tags, ...raw.split(",")], new Map(), { name: form.name }, 12);
    setTags(merged); setTagDraft("");
  }

  // ---- opções e variações
  // Linhas que seguem um modelo de variação recebem os preços dele (as personalizadas ficam como estão).
  const updateOptions = (next: OptionDef[]) => { setOptions(next); setVariants((current) => withTemplatePrices(combine(next, current), next, templates)); };
  /** Usa um modelo: as opções dele entram (ou substituem as de mesmo código) só com os valores marcados. */
  const addTemplate = (t: VariantTemplate, picked: Record<string, string[]>) => {
    const fromTemplate: OptionDef[] = t.options.map((o) => ({
      uid: newOptionUid(), code: o.code, name: o.name, display: isDisplay(o.display) ? o.display : "buttons", draft: "", custom: !presetByName(o.name), templateId: t.id,
      values: o.values.filter((v) => (picked[o.code] ?? []).includes(v.label)).map((v) => ({ label: v.label, swatch: v.swatch ?? null, price: Number(v.price ?? 0) })),
    }));
    const kept = options.filter((o) => !fromTemplate.some((n) => n.code === (o.code || optionCode(o.name))));
    updateOptions([...kept, ...fromTemplate]);
    set("interestFreeInstallments", String(installmentsFor(t.pricing).interestFree));
  };
  const restoreTemplatePrices = (templateId: string) => setVariants((cur) => withTemplatePrices(
    cur.map((v) => (v.priceCustom && templateFor({ ...v, priceCustom: false }, options, templates)?.template.id === templateId ? { ...v, priceCustom: false } : v)), options, templates));
  const addOption = () => updateOptions([...options, { uid: newOptionUid(), code: "", name: "", display: "buttons", values: [], draft: "" }]);
  // Ordem das variações (Cor antes de Armazenamento...): é a ordem na página do produto e agrupa as linhas da tabela.
  const optionListRef = useRef<HTMLDivElement>(null);
  const [optionDrag, setOptionDrag] = useState<number | null>(null);
  const moveOption = (from: number, to: number) => {
    if (from === to || to < 0 || to >= options.length) return;
    const next = [...options];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    updateOptions(next);
  };
  const patchOption = (index: number, patch: Partial<OptionDef>) => {
    const prev = options[index];
    const next = options.map((o, i) => (i === index ? { ...o, ...patch } : o));
    if (patch.name !== undefined) next[index].code = optionCode(patch.name);
    // Só recombina quando muda o que gera variações (valores, nome do tipo ou se virou/deixou de ser adicional).
    const labels = (o: OptionDef) => o.values.map((v) => v.label).join("\u0000");
    const recombine = labels(prev) !== labels(next[index]) || prev.code !== next[index].code || (prev.display === "multiselect") !== (next[index].display === "multiselect");
    const from = prev.code; const to = next[index].code;
    if (from && to && from !== to) {
      // Renomeou a variação: as combinações já cadastradas passam a usar o código novo (mantém preço e estoque).
      setVariants((cur) => cur.map((v) => {
        if (!(from in v.options)) return v;
        const o = { ...v.options, [to]: v.options[from] };
        delete o[from];
        return { ...v, options: o, key: variantKey(o) };
      }));
    }
    if (recombine) updateOptions(next); else setOptions(next);
  };
  /** Renomeia um valor (ex.: "120GB" → "120GB Até 15 Jogos") sem perder as combinações: preço, estoque e SKU
   *  seguem a linha, e as fotos marcadas com o nome antigo passam para o novo. */
  const renameOptionValue = (index: number, from: string, to: string) => {
    const option = options[index];
    const code = option.code || optionCode(option.name);
    const next = options.map((o, i) => (i === index ? { ...o, values: o.values.map((v) => (v.label === from ? { ...v, label: to } : v)) } : o));
    setVariants((cur) => cur.map((v) => {
      if (v.options[code] !== from) return v;
      const o = { ...v.options, [code]: to };
      return { ...v, options: o, key: variantKey(o) };
    }));
    if (photoAxis.id === code) {
      setMedia((c) => c.map((m) => (m.optionValue === from ? { ...m, optionValue: to } : m)));
      if (photoTab === from) setPhotoTab(to);
    }
    updateOptions(next);
  };
  const patchVariant = (key: string, patch: Partial<VariantRow>) => setVariants((current) => current.map((v) => (v.key === key ? { ...v, ...markCustom(v, patch, options, templates) } : v)));
  /** Arrastar uma linha da tabela (uma variação só) muda a ordem do valor dela, que é a ordem na loja. */
  const rowOption = combinable(options).length === 1 ? combinable(options)[0] : null;
  const moveRow = (from: number, to: number) => {
    if (!rowOption) return;
    const fi = rowOption.values.findIndex((v) => v.label === variants[from]?.options[rowOption.code]);
    const ti = rowOption.values.findIndex((v) => v.label === variants[to]?.options[rowOption.code]);
    if (fi < 0 || ti < 0 || fi === ti) return;
    const values = [...rowOption.values];
    const [item] = values.splice(fi, 1);
    values.splice(ti, 0, item);
    patchOption(options.indexOf(rowOption), { values });
  };
  const bulkVariants = (keys: Set<string>, update: (v: VariantRow) => Partial<VariantRow>) => setVariants((current) => current.map((v) => (keys.has(v.key) ? { ...v, ...markCustom(v, update(v), options, templates) } : v)));

  /** Guarda tipos personalizados e valores novos dos tipos prontos para os próximos produtos (não bloqueia o salvar). */
  async function rememberOptions(list: OptionDef[]) {
    if (!typed) return;
    for (const o of list) {
      const code = o.code || optionCode(o.name);
      const preset = presetByCode(code);
      const values = preset ? o.values.filter((v) => !preset.suggestions.some((s) => s.toLowerCase() === v.label.toLowerCase())) : o.values;
      if (!o.name.trim() || values.length === 0) continue;
      const res = await fetch("/api/admin/products/presets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name: o.name.trim(), display: o.display, values }) }).catch(() => null);
      const data = res && res.ok ? await res.json().catch(() => null) : null;
      if (data?.presets) setPresets(data.presets);
    }
  }

  // Prévia: o produto montado com o que está no formulário agora (só calcula com o modal aberto).
  const previewProduct = useMemo<ProductDetail | null>(() => {
    if (!previewOpen) return null;
    const num = (v?: string) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
    const rows = variants.map((v) => {
      const price = num(v.price), compare = num(v.compareAt), cash = num(v.cashPrice);
      return {
        options: v.options, price, compareAt: compare > price ? compare : null, available: Math.max(0, Math.trunc(num(v.stock))),
        cashPrice: extras && cash > 0 && cash < price ? cash : null, image: extras && v.imageUrl ? v.imageUrl : null, maxInstallments: String(v.maxInstallments ?? "").trim() === "" ? 10 : num(v.maxInstallments),
      };
    });
    const available = rows.reduce((sum, r) => sum + r.available, 0);
    const priced = rows.filter((r) => r.price > 0).sort((a, b) => a.price - b.price);
    const base = priced.find((r) => r.available > 0) ?? priced[0];
    const price = base?.price ?? 0;
    const compareAt = base?.compareAt ?? null;
    const usable = options.filter((o) => o.name.trim() && o.values.length);
    return {
      id: productId ?? "previa", slug: saved?.slug || "previa", sku: form.sku ?? "", name: form.name?.trim() || "Nome do produto",
      brand: form.brand ?? "", condition: form.condition ?? "novo", categorySlug: "", categoryName: meta.categories.find((c) => c.id === form.categoryId)?.name ?? "",
      tagline: form.tagline ?? "", description: form.description?.trim() ? form.description : null, badge: form.badge?.trim() || null,
      price, compareAt, discount: compareAt ? Math.round((1 - price / compareAt) * 100) : null, available, inStock: available > 0,
      soldCount: saved?.soldCount ?? 0, rating: saved?.rating ?? null,
      warrantyMonths: num(form.warrantyMonths) || 12, warrantyText: form.warrantyText?.trim() || null,
      maxInstallments: Math.max(0, ...rows.map((r) => r.maxInstallments)),
      interestFreeInstallments: Math.min(12, Math.max(0, num(form.interestFreeInstallments))),
      gallery: media.map((m) => ({ src: m.url, alt: m.alt || form.name || "", ...(photoAxis.id && m.optionValue && photoAxis.values.some((v) => v.label === m.optionValue) ? { optionValue: m.optionValue } : {}) })),
      imageOption: photoAxis.id,
      options: usable.map((o) => {
        const code = o.code || optionCode(o.name);
        const addon = typed && o.display === "multiselect";
        return {
          id: code, name: o.name.trim(), display: typed ? o.display : "buttons",
          values: o.values.map((v) => ({
            label: v.label, swatch: v.swatch ?? null, price: addon ? v.price ?? 0 : 0,
            available: addon ? available > 0 : rows.some((r) => r.options[code] === v.label && r.available > 0),
          })),
        };
      }),
      highlights: saved?.highlights ?? [],
      specs: parseSpecsText(specsText), inBox: inBoxText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
      faq: faq.filter((f) => f.q.trim() && f.a.trim()),
      unit: null, facets: {}, videoUrl: form.videoUrl?.trim() || null,
      variants: rows.map((r) => ({ options: r.options, price: r.price, compareAt: r.compareAt, available: r.available, cashPrice: r.cashPrice, image: r.image })),
    };
  }, [previewOpen, variants, options, form, media, specsText, inBoxText, faq, meta.categories, saved, extras, typed, productId, photoAxis]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setMessage("");
    const usableOptions = options.filter((o) => o.name.trim() && o.values.length).map(({ code, name, values, display, templateId }) => ({
      code: code || optionCode(name), name: name.trim(), display, templateId: templateId ?? null,
      values: typed ? values.map((v) => ({ label: v.label, swatch: v.swatch ?? null, price: display === "multiselect" ? v.price ?? 0 : 0 })) : values.map((v) => v.label),
    }));
    const body = {
      ...form, productType: type, tags, options: usableOptions,
      // Cor da foto só vale se ainda for um valor da opção de fotos; sem opção de fotos, guarda como está.
      media: media.map((m) => ({ ...m, optionValue: !photoAxis.id || ownsPhoto(m) ? m.optionValue : undefined })),
      ...(mediaOptions ? { imageOption } : {}), locationId: form.locationId || undefined,
      // A foto da variação só vale se ainda está na galeria do produto.
      templateLinks: true,
      variants: variants.map((v) => ({ id: v.id, sku: v.sku, options: v.options, priceCustom: Boolean(v.priceCustom), price: v.price, compareAt: v.compareAt, stock: v.stock, minStock: v.minStock, maxInstallments: v.maxInstallments, weightGrams: v.weightGrams ?? "", widthMm: v.widthMm ?? "", heightMm: v.heightMm ?? "", lengthMm: v.lengthMm ?? "", ...(extras ? { cashPrice: v.cashPrice, imageUrl: media.some((m) => m.url === v.imageUrl) ? v.imageUrl : "" } : {}) })),
      homeHighlights: { hero: { ...highlights.hero }, flash: { ...highlights.flash, endsAt: localInputToIso(highlights.flash.endsAt) } },
      specsText, inBox: inBoxText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), faq,
    };
    const response = await fetch(productId ? `/api/admin/products/${productId}` : "/api/admin/products", { method: productId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    setSaving(false);
    if (!response.ok) return setMessage(data.error ?? "Não foi possível salvar.");
    await rememberOptions(options);
    router.push("/admin/produtos"); router.refresh();
  }

  if (loading) return <p className="text-zinc-400">Carregando produto...</p>;
  const field = (name: string, title: string, opts: { placeholder?: string; type?: string; readOnly?: boolean } = {}) => (
    <label className="block"><span className={label}>{title}</span><input className={input} type={opts.type ?? "text"} value={form[name] ?? ""} placeholder={opts.placeholder} readOnly={opts.readOnly} onChange={(e) => set(name, e.target.value)} /></label>
  );
  const cell = "h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm text-white outline-none focus:border-dino-red";

  // Ícones e contadores das abas; a aba com campo inválido abre sozinha ao salvar (ver onInvalidCapture).
  const optionCount = options.filter((o) => o.name.trim()).length;
  const tabs: { key: PanelKey; label: string; icon: LucideIcon; count?: number }[] = [
    { key: "geral", label: "Geral", icon: Settings2 },
    { key: "imagens", label: "Imagens", icon: ImageIcon, count: media.length },
    { key: "variacoes", label: "Variações", icon: Layers, count: optionCount },
    { key: "preco", label: "Preço e estoque", icon: CircleDollarSign, count: hasCombos ? variants.length : undefined },
    { key: "entrega", label: "Entrega", icon: Truck },
    { key: "descricao", label: "Descrição", icon: FileText },
    { key: "destaques", label: "Destaques", icon: Sparkles },
  ];

  return <form onSubmit={submit} className="space-y-4"
    onInvalidCapture={(e) => {
      // Campo obrigatório numa aba fechada: o navegador não consegue mostrá-lo. Abre a aba e mostra o aviso.
      const target = e.target as HTMLInputElement;
      const owner = target.closest<HTMLElement>("[data-panel]")?.dataset.panel as PanelKey | undefined;
      if (owner && owner !== panel) { setPanel(owner); setTimeout(() => target.reportValidity?.(), 60); }
    }}>
    <ProductPreview open={previewOpen} onOpenChange={setPreviewOpen} product={previewProduct} />

    <HeaderDock className="pf-toolbar">
      <nav className="gd-tabs pf-tabs" role="tablist" aria-label="Seções do produto">
        {tabs.map(({ key, label: text, icon: Icon, count }) => (
          <button key={key} type="button" role="tab" id={`pf-tab-${key}`} aria-controls={`pf-panel-${key}`} aria-selected={panel === key} onClick={() => setPanel(key)}>
            <Icon aria-hidden="true" />{text}{count ? <span className="gd-tab-count">{count}</span> : null}
          </button>
        ))}
      </nav>
    </HeaderDock>

    <TabPanel id="geral" current={panel}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="grid gap-4">
          <Section title="Identificação" help="Nome, endereço e onde o produto aparece no catálogo.">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block md:col-span-2"><span className={label}>Nome comercial *</span><input required className={input} value={form.name ?? ""} placeholder="Ex.: PlayStation 5 Slim 1TB" onChange={(e) => { const name = e.target.value; setForm((current) => ({ ...current, name, slug: slugEdited ? (current.slug ?? "") : slugify(name) })); }} /></label>
              <label className="block"><span className={label}>Slug do produto *</span><input required className={input} value={form.slug ?? ""} placeholder="gerado pelo nome" onChange={(e) => { const value = e.target.value; setSlugEdited(true); set("slug", value); }} /><span className={hint}>Endereço /produto/slug. Ao trocar, o antigo continua redirecionando.</span></label>
              {field("sku", "ID DinoBlack (SKU)", { placeholder: "Gerado automaticamente: DB-JGO-00001", readOnly: Boolean(productId) })}
              <label className="block"><span className={label}>Tipo de produto *</span><AdminSelect value={type} onValueChange={setType} options={TYPES.map(([value, title]) => ({ value, label: title }))} aria-label="Tipo de produto" /></label>
              <label className="block"><span className={label}>Categoria *</span><AdminSelect value={form.categoryId ?? ""} onValueChange={(value) => set("categoryId", value)} required options={[{ value: "", label: "Selecione..." }, ...meta.categories.map((c) => ({ value: c.id, label: c.name }))]} aria-label="Categoria" /></label>
            </div>
          </Section>
          <Section title="Ficha" help="Dados usados nos filtros e na busca da loja.">
            <div className="grid gap-4 md:grid-cols-3">
              {field("brand", "Marca", { placeholder: "Sony, Nintendo, Microsoft..." })}
              {field("platform", "Plataforma", { placeholder: "PlayStation 5, Xbox Series..." })}
              {field("releaseYear", "Ano / geração", { placeholder: "2025" })}
            </div>
          </Section>
        </div>
        <div className="grid gap-4">
          <Section title="Publicação" help="Como e se o produto aparece na loja.">
            <label className="block"><span className={label}>Status</span><AdminSelect value={form.status} onValueChange={(value) => set("status", value)} options={[{ value: "draft", label: "Rascunho" }, { value: "published", label: "Publicado" }, { value: "scheduled", label: "Agendado" }, { value: "archived", label: "Arquivado" }]} aria-label="Status" /></label>
            <label className="block"><span className={label}>Visibilidade na loja</span><AdminSelect value={form.visibility} onValueChange={(value) => set("visibility", value)} options={[{ value: "visible", label: "Visível nas listas e na busca" }, { value: "hidden", label: "Oculto (só pelo link direto)" }]} aria-label="Visibilidade" /></label>
            <label className="block"><span className={label}>Condição</span><AdminSelect value={form.condition} onValueChange={(value) => set("condition", value)} options={[{ value: "novo", label: "Novo" }, { value: "seminovo", label: "Seminovo" }, { value: "raridade", label: "Raridade" }, { value: "pre_venda", label: "Pré-venda" }]} aria-label="Condição" /></label>
            {field("badge", "Selo (opcional)", { placeholder: "Ex.: Lançamento" })}
          </Section>
          <Section title="Garantia">
            <div className="grid grid-cols-[110px_1fr] gap-3">
              {field("warrantyMonths", "Meses", { type: "number" })}
              {field("warrantyText", "Texto da garantia", { placeholder: "Garantia de 12 meses DinoBlack." })}
            </div>
          </Section>
        </div>
      </div>
    </TabPanel>

    <TabPanel id="imagens" current={panel}>
      <Section title="Imagens" help="A primeira é a capa. Arraste para ordenar; as imagens viram WebP otimizado automaticamente.">
      {mediaOptions && photoAxis.choices.length > 0 && (
        <div className="grid gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className={label}>Fotos por</span>
            <div className="w-full max-w-[240px]"><AdminSelect
              value={imageOption}
              onValueChange={(v) => { setImageOption(v); setPhotoTab("all"); }}
              aria-label="Opção que comanda as fotos"
              options={[
                { value: "", label: photoAxis.autoName ? `Automático (${photoAxis.autoName})` : "Automático (nenhuma)" },
                ...photoAxis.choices.map((c) => ({ value: c.id, label: c.name })),
                { value: "-", label: "Nenhuma (galeria única)" },
              ]}
            /></div>
            <p className="min-w-[220px] flex-1 text-[11px] leading-4 text-zinc-500">{photoAxis.id ? `Cada ${photoAxis.name.toLowerCase()} tem as próprias fotos; as compartilhadas aparecem em todas.` : "Todas as fotos aparecem para qualquer escolha."}</p>
          </div>
          {photoAxis.id && (
            <div role="tablist" aria-label={`Fotos por ${photoAxis.name}`} className="flex flex-wrap gap-1.5">
              {[
                { key: "all", text: "Todas", count: media.length, swatch: null as string | null },
                { key: "shared", text: "Compartilhadas", count: media.filter((m) => !ownsPhoto(m)).length, swatch: null as string | null },
                ...photoAxis.values.map((v) => ({ key: v.label, text: v.label, count: media.filter((m) => m.optionValue === v.label).length, swatch: photoAxis.isColor ? swatchOf(v) : null })),
              ].map((t) => {
                const empty = t.key !== "all" && t.key !== "shared" && t.count === 0;
                return (
                  <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setPhotoTab(t.key)} title={empty ? `${t.text}: ainda sem fotos` : undefined}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${tab === t.key ? "bg-dino-red text-white" : "bg-zinc-800/70 text-zinc-300 hover:bg-zinc-700 hover:text-white"}`}>
                    {t.swatch && <span aria-hidden className="h-3 w-3 rounded-full border border-white/30" style={{ background: t.swatch }} />}
                    {t.text}
                    <span className={`text-[10px] ${empty ? "text-amber-300" : tab === t.key ? "text-white/80" : "text-zinc-500"}`}>{empty ? "sem fotos" : t.count}</span>
                  </button>
                );
              })}
            </div>
          )}
          {tabValue && <p className="text-[11px] text-zinc-400">Novas fotos entram em <strong className="text-white">{tabValue}</strong>; a primeira delas é a capa dessa {photoAxis.name.toLowerCase()}.</p>}
        </div>
      )}
      <ul ref={galleryRef} className="pf-gallery">
        {media.map((m, i) => !showsPhoto(m) ? null : <li key={`${m.url}-${i}`} {...imgDragProps(i)} className={`pf-photo ${i === 0 ? "is-cover" : "cursor-grab select-none active:cursor-grabbing"} ${imgDrag === i ? "is-dragging" : ""}`}>
          <div className="pf-photo-frame">
            {/* eslint-disable-next-line @next/next/no-img-element -- pré-visualização no admin */}
            <img src={m.url} alt={m.alt} draggable={false} />
            {i === 0 && <span className="pf-photo-badge">Capa</span>}
            {i > 0 && (
              <button type="button" data-mgrip className="pf-photo-grip" aria-label={`Arrastar imagem ${i + 1} para mudar a ordem`} title="Arraste para mudar a ordem">
                <GripVertical aria-hidden="true" />
              </button>
            )}
            <div className="pf-photo-actions">
              <button type="button" disabled={i <= 1} onClick={() => move(i, i - 1)} aria-label="Mover para antes" title="Mover para antes"><ChevronLeft aria-hidden="true" /></button>
              <button type="button" disabled={i === 0} onClick={() => move(i, 0)} aria-label="Usar como capa" title="Usar como capa"><Star aria-hidden="true" /></button>
              <button type="button" disabled={i === 0 || i === media.length - 1} onClick={() => move(i, i + 1)} aria-label="Mover para depois" title="Mover para depois"><ChevronRight aria-hidden="true" /></button>
              <button type="button" className="is-danger" onClick={() => setMedia((c) => c.filter((_, j) => j !== i))} aria-label="Remover imagem" title="Remover imagem"><Trash2 aria-hidden="true" /></button>
            </div>
          </div>
          {photoAxis.id && (
            <select aria-label={`${photoAxis.name} da imagem ${i + 1}`} className="pf-soft" value={ownsPhoto(m) ? m.optionValue : ""}
              onChange={(e) => setMedia((c) => c.map((x, j) => (j === i ? { ...x, optionValue: e.target.value || undefined } : x)))}>
              <option value="">Todas (compartilhada)</option>
              {photoValues.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          )}
          <input aria-label={`Texto alternativo da imagem ${i + 1}`} className="pf-soft" value={m.alt} placeholder="Texto alternativo" onChange={(e) => setMedia((c) => c.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))} />
        </li>)}
        <li className="pf-photo">
          <div
            role="button" tabIndex={0} aria-label="Enviar imagens"
            onClick={() => !uploading && fileRef.current?.click()}
            onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !uploading) { e.preventDefault(); fileRef.current?.click(); } }}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files); }}
            className={`pf-drop ${dragging ? "is-over" : ""}`}
          >
            <ImagePlus aria-hidden="true" />
            <strong>{uploading ? "Enviando..." : "Enviar imagens"}</strong>
            <span>Clique ou arraste · JPG, PNG, WebP até 4 MB{tabValue ? ` · em ${tabValue}` : ""}</span>
          </div>
        </li>
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
        <div className="pf-inline-field min-w-[260px] flex-1">
          <Link2 aria-hidden="true" />
          <input aria-label="Link de uma imagem" value={urlDraft} placeholder="Ou cole o link de uma imagem (https://...)" onChange={(e) => setUrlDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addUrl(); } }} />
          <button type="button" onClick={addUrl} disabled={!urlDraft.trim()}>Adicionar</button>
        </div>
        <button type="button" className="gd-secondary" onClick={() => setPicking(true)}><Images aria-hidden="true" />Escolher da galeria</button>
      </div>
      <MediaPicker
        multiple
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(items) => setMedia((current) => [...current, ...tagNew(items.filter((it) => !current.some((m) => m.url === it.url)).map((it) => ({ url: it.url, alt: it.alt || form.name || "", width: it.width, height: it.height })))])}
      />
      </Section>
    </TabPanel>

    <TabPanel id="variacoes" current={panel}>
      <Section title="Variações" help="Opções que o cliente escolhe (cor, armazenamento, edição...). Cada combinação vira uma linha em Preço e estoque."
        aside={hasOptions ? <button type="button" className={ghost} onClick={addOption}>+ Outra opção</button> : undefined}>
        {hasOptions ? null : (
          <div className="grid justify-items-center gap-3 rounded-xl border border-dashed border-zinc-700 px-4 py-10 text-center">
            <Layers aria-hidden="true" className="h-7 w-7 text-zinc-500" />
            <p className="text-sm text-zinc-400">Este produto tem um preço e um estoque só.</p>
            <button type="button" className="gd-secondary" onClick={addOption}>+ Este produto tem variações</button>
          </div>
        )}
      <TemplatePicker templates={templates} usedIds={new Set(options.map((o) => o.templateId).filter(Boolean) as string[])} onAdd={addTemplate} />
      {options.length > 0 && <div ref={optionListRef} className="grid gap-3">{options.map((option, index) => (
        <div key={option.uid ?? index} data-oidx={index} className={`rounded-xl transition ${optionDrag === index ? "opacity-80 ring-2 ring-dino-red" : ""}`}>
        {option.templateId ? (
          <TemplateOptionCard
            option={option}
            template={templates.find((t) => t.id === option.templateId)}
            customCount={options.findIndex((o) => o.templateId === option.templateId) === index ? variants.filter((v) => v.priceCustom && templateFor({ ...v, priceCustom: false }, options, templates)?.template.id === option.templateId).length : 0}
            onValues={(labels) => {
              const source = templates.find((t) => t.id === option.templateId)?.options.find((o) => o.code === option.code);
              const pool = [...(source?.values ?? []), ...option.values];
              patchOption(index, { values: labels.map((l) => { const v = pool.find((x) => x.label === l)!; return { label: v.label, swatch: v.swatch ?? null, price: Number(v.price ?? 0) }; }) });
            }}
            onDetach={() => setOptions(options.map((o, i) => (i === index ? { ...o, templateId: undefined } : o)))}
            onRemove={() => updateOptions(options.filter((_, i) => i !== index))}
            onRestore={() => restoreTemplatePrices(option.templateId!)}
          />
        ) : <VariantOptionEditor
          option={option}
          order={index + 1}
          dragHandle={options.length > 1 ? <DragGrip index={index} count={options.length} name={option.name || `variação ${index + 1}`} attr="data-oidx" scope={optionListRef} onMove={moveOption} onDragging={setOptionDrag} /> : undefined}
          typed={typed}
          presets={presets}
          takenCodes={new Set(options.filter((_, i) => i !== index).map((o) => o.code || optionCode(o.name)))}
          onChange={(patch) => patchOption(index, patch)}
          onRenameValue={(from, to) => renameOptionValue(index, from, to)}
          onRemove={() => updateOptions(options.filter((_, i) => i !== index))}
        />}
        </div>
      ))}</div>}
      </Section>
    </TabPanel>

    <TabPanel id="preco" current={panel}>
      <Section title="Preço e estoque" help="Preço cobrado no checkout; o preço original aparece riscado quando é maior. Estoque é a quantidade exata disponível."
        aside={<div className="w-full max-w-[240px]"><AdminSelect value={form.locationId ?? ""} onValueChange={(value) => set("locationId", value)} options={[{ value: "", label: "Estoque: padrão da loja" }, ...meta.locations.map((l) => ({ value: l.id, label: `Estoque: ${l.name}` }))]} aria-label="Local do estoque" /></div>}>
      <VariantMatrix
        variants={variants}
        options={options}
        media={media}
        extras={extras}
        hasOptions={hasCombos}
        onPatch={patchVariant}
        onBulk={bulkVariants}
        onMoveRow={rowOption ? moveRow : undefined}
        onAddMedia={(item) => setMedia((current) => (current.some((m) => m.url === item.url) ? current : [...current, { url: item.url, alt: item.alt || form.name || "", width: item.width, height: item.height }]))}
      />
      <InterestFreeField value={form.interestFreeInstallments ?? "0"} max={Math.max(0, ...variants.map((v) => Number(String(v.maxInstallments ?? "").trim() === "" ? 10 : v.maxInstallments) || 0))} onChange={(v) => set("interestFreeInstallments", v)} />
      {extras
        ? <p className="text-xs text-zinc-500">Preço no Pix: valor cobrado quando o cliente escolhe Pix no checkout (cartão e débito pagam o preço normal). Vazio = sem preço especial. A foto da variação vem da Galeria e aparece como imagem principal quando o cliente escolhe essa variação.</p>
        : <p className="text-xs text-zinc-500">Preço no Pix e foto por variação ficam disponíveis assim que a atualização 20261125000018 do banco for aplicada.</p>}
      </Section>
    </TabPanel>

    <TabPanel id="entrega" current={panel}>
      <Section title="Dimensões para entrega" help="Embalagem pronta para envio, usada na cotação de frete. Sem medidas, vale o pacote padrão de 800 g e 30 × 12 × 40 cm.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {field("weightGrams", "Peso (g)", { type: "number", placeholder: "Ex.: 4500" })}{field("heightMm", "Altura (mm)", { type: "number", placeholder: "Ex.: 150" })}{field("widthMm", "Largura (mm)", { type: "number", placeholder: "Ex.: 400" })}{field("lengthMm", "Comprimento (mm)", { type: "number", placeholder: "Ex.: 300" })}
      {hasCombos && variants.length > 1 && <VariantDimensions variants={variants} defaults={form} onPatch={patchVariant} />}
        </div>
      </Section>
    </TabPanel>

    <TabPanel id="descricao" current={panel}>
      <div className="grid gap-4">
        <Section title="Apresentação" help="Resumo exibido perto do preço e vídeo da página.">
          <div className="grid gap-4 md:grid-cols-2">
      {field("tagline", "Resumo curto")}
      <label className="block"><span className={label}>Vídeo (YouTube ou Vimeo)</span><input className={input} value={form.videoUrl ?? ""} placeholder="https://www.youtube.com/watch?v=..." onChange={(e) => set("videoUrl", e.target.value)} />
        {form.videoUrl && <span className={`mt-1 block text-xs ${video ? "text-emerald-400" : "text-amber-400"}`}>{video ? `Vídeo reconhecido (${video.provider === "youtube" ? "YouTube" : "Vimeo"}). A loja abre numa janela de reprodução.` : "Link não reconhecido."}</span>}</label>
          </div>
        </Section>
        <Section title="Descrição">
      <RichTextEditor value={form.description ?? ""} onChange={(value) => set("description", value)} />
        </Section>
        <Section title="Ficha técnica" help="Caixa e especificações; sem conteúdo, a seção não aparece na loja.">
          <div className="grid gap-4 md:grid-cols-2">
      <label className="block"><span className={label}>O que vem na caixa</span><textarea className={`${input} h-36 py-3`} value={inBoxText} placeholder={"Um item por linha\nConsole PlayStation 5\nControle DualSense\nCabo HDMI"} onChange={(e) => setInBoxText(e.target.value)} /><span className="mt-1 block text-xs text-zinc-500">Sem itens, a seção não aparece na loja.</span></label>
      <label className="block"><span className={label}>Especificações</span><textarea className={`${input} h-36 py-3 font-mono text-xs`} value={specsText} placeholder={"# Geral\nProcessador: AMD Zen 2\nArmazenamento: 825 GB SSD\n\n# Vídeo\nResolução: até 8K"} onChange={(e) => setSpecsText(e.target.value)} /><span className="mt-1 block text-xs text-zinc-500">&quot;Rótulo: valor&quot; por linha; &quot;# Nome&quot; abre um novo grupo.</span></label>
          </div>
        </Section>
        <Section title="Perguntas e tags">
      <div className="md:col-span-2"><div className="flex items-center justify-between"><span className={label}>Perguntas frequentes</span><button type="button" className={ghost} onClick={() => setFaq((c) => [...c, { q: "", a: "" }])}>+ Pergunta</button></div>
        {faq.map((item, i) => <div key={i} className="mt-2 grid gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 md:grid-cols-[1fr_1.4fr_auto]">
          <input aria-label={`Pergunta ${i + 1}`} className={cell} value={item.q} placeholder="Pergunta" onChange={(e) => setFaq((c) => c.map((f, j) => (j === i ? { ...f, q: e.target.value } : f)))} />
          <input aria-label={`Resposta ${i + 1}`} className={cell} value={item.a} placeholder="Resposta" onChange={(e) => setFaq((c) => c.map((f, j) => (j === i ? { ...f, a: e.target.value } : f)))} />
          <button type="button" className={ghost} onClick={() => setFaq((c) => c.filter((_, j) => j !== i))} aria-label="Remover pergunta">✕</button>
        </div>)}
        <span className="mt-1 block text-xs text-zinc-500">Sem perguntas, a seção não aparece na loja.</span></div>
      <div className="md:col-span-2"><span className={label}>Tags</span>
        <div className="gd-chips mt-1">
          {tags.map((tag) => <span key={tag} className="gd-chip">{tag}<button type="button" aria-label={`Remover ${tag}`} onClick={() => setTags((c) => c.filter((t) => t !== tag))}>✕</button></span>)}
          <input list="tag-suggestions" className="gd-bare text-sm text-white" value={tagDraft} placeholder="Digite e pressione Enter (sem repetir plataforma ou tipo)" onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => { if ((e.key === "Enter" || e.key === ",") && tagDraft.trim()) { e.preventDefault(); addTags(tagDraft); } }} onBlur={() => tagDraft.trim() && addTags(tagDraft)} />
          <datalist id="tag-suggestions">{meta.tags.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <span className="mt-1 block text-xs text-zinc-500">As tags são limpas ao salvar: sem duplicadas, sem acento/caixa diferente e sem termos genéricos (jogo, usado, nome da plataforma).</span>
      </div>
        </Section>
      </div>
    </TabPanel>

    <TabPanel id="destaques" current={panel}>
      <ProductHighlightsSection value={highlights} onChange={setHighlights} usage={usage} published={form.status === "published"} />
    </TabPanel>

    {/* Salvar fica preso ao rodapé da tela enquanto o formulário rola. */}
    <div className="pf-savebar">
      <div className="pf-savebar-inner">
        {message && <p role="alert" className="pf-savebar-error">{message}</p>}
        <button type="submit" className="gd-primary" disabled={saving || uploading}><Save aria-hidden="true" />{saving ? "Salvando..." : productId ? "Salvar alterações" : "Criar produto"}</button>
      </div>
    </div>
  </form>;
}

type PanelKey = "geral" | "imagens" | "variacoes" | "preco" | "entrega" | "descricao" | "destaques";

/** Painel de uma aba: fica montado (o formulário guarda tudo) e só some da tela quando outra aba está aberta. */
function TabPanel({ id, current, children }: { id: PanelKey; current: PanelKey; children: React.ReactNode }) {
  return <div role="tabpanel" id={`pf-panel-${id}`} aria-labelledby={`pf-tab-${id}`} data-panel={id} hidden={id !== current}>{children}</div>;
}

/** Bloco do formulário: título e ajuda no cabeçalho, conteúdo abaixo (hierarquia fixa em todas as abas). */
function Section({ title, help, aside, children }: { title: string; help?: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="pf-section">
      <header className="pf-section-head">
        <div className="min-w-0"><h2>{title}</h2>{help && <p>{help}</p>}</div>
        {aside}
      </header>
      <div className="pf-section-body">{children}</div>
    </section>
  );
}

/** Parcelas sem juros: até N parcelas a loja assume os juros do cartão; acima, o cliente paga os juros do Mercado Pago. */
function InterestFreeField({ value, max, onChange }: { value: string; max: number; onChange: (value: string) => void }) {
  const n = Math.min(12, Math.max(0, Math.trunc(Number(value)) || 0));
  const effective = Math.min(n, max);
  return (
    <div className="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3 sm:grid-cols-[auto_1fr] sm:items-center">
      <label className="flex items-center gap-2">
        <span className="text-sm font-bold text-white">Parcelas sem juros</span>
        <input aria-label="Parcelas sem juros (a loja assume os juros)" type="number" min="0" max="12" value={value}
          onChange={(e) => onChange(String(Math.min(12, Math.max(0, Math.trunc(Number(e.target.value)) || 0))))}
          className="h-9 w-16 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-center text-sm text-white outline-none focus:border-dino-red" />
      </label>
      <p className="text-xs text-zinc-400">
        {max < 2
          ? "Este produto está sem parcelamento (Parcelas 0 ou 1 nas variações)."
          : effective < 2
            ? `A loja não assume juros: as parcelas seguem os juros do Mercado Pago (até ${max}x).`
            : <>Até <strong className="text-emerald-400">{effective}x sem juros</strong> (a loja assume os juros){effective < max ? <>; de {effective + 1}x a {max}x, o cliente paga os juros do Mercado Pago</> : "; todas as parcelas sem juros"}.</>}
        {n > max && max >= 2 ? ` O valor passa do máximo de parcelas das variações (${max}x) e fica limitado a ele.` : ""}
      </p>
    </div>
  );
}
