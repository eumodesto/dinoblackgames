import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";
import { getMpRuntime, type MpRuntime } from "./mp-settings";

/** Campos do pagamento do Mercado Pago que o checkout usa. */
export type MpPayment = {
  id: number | string;
  status: string;
  status_detail?: string | null;
  payment_method_id?: string;
  payment_type_id?: string;
  transaction_amount?: number;
  installments?: number;
  date_of_expiration?: string | null;
  external_reference?: string | null;
  point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string } };
  transaction_details?: { external_resource_url?: string; total_paid_amount?: number };
  barcode?: { content?: string };
  /** Gravado pela loja na criação: valor do pedido e juros (%) que a loja assumiu (parcelas sem juros). */
  metadata?: { order_total?: number | string; store_interest?: number | string } | null;
};

export class MpError extends Error {
  constructor(message: string, public status: number, public detail?: unknown) {
    super(message);
    this.name = "MpError";
  }
}

/** Formato que a função SQL sync_mp_payment espera. */
export function toSyncPayload(p: MpPayment) {
  const tx = p.point_of_interaction?.transaction_data;
  return {
    ...storeInterestAdjusted(p),
    id: String(p.id),
    status: p.status,
    status_detail: p.status_detail ?? null,
    payment_method_id: p.payment_method_id ?? null,
    payment_type_id: p.payment_type_id ?? null,
    installments: p.installments ?? 1,
    date_of_expiration: p.date_of_expiration ?? null,
    qr_code: tx?.qr_code ?? null,
    qr_code_base64: tx?.qr_code_base64 ?? null,
    ticket_url: tx?.ticket_url ?? p.transaction_details?.external_resource_url ?? null,
    barcode: p.barcode?.content ?? null,
  };
}

/**
 * Parcelas sem juros assumidas pela loja: o pagamento sai com um valor-base menor (pedido ÷ (1 + juros)) para que o
 * cliente, com os juros do cartão, pague exatamente o valor do pedido. Para o banco, o valor pago é o do pedido
 * quando o total que o cliente pagou bate com ele (diferença de centavos do arredondamento das parcelas).
 */
function storeInterestAdjusted(p: MpPayment): { transaction_amount: number | null } {
  const base = p.transaction_amount ?? null;
  const orderTotal = Number(p.metadata?.order_total);
  const absorbed = Number(p.metadata?.store_interest);
  const paid = Number(p.transaction_details?.total_paid_amount);
  if (base == null || !(absorbed > 0) || !(orderTotal > 0)) return { transaction_amount: base };
  // Sem o total pago (ainda não informado), confere pela conta: base × (1 + juros) ≈ pedido.
  const charged = paid > 0 ? paid : base * (1 + absorbed / 100);
  return { transaction_amount: Math.abs(charged - orderTotal) <= 0.2 ? orderTotal : base };
}

/**
 * Juros (%) que o Mercado Pago cobra do cliente em N parcelas para este cartão e valor
 * (GET /v1/payment_methods/installments). 0 = sem juros; null = não deu para consultar.
 */
