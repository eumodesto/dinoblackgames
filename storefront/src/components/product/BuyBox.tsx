"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useCart } from "@/components/cart-provider";
import { track } from "@/lib/analytics-client";
import { formatBRL, type ProductCard } from "@/lib/types";
import { WhatsAppIcon } from "@/components/icons/social-icons";
import type { ShippingOption } from "@/lib/shipping";
import { waLink } from "@/lib/whatsapp";
import { colorSwatch, isColorOption, isHex, type AddonLine, type AddonSelection, type OptionDisplay } from "@/lib/variant-options";
import { useVariantImage } from "./variant-image";

/** Cor clara (branco, amarelo...) pede o ✓ escuro; nomes de cor sem hex ficam com o ✓ branco e sombra. */
function lightSwatch(color: string): boolean {
  const hex = color.trim().replace("#", "");
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) return /^(white|branco|#fff)/i.test(color.trim());
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

const CONDITION_LABEL: Record<string, string> = {
  novo: "Novo",
  seminovo: "Seminovo · unidade única",
  raridade: "Raridade",
  pre_venda: "Pré-venda",
};

const MAX_INSTALLMENTS = 10;
function installmentValue(price: number) {
  return Math.ceil((price / MAX_INSTALLMENTS) * 100) / 100;
}

type OptionValue = { label: string; available: boolean; swatch?: string | null; price?: number };
type ProductOption = { id: string; name: string; display?: OptionDisplay; values: OptionValue[] };

export type BuyBoxProduct = {
  id: string;
  slug: string;
  name: string;
  sku: string;
  brand: string;
  condition: string;
  tagline: string;
  price: number;
  compareAt?: number | null;
  discount?: number | null;
  rating?: number | null;
  soldCount: number;
  available: number;
  inStock: boolean;
  image: string;
  warrantyMonths: number;
  warrantyText: string | null;
  maxInstallments: number;
  options: ProductOption[];
  /** Uma entrada por variação vendável (preço e estoque próprios). */
  variants?: { options: Record<string, string>; price: number; compareAt: number | null; available: number; cashPrice?: number | null; image?: string | null }[];
  /** Opção que comanda as fotos (ex.: "color") e a capa de cada valor dela, para a galeria e o carrinho. */
  imageOption?: string | null;
  coverByValue?: Record<string, string>;
};

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex text-amber-400" aria-hidden>
      {"★★★★★".split("").map((s, i) => (
        <span key={i} className={i < Math.round(value) ? "" : "opacity-25"}>
          {s}
        </span>
      ))}
    </span>
  );
}

function TrustItem({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <li className="flex items-start gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-dino-red/10 text-dino-red">{icon}</span>
      <span>
        <span className="block text-sm font-bold text-gray-900 dark:text-white">{title}</span>
        <span className="block text-xs text-gray-600 dark:text-zinc-400">{text}</span>
      </span>
    </li>
  );
}

