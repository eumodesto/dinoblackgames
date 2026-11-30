import "server-only";
import { env } from "./env";
import type { ShippingChoice } from "@/lib/checkout-types";
import { meRuntimeAfter401, type MeRuntime } from "./melhor-envio";
import type { SfRuntime } from "./superfrete";

export type ParcelProduct = {
  id?: string;
  quantity: number;
  /** kg */
  weight: number;
  /** cm */
  height: number;
  width: number;
  length: number;
  /** BRL — valor unitário assegurado */
  insuranceValue?: number;
};

export class ShippingProviderError extends Error {
  constructor(message: string, public provider: "superfrete" | "melhor_envio", public status = 502) {
    super(message);
    this.name = "ShippingProviderError";
  }
}

function etaLabel(days: number) {
  if (days <= 0) return "Hoje ou amanhã";
  if (days === 1) return "1 dia útil";
  return `${days} dias úteis`;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

type RawQuote = {
  provider: "superfrete" | "melhor_envio";
  serviceId: number;
  name: string;
  company?: string;
  price: number;
  etaDays: number;
};

function toChoice(raw: RawQuote): ShippingChoice {
  const prefix = raw.provider === "superfrete" ? "sf" : "me";
  const label = raw.company ? `${raw.company} · ${raw.name}` : raw.name;
  return {
    id: `${prefix}-${raw.serviceId}`,
    name: label,
    price: round2(raw.price),
    etaDays: raw.etaDays,
    time: etaLabel(raw.etaDays),
    provider: raw.provider,
    serviceId: raw.serviceId,
  };
}

async function postJson(url: string, token: string, body: unknown) {
  return postJsonUa(url, token, env.shippingUserAgent, body);
}

async function postJsonUa(url: string, token: string, userAgent: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": userAgent,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

/** Cotação SuperFrete — POST /api/v0/calculator */
export async function quoteSuperFrete(sf: SfRuntime, fromCep: string, toCep: string, products: ParcelProduct[], insuranceTotal: number): Promise<ShippingChoice[]> {
  const { ok, status, data } = await postJson(`${env.superfreteApiBase}/api/v0/calculator`, sf.token, {
    from: { postal_code: fromCep },
    to: { postal_code: toCep },
    services: sf.services,
    options: {
      own_hand: false,
      receipt: false,
      insurance_value: insuranceTotal > 0 ? insuranceTotal : 0,
      use_insurance_value: insuranceTotal > 0,
    },
    products: products.map((p) => ({
      quantity: p.quantity,
      weight: p.weight,
      height: p.height,
      width: p.width,
      length: p.length,
    })),
  });

  if (!ok) {
    const msg =
      data && typeof data === "object" && "message" in data && typeof (data as { message: unknown }).message === "string"
        ? (data as { message: string }).message
        : `SuperFrete respondeu ${status}`;
    throw new ShippingProviderError(msg, "superfrete", status >= 400 && status < 500 ? 400 : 502);
  }

  const list = Array.isArray(data) ? data : [];
  const out: RawQuote[] = [];
  for (const row of list) {
    const r = row as Record<string, unknown>;
    if (r.has_error) continue;
    const id = Number(r.id);
    const price = Number(r.price);
    const eta = Number(r.delivery_time ?? (r.delivery_range as { max?: number } | undefined)?.max ?? 0);
    if (!Number.isFinite(id) || !Number.isFinite(price) || price < 0) continue;
    const company = (r.company as { name?: string } | undefined)?.name;
    out.push({
      provider: "superfrete",
      serviceId: id,
      name: String(r.name ?? `Serviço ${id}`),
      company: company ? String(company) : undefined,
      price,
      etaDays: Number.isFinite(eta) ? Math.max(0, Math.round(eta)) : 0,
    });
  }
  return out.map(toChoice).sort((a, b) => a.price - b.price || a.etaDays - b.etaDays);
}

/** Cotação Melhor Envio — POST /api/v2/me/shipment/calculate (só cota: não compra nem gera etiqueta). */
export async function quoteMelhorEnvio(rt: MeRuntime, fromCep: string, toCep: string, products: ParcelProduct[]): Promise<ShippingChoice[]> {
  const body = {
    from: { postal_code: fromCep },
    to: { postal_code: toCep },
    products: products.map((p, i) => ({
      id: p.id ?? String(i + 1),
      width: Math.max(1, Math.round(p.width)),
      height: Math.max(1, Math.round(p.height)),
      length: Math.max(1, Math.round(p.length)),
      weight: Math.max(0.01, Math.round(p.weight * 1000) / 1000),
      insurance_value: round2(p.insuranceValue ?? 0),
      quantity: p.quantity,
    })),
    options: { receipt: rt.receipt, own_hand: rt.ownHand },
    ...(rt.services.trim() ? { services: rt.services.trim() } : {}),
  };

  let current = rt;
  let res = await postJsonUa(`${current.base}/api/v2/me/shipment/calculate`, current.token, current.userAgent, body);
  if (res.status === 401) {
    const renewed = await meRuntimeAfter401(current);
    if (renewed) {
      current = renewed;
      res = await postJsonUa(`${current.base}/api/v2/me/shipment/calculate`, current.token, current.userAgent, body);
    }
  }
  const { ok, status, data } = res;

  if (!ok) {
    const msg = status === 401
      ? "Melhor Envio recusou o token (expirado ou revogado). Reconecte em Configurações → Integrações → Frete."
      : meErrorMessage(data) ?? `Melhor Envio respondeu ${status}`;
    throw new ShippingProviderError(msg, "melhor_envio", status >= 400 && status < 500 ? 400 : 502);
  }

  const list = Array.isArray(data) ? data : [];
  const out: RawQuote[] = [];
  for (const row of list) {
    const r = row as Record<string, unknown>;
    if (r.error) continue;
    const id = Number(r.id);
    const price = Number(r.custom_price ?? r.price);
    const eta = Number(r.custom_delivery_time ?? r.delivery_time ?? 0);
    if (!Number.isFinite(id) || !Number.isFinite(price) || price <= 0) continue;
    const company = (r.company as { name?: string } | undefined)?.name;
    out.push({
      provider: "melhor_envio",
      serviceId: id,
      name: String(r.name ?? `Serviço ${id}`),
      company: company ? String(company) : undefined,
      price,
      etaDays: (Number.isFinite(eta) ? Math.max(0, Math.round(eta)) : 0) + current.extraDays,
    });
  }
  return out.map(toChoice).sort((a, b) => a.price - b.price || a.etaDays - b.etaDays);
}

/** Mensagem legível de um erro do Melhor Envio (422 traz `errors` por campo). */
function meErrorMessage(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const d = data as { message?: unknown; errors?: Record<string, unknown> };
  const first = d.errors && Object.values(d.errors).flat().find((x) => typeof x === "string");
  if (typeof first === "string") return first;
  return typeof d.message === "string" ? d.message : null;
}

/** Serviço de uma transportadora, para a lista de escolha do painel. */
export type CarrierService = { id: number; name: string; company: string };

/** Serviços que a conta do Melhor Envio oferece (GET /api/v2/me/shipment/services). */
export async function listMelhorEnvioServices(rt: MeRuntime): Promise<CarrierService[]> {
  const res = await fetch(`${rt.base}/api/v2/me/shipment/services`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${rt.token}`, "User-Agent": rt.userAgent },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new ShippingProviderError(`Melhor Envio respondeu ${res.status} ao listar os serviços.`, "melhor_envio", 502);
  const data = (await res.json().catch(() => [])) as { id?: number; name?: string; company?: { name?: string } }[];
  return (Array.isArray(data) ? data : [])
    .filter((r) => Number.isFinite(Number(r.id)))
    .map((r) => ({ id: Number(r.id), name: String(r.name ?? `Serviço ${r.id}`), company: String(r.company?.name ?? "") }))
    .sort((a, b) => a.company.localeCompare(b.company) || a.id - b.id);
}

/**
 * Serviços do SuperFrete: a API não tem lista própria, então cota um pacote de exemplo com todos os IDs conhecidos
 * e usa o nome e a transportadora que voltam (inclusive dos que vierem com erro para esse trecho).
 */
export async function listSuperFreteServices(sf: SfRuntime, fromCep: string, catalog: string): Promise<CarrierService[]> {
  const { ok, status, data } = await postJson(`${env.superfreteApiBase}/api/v0/calculator`, sf.token, {
    from: { postal_code: fromCep },
    to: { postal_code: "01310100" },
    services: catalog,
    options: { own_hand: false, receipt: false, insurance_value: 0, use_insurance_value: false },
    products: [{ quantity: 1, weight: 1, height: 10, width: 15, length: 20 }],
  });
  if (!ok) throw new ShippingProviderError(`SuperFrete respondeu ${status} ao listar os serviços.`, "superfrete", 502);
  const list = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return list
    .filter((r) => Number.isFinite(Number(r.id)))
    .map((r) => ({ id: Number(r.id), name: String(r.name ?? `Serviço ${r.id}`), company: String((r.company as { name?: string } | undefined)?.name ?? "") }))
    .sort((a, b) => a.company.localeCompare(b.company) || a.id - b.id);
}