export async function mpInstallmentRate(input: { amount: number; paymentMethodId: string; issuerId?: number | null; installments: number }, rt?: MpRuntime): Promise<number | null> {
  const r = rt ?? (await getMpRuntime());
  if (r.mode === "simulated") return 0;
  const q = new URLSearchParams({ amount: input.amount.toFixed(2), payment_method_id: input.paymentMethodId, payment_type_id: "credit_card" });
  if (input.issuerId) q.set("issuer.id", String(input.issuerId));
  try {
    const data = await mpFetch<{ payer_costs?: { installments: number; installment_rate: number }[] }[]>(r, `/v1/payment_methods/installments?${q.toString()}`);
    const cost = data?.[0]?.payer_costs?.find((c) => c.installments === input.installments);
    return cost ? Number(cost.installment_rate) || 0 : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------- modo simulado
// Sem rede e sem cobrança. Cartão aprova; Pix e boleto ficam pendentes até "pagar" pela tela de teste.
const g = globalThis as unknown as { __dinoMpSim?: Map<string, MpPayment>; __dinoMpSeq?: number };
const simStore = () => (g.__dinoMpSim ??= new Map<string, MpPayment>());

function simCreate(body: Record<string, unknown>): MpPayment {
  g.__dinoMpSeq = (g.__dinoMpSeq ?? 0) + 1;
  const id = String(9_000_000_000 + g.__dinoMpSeq);
  const method = String(body.payment_method_id ?? "visa");
  const isPix = method === "pix";
  const isTicket = method === "bolbradesco" || method === "boleto";
  const payment: MpPayment = {
    id,
    status: isPix || isTicket ? "pending" : "approved",
    status_detail: isPix ? "pending_waiting_transfer" : isTicket ? "pending_waiting_payment" : "accredited",
    payment_method_id: method,
    payment_type_id: isPix ? "bank_transfer" : isTicket ? "ticket" : "credit_card",
    transaction_amount: Number(body.transaction_amount),
    installments: Number(body.installments ?? 1),
    external_reference: String(body.external_reference ?? ""),
    date_of_expiration: (body.date_of_expiration as string | undefined) ?? new Date(Date.now() + 30 * 60_000).toISOString(),
  };
  if (isPix) {
    payment.point_of_interaction = { transaction_data: { qr_code: `00020126SIMULADO${id}5204000053039865802BR5909DINOBLACK6008BRASILIA62070503***6304ABCD` } };
  }
  if (isTicket) {
    payment.point_of_interaction = { transaction_data: { ticket_url: `${env.siteUrl || "http://localhost:3110"}/checkout/simulado/boleto/${id}` } };
    payment.barcode = { content: "34191790010104351004791020150008291070026000" };
  }
  simStore().set(id, payment);
  return payment;
}

/** Só no modo simulado: aprova um pagamento pendente (botão "simular pagamento" da tela de teste). */
export function simApprove(id: string): MpPayment | null {
  const p = simStore().get(id);
  if (!p) return null;
  p.status = "approved";
  p.status_detail = "accredited";
  return p;
}

// ---------------------------------------------------------------------------- modo real
async function mpFetch<T>(rt: MpRuntime, path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
  if (!rt.accessToken) throw new MpError("Access Token do Mercado Pago não configurado", 500);
  const { idempotencyKey, ...rest } = init;
  const res = await fetch(`${rt.apiBase}${path}`, {
    ...rest,
    headers: {
      Authorization: `Bearer ${rt.accessToken}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}),
    },
    cache: "no-store",
    // O Mercado Pago costuma responder em menos de 2 s; sem limite, um travamento prenderia a função até o timeout da plataforma.
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new MpError(String(data.message ?? `Mercado Pago respondeu ${res.status}`), res.status, data);
  }
  return data as T;
}

/**
 * Chave de idempotência (X-Idempotency-Key, obrigatória no POST /v1/payments).
 * Inclui um resumo do corpo: dois cliques com o mesmo cartão viram uma cobrança só, mas uma nova tentativa com outro
 * token de cartão (o token é de uso único) ganha chave nova em vez de receber de volta o erro guardado da anterior.
 */
export function idempotencyKey(orderNumber: string, attempt: number, body: Record<string, unknown>) {
  const digest = createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 24);
  return `${orderNumber}-${attempt}-${digest}`;
}

export async function mpCreatePayment(body: Record<string, unknown>, key: string, rt?: MpRuntime): Promise<MpPayment> {
  const r = rt ?? (await getMpRuntime());
  if (r.mode === "simulated") return simCreate(body);
  return mpFetch<MpPayment>(r, "/v1/payments", { method: "POST", body: JSON.stringify(body), idempotencyKey: key });
}

export async function mpGetPayment(id: string, rt?: MpRuntime): Promise<MpPayment | null> {
  const r = rt ?? (await getMpRuntime());
  if (r.mode === "simulated") return simStore().get(id) ?? null;
  try {
    return await mpFetch<MpPayment>(r, `/v1/payments/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof MpError && e.status === 404) return null;
    throw e;
  }
}

/** Cancela um pagamento ainda não aprovado (Pix pendente, cartão em análise): PUT /v1/payments/{id} com status cancelled. */
export async function mpCancelPayment(id: string, rt?: MpRuntime): Promise<MpPayment> {
  const r = rt ?? (await getMpRuntime());
  if (r.mode === "simulated") {
    const p = simStore().get(id);
    if (!p) throw new MpError("pagamento simulado não encontrado", 404);
    p.status = "cancelled";
    p.status_detail = "by_collector";
    return p;
  }
  return mpFetch<MpPayment>(r, `/v1/payments/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
}

/** Monta o manifesto da assinatura como na documentação: só entram as partes presentes, nesta ordem. */
export function signatureManifest(dataId: string, requestId: string | null, ts: string) {
  // O id vem da query string (data.id); se for alfanumérico, o Mercado Pago assina em minúsculas.
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  return `${id ? `id:${id};` : ""}${requestId ? `request-id:${requestId};` : ""}ts:${ts};`;
}

/**
 * Valida a assinatura do webhook (cabeçalho x-signature: "ts=...,v1=..."), HMAC-SHA256 do manifesto com a chave secreta.
 *
 * O modo simulado (só pelas variáveis) não recebe eventos externos e continua livre para os testes locais.
 * Fora dele, sem segredo configurado o webhook é recusado: consultar a API depois não substitui autenticar a origem.
 * Aceita qualquer segredo conhecido (teste e produção do painel, e a variável), porque a notificação de teste e a
 * de produção podem chegar enquanto o painel está no outro ambiente.
 */
export function verifyWebhookSignature(opts: { signature: string | null; requestId: string | null; dataId: string }, rt: MpRuntime): boolean {
  if (rt.mode === "simulated") return true;
  if (rt.webhookSecrets.length === 0 || !opts.signature) return false;
  const parts = Object.fromEntries(
    opts.signature.split(",").map((p) => {
      const [k, ...v] = p.trim().split("=");
      return [k, v.join("=")] as [string, string];
    }),
  );
  if (!parts.ts || !parts.v1 || !/^[0-9a-f]{64}$/i.test(parts.v1)) return false;
  const manifest = signatureManifest(opts.dataId, opts.requestId, parts.ts);
  const received = Buffer.from(parts.v1.toLowerCase());
  return rt.webhookSecrets.some((secret) => {
    const expected = Buffer.from(createHmac("sha256", secret).update(manifest).digest("hex"));
    return expected.length === received.length && timingSafeEqual(expected, received);
  });
}
