import "server-only";
import type { ShippingChoice } from "@/lib/checkout-types";
import { isValidCep, onlyDigits, pickupOption } from "@/lib/shipping";
import { env } from "./env";
import { getSql } from "./sql";
import { meRuntime } from "./melhor-envio";
import { sfRuntime } from "./superfrete";
import {
  quoteMelhorEnvio,
  quoteSuperFrete,
  type ParcelProduct,
  ShippingProviderError,
} from "./shipping-providers";

const DEFAULT_ORIGIN = "72501200";
const DEFAULT_MM = { weightGrams: 800, widthMm: 300, heightMm: 120, lengthMm: 400 };

export type QuotePackageInput = {
  variantId?: string | null;
  qty: number;
  unitPrice?: number;
  weightGrams?: number;
};

export async function originCep(panelCep?: string): Promise<string> {
  if (panelCep && panelCep.length === 8) return panelCep;
  if (env.shippingOriginCep.length === 8) return env.shippingOriginCep;
  try {
    const sql = await getSql();
    const [row] = await sql.query<{ value: { cep?: string } }>(
      "select value from store_settings where key = 'shipping_origin' limit 1",
    );
    const cep = onlyDigits(String(row?.value?.cep ?? ""));
    if (cep.length === 8) return cep;
  } catch {
    /* banco ainda não pronto — usa padrão */
  }
  return DEFAULT_ORIGIN;
}