const svgProps = {
  viewBox: "0 0 24 24",
  className: "h-5 w-5",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

/** `preview`: prévia do painel; o botão de compra só mostra o "adicionado", sem mexer no carrinho. */
export function BuyBox({ product, preview = false }: { product: BuyBoxProduct; preview?: boolean }) {
  const { addItem } = useCart();
  const isUnique = product.condition === "seminovo" || product.condition === "raridade";

  // Opções que escolhem a variação (botões, lista, radio) e adicionais (múltipla escolha, não mudam a variação).
  const choiceOptions = product.options.filter((o) => o.display !== "multiselect" && o.values.length);
  const addonOptions = product.options.filter((o) => o.display === "multiselect" && o.values.length);
  const [selected, setSelected] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      choiceOptions.map((o) => [o.id, (o.values.find((v) => v.available) ?? o.values[0]).label]),
    ),
  );
  const [addons, setAddons] = useState<AddonSelection>({});
  const toggleAddon = (code: string, label: string) => setAddons((cur) => {
    const list = cur[code] ?? [];
    const next = list.includes(label) ? list.filter((l) => l !== label) : [...list, label];
    return { ...cur, [code]: next };
  });
  const addonLines: AddonLine[] = addonOptions.flatMap((o) => o.values
    .filter((v) => addons[o.id]?.includes(v.label))
    .map((v) => ({ code: o.id, option: o.name, label: v.label, price: v.price ?? 0 })));
  const addonsTotal = addonLines.reduce((s, a) => s + a.price, 0);
  const variant = (product.variants ?? []).find((v) => Object.entries(selected).every(([key, value]) => v.options[key] === value));
  // Escolher um valor que não existe junto com as outras escolhas (ex.: 16 GB só em Novo) leva às demais opções da primeira variação que tem esse valor.
  function chooseOption(id: string, label: string) {
    if (selected[id] !== label) showPhotosOnMobile(id);
    setSelected((s) => {
      const next = { ...s, [id]: label };
      const all = product.variants ?? [];
      if (all.some((v) => Object.entries(next).every(([k, val]) => v.options[k] === val))) return next;
      const alt = all.find((v) => v.options[id] === label && v.available > 0) ?? all.find((v) => v.options[id] === label);
      return alt ? { ...next, ...Object.fromEntries(Object.entries(alt.options).filter(([k]) => k in next)) } : next;
    });
  }
  /** No celular a galeria fica acima do quadro de compra: ao trocar a cor (ou a opção das fotos), sobe até ela para mostrar as fotos novas. */
  function showPhotosOnMobile(id: string) {
    const option = product.options.find((o) => o.id === id);
    if (!option || (id !== product.imageOption && !isColorOption(option.id, option.name))) return;
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    const gallery = document.querySelector<HTMLElement>("[data-product-gallery]");
    if (!gallery || gallery.getBoundingClientRect().bottom > window.innerHeight * 0.45) return; // já está bem à vista
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    gallery.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }
  // Os adicionais somam no preço (cartão, Pix e original), como o checkout cobra.
  const basePrice = variant?.price ?? product.price;
  const price = basePrice + addonsTotal;
  const baseCompare = variant ? variant.compareAt : product.compareAt;
  const compareAt = baseCompare ? baseCompare + addonsTotal : baseCompare;
  const discount = compareAt && compareAt > price ? Math.round((1 - price / compareAt) * 100) : null;
  const cashPrice = variant?.cashPrice && variant.cashPrice < basePrice ? variant.cashPrice + addonsTotal : null;
  const cashOff = cashPrice ? Math.round((1 - cashPrice / price) * 100) : 0;
  const available = variant ? variant.available : product.available;
  // A variação escolhida define a foto principal da galeria.
  const { setImage, setPhotoValue } = useVariantImage();
  // Galeria por cor: avisa a galeria qual valor da opção de fotos está escolhido.
  const photoValue = product.imageOption ? selected[product.imageOption] ?? null : null;
  useEffect(() => { setPhotoValue(photoValue); }, [photoValue, setPhotoValue]);
  const photoCover = photoValue ? product.coverByValue?.[photoValue] ?? null : null;
  const variantImage = variant?.image ?? null;
  useEffect(() => { setImage(variantImage); }, [variantImage, setImage]);
  const soldOut = available === 0;
  const lowStock = available > 0 && available <= 5;
  const [qty, setQty] = useState(1);
  // produto esgotado visto: separa "perdeu por estoque" de "perdeu por falta de interesse"
  const soldOutSent = useRef(false);
  useEffect(() => {
    if (product.available === 0 && !soldOutSent.current) { soldOutSent.current = true; track("stock_out_view", { slug: product.slug }); }
  }, [product.available, product.slug]);
  const [added, setAdded] = useState(false);
  // "Avise-me quando chegar": só quando o produto inteiro está esgotado (o aviso é por produto, não por opção).
  const productSoldOut = product.available === 0;
  const [alertEmail, setAlertEmail] = useState("");
  const [alertState, setAlertState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [alertMessage, setAlertMessage] = useState("");
  async function requestAlert(e: FormEvent) {
    e.preventDefault();
    setAlertState("sending");
    try {
      const response = await fetch("/api/stock-alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: product.id, email: alertEmail }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Não foi possível registrar o aviso.");
      setAlertMessage(data.message ?? "Pronto! Avisamos por e-mail quando voltar ao estoque.");
      setAlertState("done");
    } catch (err) {
      setAlertMessage(err instanceof Error ? err.message : "Não foi possível registrar o aviso.");
      setAlertState("error");
    }
  }
  const [cep, setCep] = useState("");
  const [cepError, setCepError] = useState("");
  const [shipping, setShipping] = useState<ShippingOption[] | null>(null);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [showBar, setShowBar] = useState(false);
  const ctaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ctaRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => {
      setShowBar(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!added) return;
    const t = window.setTimeout(() => setAdded(false), 2200);
    return () => window.clearTimeout(t);
  }, [added]);

  function handleAdd() {
    if (soldOut) return;
    if (preview) { setAdded(true); return; }
    const cartProduct: ProductCard = {
      id: product.id,
      slug: product.slug,
      name: product.name,
      price: price,
      compareAt: compareAt,
      image: variantImage ?? photoCover ?? product.image,
    };
    // Cor, armazenamento e condição seguem nos campos de sempre; as demais opções (RAM, edição, voltagem…) vão em `options`.
    const extra = Object.fromEntries(Object.entries(selected).filter(([k]) => k !== "color" && k !== "storage" && k !== "condition"));
    const chosen = Object.fromEntries(Object.entries(addons).filter(([, list]) => list.length));
    addItem(cartProduct, {
      color: selected.color, storage: selected.storage, condition: selected.condition,
      options: Object.keys(extra).length ? extra : undefined,
      addons: Object.keys(chosen).length ? chosen : undefined,
      addonLines: addonLines.length ? addonLines : undefined,
      qty: isUnique ? 1 : qty,
    });
    setAdded(true);
  }

  async function handleCep(e: FormEvent) {
    e.preventDefault();
    const digits = cep.replace(/\D/g, "");
    if (digits.length !== 8) {
      setShipping(null);
      setCepError("Digite um CEP com 8 números.");
      return;
    }
    setCepError("");
    setShippingLoading(true);
    setShipping(null);
    try {
      const res = await fetch("/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cep: digits,
          items: [{ qty: isUnique ? 1 : qty, unitPrice: price }],
        }),
      });
      const data = (await res.json()) as { shipping?: ShippingOption[]; error?: string };
      if (!res.ok) {
        setCepError(data.error ?? "Não foi possível calcular o frete.");
        return;
      }
      setShipping(data.shipping ?? []);
    } catch {
      setCepError("Não foi possível calcular o frete. Tente novamente.");
    } finally {
      setShippingLoading(false);
    }
  }

  const hasDiscount = Boolean(compareAt && discount);
  const whatsapp = waLink(`Olá! Tenho uma dúvida sobre: ${product.name} (${product.sku})`);
  const warrantyLabel = product.warrantyMonths >= 12
    ? `${product.warrantyMonths} meses`
    : `${product.warrantyMonths * 30} dias`;
  const warrantyText = product.warrantyText ?? `Garantia de ${warrantyLabel} DinoBlack.`;

  return (
    <div className="flex flex-col gap-5 rounded-[28px] border border-gray-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-black uppercase tracking-wide ${
            isUnique
              ? "border-amber-400/50 bg-amber-400/10 text-amber-600 dark:text-amber-300"
              : "border-dino-red/40 bg-dino-red/10 text-dino-red"
          }`}
        >
          <span aria-hidden>{isUnique ? "◆" : "●"}</span>
          {CONDITION_LABEL[product.condition] ?? product.condition}
        </span>
        <span className="font-mono text-[11px] text-gray-500 dark:text-zinc-500">SKU {product.sku}</span>
      </div>

      <div>
        <h1 className="font-display text-2xl font-black leading-tight text-gray-900 dark:text-white sm:text-3xl">
          {product.name}
        </h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-zinc-400">{product.tagline}</p>
        {product.rating != null && (
          <div className="mt-3 flex items-center gap-2 text-sm">
            <Stars value={product.rating} />
            <span className="font-bold text-gray-900 dark:text-white">{product.rating}</span>
            {product.soldCount > 0 && (
              <span className="text-gray-500 dark:text-zinc-400">· {product.soldCount}+ vendidos</span>
            )}
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-gray-50 p-4 dark:bg-zinc-900">
        {hasDiscount && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm text-gray-400 line-through">{formatBRL(compareAt!)}</span>
            <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-black text-white">
              −{discount}%
            </span>
          </div>
        )}
        <div className="font-mono text-3xl font-black tracking-tight text-gray-900 dark:text-white">
          {formatBRL(price)}
        </div>
        {cashPrice && (
          <div className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-400">
            {formatBRL(cashPrice)} no Pix{cashOff > 0 ? <span className="ml-1.5 rounded-full bg-emerald-600/10 px-2 py-0.5 text-[11px] font-black">{cashOff}% off</span> : null}
          </div>
        )}
        {addonsTotal > 0 && (
          <div className="mt-1 text-xs font-semibold text-gray-600 dark:text-zinc-400">Inclui {formatBRL(addonsTotal)} em adicionais</div>
        )}
        <div className="mt-1 text-sm text-gray-600 dark:text-zinc-400">
          ou {product.maxInstallments}x de{" "}
          <strong className="text-gray-900 dark:text-white">{formatBRL(installmentValue(price))}</strong> sem juros
        </div>
      </div>

      {choiceOptions.map((option) => {
        const isColor = isColorOption(option.id, option.name);
        const display = option.display ?? "buttons";
        const swatchOf = (v: OptionValue) => (isColor ? (isHex(v.swatch) ? v.swatch : colorSwatch(v.label)) : null);
        const current = option.values.find((v) => v.label === selected[option.id]);
        const currentSwatch = current ? swatchOf(current) : null;
        return (
        <div key={option.id}>
          <div className="mb-2 flex items-baseline justify-between">
            <span id={`opt-${option.id}`} className="text-sm font-bold text-gray-900 dark:text-white">
              {option.name}
            </span>
            <span className="text-xs text-gray-500 dark:text-zinc-400">{selected[option.id]}</span>
          </div>
          {display === "select" ? (
            <div className="relative">
              {currentSwatch && <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border border-black/15 dark:border-white/20" style={{ background: currentSwatch }} />}
              <select
                aria-labelledby={`opt-${option.id}`}
                value={selected[option.id] ?? ""}
                onChange={(e) => chooseOption(option.id, e.target.value)}
                className={`h-12 w-full appearance-none rounded-xl border-2 border-gray-200 bg-white pr-10 text-sm font-bold text-gray-900 outline-none transition focus:border-dino-red dark:border-zinc-700 dark:bg-zinc-900 dark:text-white ${currentSwatch ? "pl-12" : "pl-4"}`}
              >
                {option.values.map((value) => (
                  <option key={value.label} value={value.label} disabled={!value.available}>
                    {value.label}{value.available ? "" : " (esgotado)"}
                  </option>
                ))}
              </select>
              <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" fill="none" stroke="currentColor" strokeWidth={2}><path d="m6 9 6 6 6-6" /></svg>
            </div>
          ) : display === "radio" ? (
            <div role="radiogroup" aria-labelledby={`opt-${option.id}`} className="grid gap-2">
              {option.values.map((value) => {
                const checked = selected[option.id] === value.label;
                const swatch = swatchOf(value);
                return (
                  <label
                    key={value.label}
                    className={`flex min-h-12 items-center gap-3 rounded-xl border-2 px-4 py-2 transition focus-within:ring-2 focus-within:ring-dino-red/40 ${
                      checked ? "border-dino-red bg-dino-red/5" : "border-gray-200 hover:border-gray-400 dark:border-zinc-700 dark:hover:border-zinc-500"
                    } ${value.available ? "cursor-pointer" : "cursor-not-allowed opacity-50"}`}
                  >
                    <input type="radio" name={`opt-${option.id}`} className="sr-only" checked={checked} disabled={!value.available} onChange={() => chooseOption(option.id, value.label)} />
                    <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${checked ? "border-dino-red" : "border-gray-300 dark:border-zinc-600"}`}>
                      {checked && <span className="h-2.5 w-2.5 rounded-full bg-dino-red" />}
                    </span>
                    {swatch && <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border border-black/15 dark:border-white/20" style={{ background: swatch }} />}
                    <span className={`flex-1 text-sm font-bold text-gray-900 dark:text-white ${value.available ? "" : "line-through"}`}>{value.label}</span>
                    {!value.available && <span className="text-[10px] font-black uppercase text-gray-500">Esgotado</span>}
                  </label>
                );
              })}
            </div>
          ) : (
          <div role="radiogroup" aria-labelledby={`opt-${option.id}`} className={`flex ${isColor ? "" : "flex-wrap "}${isColor ? "-mx-5 snap-x scroll-px-5 gap-1 overflow-x-auto px-5 py-1.5 [--swatch-gap:#fff] [scrollbar-width:none] dark:[--swatch-gap:#09090b] sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden" : "gap-2"}`}>
            {option.values.map((value) => {
              const checked = selected[option.id] === value.label;
              const swatch = swatchOf(value);
              if (swatch) {
                // Cor: bolinha (cor exata do cadastro ou deduzida do nome); esgotada fica riscada e desabilitada.
                return (
                  <button
                    key={value.label}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    aria-label={`${value.label}${value.available ? "" : " (esgotado)"}`}
                    disabled={!value.available}
                    onClick={() => chooseOption(option.id, value.label)}
                    className="group flex w-14 shrink-0 snap-start flex-col items-center gap-1.5 rounded-xl py-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dino-red disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {/* Escolhida: sobe um pouco, ganha anel e brilho na própria cor e um ✓; as outras ficam discretas. */}
                    <span className={`relative grid h-[30px] w-[30px] place-items-center transition duration-200 ${checked ? "-translate-y-0.5 scale-110" : "group-enabled:group-hover:scale-105 group-enabled:group-active:scale-95"}`}>
                      <span
                        className={`h-full w-full rounded-full transition-shadow duration-200 ${checked ? "" : "ring-1 ring-black/15 dark:ring-white/25"}`}
                        style={{
                          background: swatch,
                          boxShadow: checked ? `0 0 0 2px var(--swatch-gap, #fff), 0 0 0 3.5px ${swatch}, 0 5px 14px -4px ${swatch}` : "inset 0 1px 2px rgba(0,0,0,.18)",
                        }}
                      />
                      {checked && (
                        <svg aria-hidden viewBox="0 0 24 24" className={`absolute h-3.5 w-3.5 ${lightSwatch(swatch) ? "text-gray-900" : "text-white"}`} style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.35))" }} fill="none" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      )}
                      {!value.available && <span aria-hidden className="absolute h-0.5 w-[26px] -rotate-45 rounded bg-gray-500" />}
                    </span>
                    <span aria-hidden className={`w-full truncate text-center text-[11px] leading-4 ${checked ? "font-bold text-gray-900 dark:text-white" : "text-gray-500 group-enabled:group-hover:text-gray-800 dark:text-zinc-400 dark:group-enabled:group-hover:text-zinc-200"}`} title={value.label}>{value.label}</span>
                  </button>
                );
              }
              return (
                <button
                  key={value.label}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={!value.available}
                  onClick={() => chooseOption(option.id, value.label)}
                  className={`min-h-11 rounded-xl border-2 px-4 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dino-red ${
                    checked
                      ? "border-dino-red bg-dino-red/10 text-gray-900 dark:text-white"
                      : "border-gray-200 text-gray-700 hover:border-gray-400 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-zinc-500"
                  } disabled:cursor-not-allowed disabled:border-dashed disabled:opacity-50`}
                >
                  <span className={value.available ? "" : "line-through"}>{value.label}</span>
                  {!value.available && <span className="ml-2 text-[10px] font-black uppercase">Esgotado</span>}
                </button>
              );
            })}
          </div>
          )}
        </div>
        );
      })}

      {addonOptions.map((option) => (
        <fieldset key={option.id}>
          <legend className="mb-2 flex w-full items-baseline justify-between gap-2">
            <span className="text-sm font-bold text-gray-900 dark:text-white">{option.name}</span>
            <span className="text-xs text-gray-500 dark:text-zinc-400">Opcional · escolha quantos quiser</span>
          </legend>
          <div className="grid gap-2">
            {option.values.map((value) => {
              const on = Boolean(addons[option.id]?.includes(value.label));
              return (
                <label
                  key={value.label}
                  className={`flex min-h-12 items-center gap-3 rounded-xl border-2 px-4 py-2 transition focus-within:ring-2 focus-within:ring-dino-red/40 ${
                    on ? "border-dino-red bg-dino-red/5" : "border-gray-200 hover:border-gray-400 dark:border-zinc-700 dark:hover:border-zinc-500"
                  } ${value.available ? "cursor-pointer" : "cursor-not-allowed opacity-50"}`}
                >
                  <input type="checkbox" className="sr-only" checked={on} disabled={!value.available} onChange={() => toggleAddon(option.id, value.label)} />
                  <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 ${on ? "border-dino-red bg-dino-red text-white" : "border-gray-300 dark:border-zinc-600"}`}>
                    {on && <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={3}><path d="m5 12 5 5 9-10" /></svg>}
                  </span>
                  <span className="flex-1 text-sm font-bold text-gray-900 dark:text-white">{value.label}</span>
                  <span className={`shrink-0 font-mono text-sm font-bold ${value.price ? "text-gray-900 dark:text-white" : "text-emerald-700 dark:text-emerald-400"}`}>
                    {value.price ? `+ ${formatBRL(value.price)}` : "Grátis"}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}

      {!isUnique && (
        lowStock && (
          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-bold text-dino-red">
                {soldOut ? "Sem estoque" : `Só ${available} no estoque`}
              </span>
              <span className="text-gray-500 dark:text-zinc-400">Quase esgotando</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-zinc-800">
              <div className="h-full w-[78%] rounded-full bg-dino-red" />
            </div>
          </div>
        )
      )}

      <div ref={ctaRef} className="flex flex-col gap-3">
        <div className="flex items-stretch gap-2.5 sm:gap-3">
          {!isUnique && !soldOut && (
            <div
              className="inline-flex h-14 shrink-0 items-center overflow-hidden rounded-2xl border border-gray-200 dark:border-zinc-700"
              role="group"
              aria-label="Quantidade"
            >
              <button
                type="button"
                aria-label="Diminuir quantidade"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="h-full w-11 text-lg font-bold text-gray-700 hover:bg-gray-100 dark:text-zinc-200 dark:hover:bg-zinc-900 max-sm:w-10"
              >
                −
              </button>
              <span className="min-w-7 text-center font-mono text-sm font-bold text-gray-900 dark:text-white sm:min-w-8" aria-live="polite">
                {qty}
              </span>
              <button
                type="button"
                aria-label="Aumentar quantidade"
                onClick={() => setQty((q) => Math.min(available || 10, q + 1))}
                className="h-full w-11 text-lg font-bold text-gray-700 hover:bg-gray-100 dark:text-zinc-200 dark:hover:bg-zinc-900 max-sm:w-10"
              >
                +
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={handleAdd}
            disabled={soldOut}
            className="h-14 min-w-0 flex-1 rounded-2xl bg-dino-red px-3 text-[15px] font-black leading-tight text-white sm:px-6 sm:text-sm sm:uppercase sm:tracking-wide shadow-lg shadow-dino-red/30 transition hover:bg-dino-red-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dino-red active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span aria-live="polite">{soldOut ? (productSoldOut ? "Esgotado" : "Esgotado nesta opção") : added ? "Adicionado ao carrinho ✓" : "Adicionar ao carrinho"}</span>
          </button>
        </div>
        {productSoldOut && (
          <form onSubmit={requestAlert} className="space-y-2 rounded-2xl border border-gray-200 p-3 dark:border-zinc-800">
            <label htmlFor="stock-alert-email" className="block text-sm font-bold text-gray-900 dark:text-white">Avise-me quando chegar</label>
            {alertState === "done" ? (
              <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{alertMessage}</p>
            ) : (
              <>
                <div className="flex gap-2">
                  <input id="stock-alert-email" type="email" required value={alertEmail} onChange={(e) => setAlertEmail(e.target.value)} placeholder="seu@email.com" autoComplete="email" className="h-11 min-w-0 flex-1 rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-dino-red dark:border-zinc-700 dark:bg-zinc-950 dark:text-white" />
                  <button type="submit" disabled={alertState === "sending"} className="h-11 rounded-xl bg-gray-900 px-4 text-sm font-bold text-white transition hover:bg-black disabled:opacity-50 dark:bg-white dark:text-zinc-950">{alertState === "sending" ? "Enviando…" : "Avisar"}</button>
                </div>
                {alertState === "error" ? <p role="alert" className="text-xs text-red-600 dark:text-red-400">{alertMessage}</p> : <p className="text-xs text-gray-500 dark:text-zinc-400">Mandamos um e-mail assim que voltar ao estoque.</p>}
              </>
            )}
          </form>
        )}
        <a
          href={whatsapp}
          target="_blank"
          rel="noreferrer"
          className="flex h-12 items-center justify-center gap-2.5 rounded-2xl bg-[#25D366] text-sm font-black text-[#052e16] shadow-md shadow-[#25D366]/25 transition hover:bg-[#1fbd5b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366] active:scale-[0.99]"
        >
          <WhatsAppIcon className="h-6 w-6" />
          Tirar uma dúvida no WhatsApp
        </a>
      </div>

      <form onSubmit={handleCep} className="rounded-2xl border border-gray-200 p-4 dark:border-zinc-800" noValidate>
        <label htmlFor="cep" className="text-sm font-bold text-gray-900 dark:text-white">
          Calcule prazo e frete
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="cep"
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="00000-000"
            maxLength={9}
            value={cep}
            onChange={(e) => {
              const d = e.target.value.replace(/\D/g, "").slice(0, 8);
              setCep(d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d);
            }}
            aria-invalid={Boolean(cepError)}
            aria-describedby={cepError ? "cep-error" : undefined}
            className="h-12 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 font-mono text-sm text-gray-900 outline-none focus:border-dino-red focus:ring-2 focus:ring-dino-red/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
          />
          <button
            type="submit"
            disabled={shippingLoading}
            className="h-12 rounded-xl bg-gray-900 px-5 text-sm font-black text-white transition hover:bg-dino-red disabled:opacity-60 dark:bg-white dark:text-zinc-950 dark:hover:bg-dino-red dark:hover:text-white"
          >
            {shippingLoading ? "Calculando…" : "Calcular"}
          </button>
        </div>
        {cepError && (
          <p id="cep-error" role="alert" className="mt-2 text-xs font-semibold text-dino-red">
            {cepError}
          </p>
        )}
        {shipping && (
          <ul className="mt-3 divide-y divide-gray-100 text-sm dark:divide-zinc-800" aria-live="polite">
            {shipping.map((opt) => (
              <li key={opt.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="block font-semibold text-gray-900 dark:text-white">{opt.name}</span>
                  <span className="block text-xs text-gray-500 dark:text-zinc-400">{opt.time}</span>
                </span>
                <span className="font-mono font-bold text-gray-900 dark:text-white">
                  {opt.price === 0 ? "Grátis" : formatBRL(opt.price)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </form>

      <ul className="grid gap-4 border-t border-gray-100 pt-5 dark:border-zinc-800">
        <TrustItem
          icon={
            <svg {...svgProps}>
              <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          }
          title={`Garantia de ${warrantyLabel}`}
          text={warrantyText}
        />
        <TrustItem
          icon={
            <svg {...svgProps}>
              <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
              <path d="M15 18H9" />
              <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
              <circle cx="17" cy="18" r="2" />
              <circle cx="7" cy="18" r="2" />
            </svg>
          }
          title="Envio para todo o Brasil"
          text="Prazo e valor antes de pagar. Retirada na loja em Santa Maria, Brasília."
        />
        <TrustItem
          icon={
            <svg {...svgProps}>
              <path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14" />
              <path d="m16 16 2 2 4-4" />
              <path d="M12 22V12" />
            </svg>
          }
          title="Troca e devolução"
          text="Política clara para produtos novos e seminovos."
        />
      </ul>

      <div
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-8px_24px_rgba(0,0,0,0.25)] backdrop-blur transition-transform duration-300 dark:border-zinc-800 dark:bg-zinc-950/95 lg:hidden ${
          showBar ? "translate-y-0" : "translate-y-full"
        }`}
        aria-hidden={!showBar}
      >
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs text-gray-500 dark:text-zinc-400">{product.name}</div>
            <div className="font-mono text-lg font-black text-gray-900 dark:text-white">{formatBRL(price)}</div>
          </div>
          <button
            type="button"
            tabIndex={showBar ? 0 : -1}
            onClick={handleAdd}
            disabled={soldOut}
            className="h-12 shrink-0 rounded-2xl bg-dino-red px-5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-dino-red/30 active:scale-95 disabled:opacity-50"
          >
            {added ? "Adicionado ✓" : "Adicionar"}
          </button>
        </div>
      </div>
    </div>
  );
}