function mmToProduct(p: {
  id?: string;
  qty: number;
  weightGrams: number;
  widthMm: number;
  heightMm: number;
  lengthMm: number;
  unitPrice: number;
}): ParcelProduct {
  return {
    id: p.id,
    quantity: Math.max(1, p.qty),
    weight: Math.max(0.01, p.weightGrams / 1000),
    height: Math.max(1, Math.round(p.heightMm / 10)),
    width: Math.max(1, Math.round(p.widthMm / 10)),
    length: Math.max(1, Math.round(p.lengthMm / 10)),
    insuranceValue: Math.max(0, round2(p.unitPrice)),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Monta pacotes a partir das linhas da cotação (com dimensões do banco quando houver variantId). */
export async function buildParcels(lines: QuotePackageInput[]): Promise<{ products: ParcelProduct[]; insuranceTotal: number; estimated: boolean }> {
  const ok = lines.filter((l) => l.qty > 0);
  if (!ok.length) {
    return {
      products: [mmToProduct({ qty: 1, unitPrice: 0, ...DEFAULT_MM })],
      insuranceTotal: 0,
      estimated: true,
    };
  }

  const ids = [...new Set(ok.map((l) => l.variantId).filter((id): id is string => Boolean(id)))];
  const dims = new Map<string, { weight_grams: number | null; width_mm: number | null; height_mm: number | null; length_mm: number | null }>();

  if (ids.length) {
    const sql = await getSql();
    const rows = await sql.query<{
      id: string;
      weight_grams: number | null;
      width_mm: number | null;
      height_mm: number | null;
      length_mm: number | null;
    }>(
      `select id, weight_grams, width_mm, height_mm, length_mm
       from product_variants where id = any($1::uuid[])`,
      [ids],
    );
    for (const r of rows) dims.set(r.id, r);
  }

  let estimated = false;
  const products = ok.map((l, i) => {
    const d = l.variantId ? dims.get(l.variantId) : undefined;
    if (!d?.weight_grams || !d.width_mm || !d.height_mm || !d.length_mm) estimated = true;
    return mmToProduct({
      id: l.variantId ?? String(i + 1),
      qty: l.qty,
      unitPrice: l.unitPrice ?? 0,
      weightGrams: d?.weight_grams ?? l.weightGrams ?? DEFAULT_MM.weightGrams,
      widthMm: d?.width_mm ?? DEFAULT_MM.widthMm,
      heightMm: d?.height_mm ?? DEFAULT_MM.heightMm,
      lengthMm: d?.length_mm ?? DEFAULT_MM.lengthMm,
    });
  });

  const insuranceTotal = round2(products.reduce((s, p) => s + (p.insuranceValue ?? 0) * p.quantity, 0));
  return { products, insuranceTotal, estimated };
}

type Attempt = { name: string; run: () => Promise<ShippingChoice[]> };

/** Ordem das transportadoras: painel (Melhor Envio principal ou reserva) ou, sem painel, SHIPPING_PROVIDER. */
async function attempts(toCep: string, products: ParcelProduct[], insuranceTotal: number): Promise<{ list: Attempt[]; key: string }> {
  const me = await meRuntime();
  const from = await originCep(me?.originCep);
  const sfrt = await sfRuntime();
  const sf: Attempt | null = sfrt ? { name: "SuperFrete", run: () => quoteSuperFrete(sfrt, from, toCep, products, insuranceTotal) } : null;
  const mel: Attempt | null = me ? { name: "Melhor Envio", run: () => quoteMelhorEnvio(me, from, toCep, products) } : null;

  let order: (Attempt | null)[];
  // Juntar: as duas cotam ao mesmo tempo e o cliente vê as opções de ambas (o mais barato de cada serviço).
  if (me?.source === "panel" && me.role === "combined" && mel && sf) return { list: [combined(mel, sf)], key: cacheKey(from, toCep, products, insuranceTotal, ["combined"], me, sfrt) };
  if (me?.source === "panel") order = me.role === "fallback" ? [sf, mel] : [mel, sf];
  else if (env.shippingProvider === "superfrete") order = [sf];
  else if (env.shippingProvider === "melhor_envio") order = [mel];
  else order = [sf, mel];

  const list = order.filter((a): a is Attempt => a !== null);
  return { list, key: cacheKey(from, toCep, products, insuranceTotal, list.map((a) => a.name), me, sfrt) };
}

function cacheKey(from: string, toCep: string, products: ParcelProduct[], insuranceTotal: number, names: string[], me: Awaited<ReturnType<typeof meRuntime>>, sf: Awaited<ReturnType<typeof sfRuntime>>) {
  return JSON.stringify([from, toCep, products, insuranceTotal, names, me?.environment, me?.services, me?.receipt, me?.ownHand, me?.extraDays, sf?.services, sf?.source]);
}

const norm = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Cota nas duas ao mesmo tempo e junta: o mesmo serviço (transportadora + nome) fica só com o mais barato. */
function combined(a: Attempt, b: Attempt): Attempt {
  return {
    name: `${a.name} + ${b.name}`,
    run: async () => {
      const results = await Promise.allSettled([a.run(), b.run()]);
      const ok = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      if (!ok.length) {
        const errors = results.map((r, i) => (r.status === "rejected" ? (r.reason instanceof Error ? r.reason.message : `${[a, b][i].name} falhou`) : `${[a, b][i].name} sem opções`));
        throw new ShippingProviderError(errors.join(" · "), "melhor_envio", 502);
      }
      const best = new Map<string, ShippingChoice>();
      for (const choice of ok) {
        const key = norm(choice.name);
        const current = best.get(key);
        if (!current || choice.price < current.price || (choice.price === current.price && choice.etaDays < current.etaDays)) best.set(key, choice);
      }
      return [...best.values()].sort((x, y) => x.price - y.price || x.etaDays - y.etaDays);
    },
  };
}

// Cache curto: o checkout cota várias vezes o mesmo carrinho (e recalcula ao criar o pedido).
const CACHE_MS = 10 * 60_000;
const cache = new Map<string, { at: number; value: ShippingChoice[] }>();

async function carrierQuotes(toCep: string, products: ParcelProduct[], insuranceTotal: number): Promise<ShippingChoice[]> {
  const { list, key } = await attempts(toCep, products, insuranceTotal);
  if (!list.length) throw new NoCarrierError();

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const errors: string[] = [];
  for (const a of list) {
    try {
      const value = await a.run();
      if (value.length) {
        if (cache.size > 300) cache.clear();
        cache.set(key, { at: Date.now(), value });
        return value;
      }
      errors.push(`${a.name} sem opções`);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : `${a.name} falhou`);
    }
  }
  throw new ShippingProviderError(errors.join(" · ") || "Cotação de frete indisponível", "melhor_envio", 502);
}

class NoCarrierError extends Error {
  constructor() {
    super("Nenhuma transportadora configurada");
    this.name = "NoCarrierError";
  }
}

export type ShippingQuoteResult = {
  options: ShippingChoice[];
  /** Aviso para o cliente quando a cotação automática não aconteceu ou usou embalagem padrão. */
  notice: string | null;
  /** Algum item sem medidas cadastradas: a cotação usou o pacote padrão. */
  estimated: boolean;
};

/**
 * Opções de entrega para o CEP: retirada (DF) + cotação real (Melhor Envio / SuperFrete), com aviso claro quando não der.
 */
export async function quoteShipping(toCepInput: string, lines: QuotePackageInput[]): Promise<ShippingQuoteResult> {
  const toCep = onlyDigits(toCepInput);
  if (!isValidCep(toCep)) return { options: [], notice: null, estimated: false };

  const options: ShippingChoice[] = [];
  const pickup = pickupOption(toCep);
  if (pickup) options.push(pickup);

  const { products, insuranceTotal, estimated } = await buildParcels(lines);
  let notice: string | null = estimated
    ? "Frete estimado com embalagem padrão: este produto ainda não tem peso e medidas cadastrados."
    : null;
  try {
    options.push(...(await carrierQuotes(toCep, products, insuranceTotal)));
  } catch (e) {
    if (e instanceof NoCarrierError) {
      notice = "O cálculo automático de frete ainda não está ativo. Fale com a gente no WhatsApp para combinar a entrega.";
    } else {
      console.error("[shipping] cotação falhou:", e instanceof Error ? e.message : e);
      notice = "Não conseguimos consultar as transportadoras agora. Tente de novo em instantes ou fale com a gente no WhatsApp.";
    }
  }
  return { options, notice, estimated };
}

/** Só as opções (checkout e quem não precisa do aviso). */
export async function quoteShippingOptions(toCepInput: string, lines: QuotePackageInput[]): Promise<ShippingChoice[]> {
  return (await quoteShipping(toCepInput, lines)).options;
}

export function findQuotedShipping(options: ShippingChoice[], id: string) {
  return options.find((o) => o.id === id) ?? null;
}
