import "server-only";
import { isValidCep, onlyDigits } from "@/lib/shipping";
import { documentType } from "@/lib/document";
import {
  ORDER_PAY_WINDOW_MINUTES,
  type AddressInput,
  type CartItemInput,
  type CustomerInput,
  type OrderCreated,
  type OrderDto,
  type OrderRequest,
  type PayResponse,
  type PaymentDto,
  type QuoteLine,
  type QuoteResponse,
} from "@/lib/checkout-types";
import type { MpSettings } from "@/lib/mp-config";
import { env } from "./env";
import { sendMetaPurchase } from "./meta-capi";
import { getMpRuntime, getMpSettings, type MpRuntime } from "./mp-settings";
import { MpError, idempotencyKey, mpCancelPayment, mpCreatePayment, mpGetPayment, mpInstallmentRate, toSyncPayload, type MpPayment } from "./mp";
import { findQuotedShipping, quoteShipping } from "./shipping-quote";
import { getSql } from "./sql";
import { currentProductSlugs } from "./catalog";
import { notifyLater } from "./notify";
import { extendedStatusesSupported } from "./status-support";
import { getStatusConfig } from "./order-status-config";
import { customerView } from "@/lib/order-status-config";
import { catalogChanged } from "./catalog-cache";

/** Erro com mensagem segura para mostrar ao cliente. */
export class CheckoutError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "CheckoutError";
  }
}

// ---------------------------------------------------------------------------- validação de entrada
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function str(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function parseItems(raw: unknown): CartItemInput[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new CheckoutError("Seu carrinho está vazio.");
  if (raw.length > 20) throw new CheckoutError("Carrinho com itens demais.");
  return raw.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const slug = str(o.slug, 120);
    const qty = Number(o.qty);
    if (!slug || !Number.isInteger(qty) || qty < 1 || qty > 20) throw new CheckoutError("Item inválido no carrinho.");
    const rawOptions = o.options && typeof o.options === "object" && !Array.isArray(o.options) ? Object.entries(o.options as Record<string, unknown>).slice(0, 6) : [];
    const options = Object.fromEntries(rawOptions.map(([k, v]) => [str(k, 40), str(v, 80)]).filter(([k, v]) => k && v));
    // Adicionais: { codigo: ["Valor A", ...] }. O banco confere cada valor no cadastro e calcula o acréscimo.
    const rawAddons = o.addons && typeof o.addons === "object" && !Array.isArray(o.addons) ? Object.entries(o.addons as Record<string, unknown>).slice(0, 6) : [];
    const addons = Object.fromEntries(rawAddons
      .map(([k, list]) => [str(k, 40), Array.isArray(list) ? [...new Set(list.map((v) => str(v, 80)).filter(Boolean))].slice(0, 20) : []] as const)
      .filter(([k, list]) => k && list.length));
    return {
      slug, qty, color: str(o.color, 60) || undefined, storage: str(o.storage, 60) || undefined, condition: str(o.condition, 60) || undefined,
      ...(Object.keys(options).length ? { options } : {}), ...(Object.keys(addons).length ? { addons } : {}),
    };
  });
}

export function parseCustomer(raw: unknown): CustomerInput {
  const o = (raw ?? {}) as Record<string, unknown>;
  const name = str(o.name, 120);
  const email = str(o.email, 160).toLowerCase();
  const phone = onlyDigits(str(o.phone, 30));
  if (name.split(/\s+/).length < 2 || name.length < 5) throw new CheckoutError("Informe nome e sobrenome.");
  if (!EMAIL.test(email)) throw new CheckoutError("Informe um e-mail válido.");
  if (phone.length < 10 || phone.length > 11) throw new CheckoutError("Informe um telefone com DDD.");
  return { name, email, phone };
}

export function parseAddress(raw: unknown, fallbackRecipient: string, fallbackPhone: string): AddressInput {
  const o = (raw ?? {}) as Record<string, unknown>;
  const cep = onlyDigits(str(o.cep, 12));
  const a: AddressInput = {
    recipient: str(o.recipient, 120) || fallbackRecipient,
    phone: onlyDigits(str(o.phone, 30)) || fallbackPhone,
    cep,
    street: str(o.street, 160),
    number: str(o.number, 20),
    complement: str(o.complement, 80) || undefined,
    district: str(o.district, 100),
    city: str(o.city, 100),
    state: str(o.state, 2).toUpperCase(),
  };
  if (!isValidCep(cep)) throw new CheckoutError("CEP inválido.");
  if (!a.street || !a.number || !a.district || !a.city || a.state.length !== 2) throw new CheckoutError("Complete o endereço de entrega.");
  return a;
}

// ---------------------------------------------------------------------------- cotação
/** Só Pix e cartão: o boleto ainda não é aceito. Qualquer outro valor vira "não escolhido". */
export function parsePaymentMethod(value: unknown): "pix" | "credit_card" | null {
  return value === "pix" || value === "credit_card" ? value : null;
}

const itemsJson = (items: CartItemInput[]) => JSON.stringify(items.map(({ slug, color, storage, condition, options, addons, qty }) => ({ slug, color, storage, condition, options, addons, qty })));

type QuoteLineServer = QuoteLine & { variantId?: string; weightGrams?: number };
type QuoteRow = Omit<QuoteResponse, "shipping" | "lines"> & { lines: QuoteLineServer[] };

/** Carrinho guardado no navegador antes de um produto mudar de slug: troca pelo slug atual. */
async function withCurrentSlugs(items: CartItemInput[]): Promise<CartItemInput[]> {
  const moved = await currentProductSlugs([...new Set(items.map((i) => i.slug))]);
  return moved.size ? items.map((i) => (moved.has(i.slug) ? { ...i, slug: moved.get(i.slug)! } : i)) : items;
}

export async function quote(rawItems: CartItemInput[], cep: string | null, coupon: string | null, email: string | null, paymentMethod: string | null = null): Promise<QuoteResponse> {
  const items = await withCurrentSlugs(rawItems);
  const sql = await getSql();
  const [row] = await sql.query<{ quote_result: QuoteRow }>(
    "select checkout_quote($1::jsonb, $2, null, $3, $4) as quote_result",
    [itemsJson(items), coupon, email, parsePaymentMethod(paymentMethod)],
  );
  const r = row.quote_result;
  const lines = (r.lines ?? []) as QuoteLineServer[];
  const shipped = cep
    ? await quoteShipping(
        cep,
        lines
          .filter((l) => l.ok)
          .map((l) => ({
            variantId: l.variantId,
            qty: l.qty,
            unitPrice: l.unitPrice,
            weightGrams: l.weightGrams,
          })),
      )
    : null;
  return { ...r, lines, shipping: shipped?.options ?? [], shippingNotice: shipped?.notice ?? null };
}

// ---------------------------------------------------------------------------- pedido
async function createOrderImpl(req: OrderRequest, account?: { id: string; email: string }): Promise<OrderCreated> {
  const items = await withCurrentSlugs(parseItems(req.items));
  const parsed = parseCustomer(req.customer);
  // Logado, o e-mail do pedido é o da conta (o que foi confirmado).
  const customer = account ? { ...parsed, email: account.email } : parsed;
  const address = parseAddress(req.address, customer.name, customer.phone);
  if (!req.acceptTerms) throw new CheckoutError("É preciso aceitar os termos de compra.");

  const sql = await getSql();
  // O frete que vale é o do servidor, recalculado pelo CEP e pelo peso real dos itens.
  const paymentMethod = parsePaymentMethod(req.paymentMethod);
  const q = await quote(items, address.cep, null, customer.email, paymentMethod);
  if (!q.allOk) {
    const bad = q.lines.find((l) => !l.ok);
    throw new CheckoutError(`${bad?.name ?? bad?.slug}: ${bad?.reason ?? "indisponível"}`, 409);
  }
  const ship = findQuotedShipping(q.shipping, req.shippingId);
  if (!ship) throw new CheckoutError("Escolha uma forma de entrega.");

  try {
    const [row] = await sql.query<{ order_result: { number: string; token: string; total: string | number; subtotal: string | number; discount: string | number; shipping: string | number } }>(
      "select create_checkout_order($1::jsonb, $2::jsonb, $3::jsonb, $4, $5, $6, $7, $8, $9::uuid, $10) as order_result",
      [itemsJson(items), JSON.stringify(customer), JSON.stringify(address), ship.name, ship.price, ship.etaDays, str(req.coupon, 40) || null, true, account?.id ?? null, paymentMethod],
    );
    if (req.marketingOptIn) {
      try {
        await sql.query(
          "insert into consents (email, channel, purpose, granted, source) values ($1, 'email', 'marketing', true, 'checkout')",
          [customer.email],
        );
      } catch (consentError) {
        // O consentimento é importante, mas não pode transformar um pedido já
        // criado e reservado em um erro percebido pelo cliente. A equipe pode
        // reprocessar o registro a partir do log sem duplicar o pedido.
        console.error(
          "[checkout] pedido criado, mas não foi possível registrar o consentimento de marketing:",
          consentError instanceof Error ? consentError.message : consentError,
        );
      }
    }
    const r = row.order_result;
    // O pedido já foi persistido; e-mails e webhooks saem depois da resposta e nunca desfazem a compra.
    notifyLater("order.created", r.number);
    const maxInstallments = await orderInstallmentLimit(sql, r.number, (await getMpSettings()).maxInstallments).catch(() => undefined);
    const interestFree = await orderInterestFree(sql, r.number).catch(() => 0);
    return { number: r.number, token: r.token, total: Number(r.total), subtotal: Number(r.subtotal), discount: Number(r.discount), shipping: Number(r.shipping), maxInstallments, interestFree };
  } catch (e) {
    throw translateDbError(e);
  }
}

/** Erros que o banco levanta de propósito viram mensagens para o cliente; o resto não vaza. */
function translateDbError(e: unknown): Error {
  let msg = e instanceof Error ? e.message : String(e);
  // No caminho REST o erro chega como "exec_sql 400: {...json do PostgREST...}": fica só a mensagem que o banco levantou.
  const rest = /^exec_sql \d+: (\{[\s\S]*\})$/.exec(msg);
  if (rest) {
    try { msg = (JSON.parse(rest[1]) as { message?: string }).message ?? msg; } catch { /* mantém o texto original */ }
  }
  const known = [/estoque insuficiente/i, /Sem estoque/, /não está mais disponível/, /Unidade única/, /Cupom/i, /cupom/i, /Pré-venda/, /indisponível/i, /termos/i, /e-mail/i];
  if (known.some((k) => k.test(msg))) return new CheckoutError(msg.replace(/^error: /i, ""), 409);
  console.error("[checkout] erro inesperado no banco:", msg);
  return new CheckoutError("Não foi possível concluir o pedido agora. Tente novamente em instantes.", 500);
}

// ---------------------------------------------------------------------------- leitura do pedido
type OrderRow = {
  id: string;
  number: string;
  status: OrderDto["status"];
  /** Status personalizado (migration 20261129000023); ausente antes dela. */
  custom_status?: string | null;
  total: string | number;
  subtotal: string | number;
  discount_total: string | number;
  shipping_total: string | number;
  shipping_method: string;
  shipping_eta_days: number | null;
  placed_at: string | Date;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  shipping_address: Partial<AddressInput> | null;
  /** Forma de pagamento escolhida no checkout (cupons por forma de pagamento). */
  payment_method: "pix" | "credit_card" | "boleto" | null;
};
type PaymentRow = {
  provider_ref: string | null;
  method: PaymentDto["method"];
  status: PaymentDto["status"];
  status_detail: string | null;
  installments: number;
  provider_data: { qrCode?: string; qrCodeBase64?: string; ticketUrl?: string; barcode?: string; expiresAt?: string };
};

/**
 * Teto de parcelas do pedido: o menor entre o limite da loja e o de cada produto do carrinho.
 * Produto cadastrado com 0 parcelas (sem parcelamento) deixa o pedido só à vista.
 */
/** Até quantas parcelas a loja assume os juros neste pedido: o menor valor entre os produtos (todos precisam permitir). */
async function orderInterestFree(sql: Awaited<ReturnType<typeof getSql>>, orderNumber: string) {
  const [row] = await sql.query<{ f: number | string | null }>(
    `select min(coalesce(p.interest_free_installments, 0))::int as f
       from order_items oi join orders o on o.id = oi.order_id
       left join products p on p.id = oi.product_id
      where o.number = $1`,
    [orderNumber],
  );
  return Math.max(0, Number(row?.f ?? 0));
}

async function orderInstallmentLimit(sql: Awaited<ReturnType<typeof getSql>>, orderNumber: string, storeMax: number) {
  const [row] = await sql.query<{ m: number | null }>(
    `select min(coalesce(v.max_installments, 10))::int as m
       from order_items oi join orders o on o.id = oi.order_id
       left join product_variants v on v.id = oi.variant_id
      where o.number = $1`,
    [orderNumber],
  );
  return Math.max(1, Math.min(storeMax, row?.m ?? storeMax));
}

async function loadOrder(number: string, token: string) {
  if (!/^DB-\d{3,10}$/.test(number) || !/^[0-9a-f-]{36}$/i.test(token)) throw new CheckoutError("Pedido não encontrado.", 404);
  const sql = await getSql();
  const [order] = await sql.query<OrderRow>("select * from orders where number = $1 and public_token = $2::uuid", [number, token]);
  if (!order) throw new CheckoutError("Pedido não encontrado.", 404);
  return { sql, order };
}

async function toDto(sql: Awaited<ReturnType<typeof getSql>>, order: OrderRow, rt: MpRuntime): Promise<OrderDto> {
  const items = await sql.query<{ quantity: number; unit_price: string | number; slug: string | null; snapshot: { name: string; image?: string | null; options?: Record<string, string>; addons?: { option: string; label: string; price: number }[]; condition?: string } }>(
    "select oi.quantity, oi.unit_price, oi.snapshot, (select p.slug from products p where p.id = oi.product_id) as slug from order_items oi where oi.order_id = $1::uuid order by oi.id",
    [order.id],
  );
  // Pagamento que vale: o pago, senão o mais recente.
  const [pay] = await sql.query<PaymentRow>(
    `select provider_ref, method, status, status_detail, installments, provider_data from payments
     where order_id = $1::uuid order by (status = 'paid') desc, created_at desc limit 1`,
    [order.id],
  );
  const placed = new Date(order.placed_at);
  let payment: PaymentDto | null = null;
  if (pay) {
    const d = pay.provider_data ?? {};
    payment = {
      status: pay.status,
      method: pay.method,
      statusDetail: pay.status_detail,
      installments: pay.installments,
      ...(pay.method === "pix" && d.qrCode ? { pix: { qrCode: d.qrCode, qrCodeBase64: d.qrCodeBase64, expiresAt: d.expiresAt } } : {}),
      ...(pay.method === "boleto" ? { boleto: { url: d.ticketUrl, barcode: d.barcode } } : {}),
    };
  }
  return {
    number: order.number,
    status: order.status,
    total: Number(order.total),
    subtotal: Number(order.subtotal),
    discount: Number(order.discount_total),
    shipping: Number(order.shipping_total),
    shippingMethod: order.shipping_method,
    etaDays: order.shipping_eta_days,
    placedAt: placed.toISOString(),
    expiresAt: order.status === "pending_payment" || order.status === "payment_failed" ? new Date(placed.getTime() + ORDER_PAY_WINDOW_MINUTES * 60_000).toISOString() : null,
    customer: { name: order.customer_name, email: order.customer_email },
    address: order.shipping_address,
    items: items.map((i) => ({
      slug: i.slug ?? undefined,
      name: i.snapshot.name,
      image: i.snapshot.image ?? null,
      options: i.snapshot.options ?? {},
      ...(i.snapshot.addons?.length ? { addons: i.snapshot.addons.map((a) => ({ option: a.option, label: a.label, price: Number(a.price) || 0 })) } : {}),
      qty: i.quantity,
      unitPrice: Number(i.unit_price),
      condition: i.snapshot.condition ?? "novo",
    })),
    payment,
    // Título e texto do status configurados no painel (Configurações → Status do pedido).
    statusInfo: customerView(await getStatusConfig(), order.status, order.custom_status ?? null),
    simulated: rt.mode === "simulated",
  };
}

// ---------------------------------------------------------------------------- pagamento
const ALLOWED_METHOD = /^[a-z0-9_]{2,30}$/;

function buildMpBody(order: OrderRow, items: { name: string; qty: number; unitPrice: number }[], form: Record<string, unknown>, settings: MpSettings, rt: MpRuntime) {
  const methodId = str(form.payment_method_id, 30);
  if (!ALLOWED_METHOD.test(methodId)) throw new CheckoutError("Forma de pagamento inválida.");
  const isPix = methodId === "pix";
  const isTicket = methodId === "bolbradesco" || methodId === "boleto";
  const isCard = !isPix && !isTicket;
  // O Brick informa se o cartão é de débito; os ids de débito do Mercado Pago (debvisa, debmaster, debelo) também começam com "deb".
  const isDebit = isCard && (str(form.selected_payment_method, 20) === "debit_card" || methodId.startsWith("deb"));
  if ((isPix && !settings.methods.pix) || (isCard && !isDebit && !settings.methods.credit_card) || (isDebit && !settings.methods.debit_card)) {
    throw new CheckoutError("Esta forma de pagamento não está disponível no momento. Escolha outra.", 409);
  }
  // O desconto do pedido pode depender da forma de pagamento escolhida no checkout: pagar de outro jeito não vale.
  const chosen = order.payment_method;
  if (chosen && ((chosen === "pix" && !isPix) || (chosen === "credit_card" && !isCard))) {
    const label = chosen === "pix" ? "Pix" : "cartão de crédito";
    throw new CheckoutError(`Este pedido foi feito para pagamento via ${label}. Pague dessa forma ou refaça o pedido escolhendo outra.`, 409);
  }
  // Boleto fica fora até existir uma reserva de estoque mais longa que os 30 minutos do Pix e do cartão.
  if (isTicket) throw new CheckoutError("Boleto ainda não está disponível. Use cartão ou Pix.");

  const fullName = (order.customer_name ?? "").trim();
  const [first, ...rest] = fullName.split(/\s+/);
  const addr = order.shipping_address ?? {};
  const idf = ((form.payer as Record<string, unknown> | undefined)?.identification ?? {}) as Record<string, unknown>;
  const idType = str(idf.type, 6).toUpperCase();
  const idNumber = onlyDigits(str(idf.number, 20));
  const payer: Record<string, unknown> = {
    email: order.customer_email,
    first_name: first,
    last_name: rest.join(" ") || first,
  };
  // O tipo sai dos próprios dígitos (e só vale se os verificadores fecham); o informado pelo navegador é só uma dica.
  const validType = documentType(idNumber);
  if (validType && (!idType || idType === validType)) {
    payer.identification = { type: validType, number: idNumber };
  } else if (isPix || isTicket) {
    throw new CheckoutError("Informe um CPF ou CNPJ válido para este meio de pagamento.");
  }
  if (isTicket) {
    payer.address = {
      zip_code: addr.cep,
      street_name: addr.street,
      street_number: addr.number,
      neighborhood: addr.district,
      city: addr.city,
      federal_unit: addr.state,
    };
  }

  const body: Record<string, unknown> = {
    // O valor vem do pedido gravado no servidor, nunca do navegador.
    transaction_amount: Number(order.total),
    description: `Pedido ${order.number} - DinoBlack Games`,
    payment_method_id: methodId,
    payer,
    external_reference: order.number,
    statement_descriptor: settings.statementDescriptor,
    additional_info: { items: items.map((i, n) => ({ id: String(n + 1), title: i.name, quantity: i.qty, unit_price: i.unitPrice })) },
  };
  if (isCard) {
    const token = str(form.token, 120);
    if (!token) throw new CheckoutError("Não foi possível ler os dados do cartão. Confira e tente de novo.");
    body.token = token;
    // Débito é sempre à vista; no crédito vale o teto definido no admin e do pedido.
    // O Brick envia a parcela escolhida pelo cliente, mas o servidor continua sendo a autoridade.
    const requestedInstallments = Number(form.installments);
    const normalizedInstallments = Number.isFinite(requestedInstallments) ? Math.trunc(requestedInstallments) : 1;
    body.installments = isDebit ? 1 : Math.min(settings.maxInstallments, Math.max(1, normalizedInstallments));
    if (form.issuer_id) body.issuer_id = Number(form.issuer_id);
    // Opcional no painel: só aprovado ou recusado (sem "em análise"). Desligado por padrão, como era antes.
    if (settings.binaryMode) body.binary_mode = true;
  }
  if (isPix) {
    body.date_of_expiration = new Date(new Date(order.placed_at).getTime() + ORDER_PAY_WINDOW_MINUTES * 60_000).toISOString().replace("Z", "+00:00");
  }
  // No simulado não há quem chame; nos demais casos o Mercado Pago exige https.
  if (rt.mode === "live" && env.siteUrl.startsWith("https://")) body.notification_url = `${env.siteUrl}/api/webhooks/mercadopago`;
  return body;
}

async function syncPayment(sql: Awaited<ReturnType<typeof getSql>>, number: string, payment: MpPayment) {
  const [row] = await sql.query<{ sync_result: { orderStatus?: string; paymentStatus?: string; duplicate?: boolean } | null }>("select sync_mp_payment($1, $2::jsonb) as sync_result", [number, JSON.stringify(toSyncPayload(payment))]);
  const result = row?.sync_result;
  if (!result || result.duplicate) return; // notificação repetida: nada a avisar de novo
  // Cada mudança vira aviso ao cliente, à equipe e aos webhooks; o pedido cancelado que recebe pagamento tardio só gera alerta no painel.
  if (result.paymentStatus === "paid" && result.orderStatus === "paid") {
    void sendMetaPurchase(number); // API de Conversões: não depende de o cliente voltar ao site
    notifyLater("order.paid", number);
  } else if (result.paymentStatus === "failed" && (result.orderStatus === "payment_failed" || result.orderStatus === "pending_payment")) {
    notifyLater("order.payment_failed", number);
  } else if (result.paymentStatus === "refunded" && result.orderStatus !== "cancelled") {
    notifyLater("order.refunded", number);
  }
}

/**
 * Parcelas sem juros assumidas pela loja (cadastro do produto): no crédito em até N parcelas, cobra o valor-base
 * que, somado aos juros que o Mercado Pago aplica a este cartão, dá exatamente o total do pedido.
 * Se a conta do Mercado Pago já não cobra juros nessa parcela, nada muda. Sem conseguir consultar a taxa, segue
 * com o valor cheio (o cliente veria os juros do cartão, como antes).
 */
async function applyStoreInterest(sql: Awaited<ReturnType<typeof getSql>>, order: OrderRow, body: Record<string, unknown>, rt: MpRuntime) {
  const installments = Number(body.installments ?? 1);
  if (!body.token || installments < 2) return;
  const free = await orderInterestFree(sql, order.number);
  if (installments > free) return;
  const total = Number(order.total);
  const rate = await mpInstallmentRate({ amount: total, paymentMethodId: String(body.payment_method_id), issuerId: body.issuer_id as number | undefined, installments }, rt);
  if (!rate || rate <= 0) return;
  body.transaction_amount = Math.round((total / (1 + rate / 100)) * 100) / 100;
  body.metadata = { order_total: total, store_interest: rate };
}

/**
 * Guarda o CPF/CNPJ completo (já validado em buildMpBody) no pedido, no pagamento e no cadastro do cliente.
 * Falha aqui não pode derrubar um pagamento já criado: só registra no log.
 */
async function saveCustomerDocument(sql: Awaited<ReturnType<typeof getSql>>, order: OrderRow, providerRef: string, doc: string) {
  try {
    await sql.query("update orders set customer_document = $2 where id = $1::uuid", [order.id, doc]);
    if (providerRef) {
      await sql.query("update payments set payer_document = $3 where order_id = $1::uuid and provider = 'mercadopago' and provider_ref = $2", [order.id, providerRef, doc]);
    }
    const userId = (order as { user_id?: string | null }).user_id;
    if (userId) {
      await sql.query("update profiles set document = $2, document_hint = right($2, 3) where id = $1::uuid", [userId, doc]);
    }
  } catch (e) {
    console.error("[checkout] Não foi possível salvar o documento do cliente:", (e as Error).message);
  }
}

export async function payOrder(number: string, token: string, form: Record<string, unknown>): Promise<PayResponse> {
  const { sql, order } = await loadOrder(number, token);
  if (order.status !== "pending_payment" && order.status !== "payment_failed") throw new CheckoutError("Este pedido não está aguardando pagamento.", 409);
  if (Date.now() > new Date(order.placed_at).getTime() + ORDER_PAY_WINDOW_MINUTES * 60_000) {
    throw new CheckoutError("O prazo para pagar este pedido terminou. Faça o pedido novamente.", 410);
  }

  const items = await sql.query<{ quantity: number; unit_price: string | number; snapshot: { name: string } }>(
    "select quantity, unit_price, snapshot from order_items where order_id = $1::uuid",
    [order.id],
  );
  const rt = await getMpRuntime();
  const settings = await getMpSettings();
  // O cartão nunca passa do teto do pedido (produto sem parcelamento = à vista), mesmo que o navegador peça mais.
  const limited = { ...settings, maxInstallments: await orderInstallmentLimit(sql, order.number, settings.maxInstallments) };
  const body = buildMpBody(order, items.map((i) => ({ name: i.snapshot.name, qty: i.quantity, unitPrice: Number(i.unit_price) })), form, limited, rt);
  await applyStoreInterest(sql, order, body, rt);

  // Mesmo pedido + mesma tentativa + mesmo corpo = mesma chave: o Mercado Pago não cobra duas vezes um clique repetido.
  const attempt = (await sql.query<{ n: number }>("select count(*)::int as n from payments where order_id = $1::uuid", [order.id]))[0].n;
  let mp: MpPayment;
  try {
    mp = await mpCreatePayment(body, idempotencyKey(order.number, attempt, body), rt);
  } catch (e) {
    if (e instanceof MpError) {
      console.error("[checkout] Mercado Pago recusou a criação do pagamento:", e.status, e.message);
      throw new CheckoutError(
        e.status >= 500 ? "O Mercado Pago está indisponível agora. Tente novamente em instantes." : "Não foi possível processar o pagamento. Confira os dados e tente de novo.",
        e.status >= 500 ? 502 : 422,
      );
    }
    throw e;
  }

  await syncPayment(sql, order.number, mp);
  const payerDoc = (body.payer as { identification?: { number?: string } }).identification?.number;
  if (payerDoc) await saveCustomerDocument(sql, order, String(mp.id ?? ""), payerDoc);
  const [fresh] = await sql.query<OrderRow>("select * from orders where id = $1::uuid", [order.id]);
  const dto = await toDto(sql, fresh, rt);
  const message =
    mp.status === "rejected" ? rejectionMessage(mp.status_detail ?? "") : mp.status === "approved" ? "Pagamento aprovado!" : undefined;
  return { order: dto, message };
}

function rejectionMessage(detail: string) {
  const map: Record<string, string> = {
    cc_rejected_insufficient_amount: "Cartão sem limite disponível. Tente outro cartão ou outra forma de pagamento.",
    cc_rejected_bad_filled_security_code: "Código de segurança incorreto.",
    cc_rejected_bad_filled_date: "Data de validade incorreta.",
    cc_rejected_bad_filled_other: "Confira os dados do cartão.",
    cc_rejected_call_for_authorize: "O banco pede autorização. Ligue para a operadora do cartão ou use outro meio.",
    cc_rejected_card_disabled: "Cartão desabilitado. Ative-o com o banco ou use outro.",
    cc_rejected_duplicated_payment: "Você já fez um pagamento igual a este.",
    cc_rejected_high_risk: "Não foi possível aprovar este pagamento. Tente outro meio de pagamento.",
  };
  return map[detail] ?? "O pagamento não foi aprovado. Tente outro cartão ou outra forma de pagamento.";
}

/** Consulta o pedido e, se houver pagamento pendente no Mercado Pago, confere o status agora (não depende só do webhook). */
export async function getOrderStatus(number: string, token: string, refresh = true): Promise<OrderDto> {
  const { sql, order } = await loadOrder(number, token);
  const rt = await getMpRuntime();
  if (refresh && (order.status === "pending_payment" || order.status === "payment_failed")) {
    const pending = await sql.query<{ provider_ref: string }>(
      "select provider_ref from payments where order_id = $1::uuid and provider = 'mercadopago' and status in ('pending','authorized') and provider_ref is not null",
      [order.id],
    );
    for (const p of pending) {
      try {
        const mp = await mpGetPayment(p.provider_ref, rt);
        if (mp) await syncPayment(sql, order.number, mp);
      } catch (e) {
        console.error("[checkout] falha ao conferir pagamento", p.provider_ref, e instanceof Error ? e.message : e);
      }
    }
    const [fresh] = await sql.query<OrderRow>("select * from orders where id = $1::uuid", [order.id]);
    return toDto(sql, fresh, rt);
  }
  return toDto(sql, order, rt);
}

/** O cliente desiste ou volta para editar os dados: cancela o pedido pendente e devolve o estoque. */
export async function cancelPendingOrder(number: string, token: string): Promise<void> {
  const { sql, order } = await loadOrder(number, token);
  if (order.status !== "pending_payment" && order.status !== "payment_failed") throw new CheckoutError("Este pedido não pode mais ser cancelado.", 409);
  await sql.query("select cancel_order($1::uuid, 'Cancelado pelo cliente no checkout')", [order.id]);
  // O QR do Pix continuaria pagável até expirar: cancela no Mercado Pago o que ainda está pendente (melhor esforço;
  // se falhar, um pagamento tardio cai no alerta de "pagamento em pedido cancelado").
  const pending = await sql.query<{ provider_ref: string }>(
    "select provider_ref from payments where order_id = $1::uuid and provider = 'mercadopago' and status = 'pending' and provider_ref is not null",
    [order.id],
  );
  for (const p of pending) {
    try {
      await mpCancelPayment(p.provider_ref);
    } catch (e) {
      console.warn("[checkout] não foi possível cancelar no Mercado Pago o pagamento pendente", p.provider_ref, e instanceof MpError ? e.status : e instanceof Error ? e.message : e);
    }
  }
  notifyLater("order.cancelled", number, { reason: "Cancelado pelo cliente" });
}

// ---------------------------------------------------------------------------- webhook e rotinas
async function handleMpNotificationImpl(paymentId: string): Promise<{ handled: boolean; reason?: string }> {
  if (!/^\d{3,20}$/.test(paymentId)) return { handled: false, reason: "id inválido" };
  const payment = await mpGetPayment(paymentId); // sempre da API: o corpo da notificação não é confiável
  if (!payment) return { handled: false, reason: "pagamento não encontrado" };
  const number = payment.external_reference;
  if (!number || !/^DB-\d{3,10}$/.test(number)) return { handled: false, reason: "sem referência de pedido" };
  const sql = await getSql();
  const found = await sql.query("select 1 as ok from orders where number = $1", [number]);
  if (found.length === 0) return { handled: false, reason: "pedido desconhecido" };
  await syncPayment(sql, number, payment);
  return { handled: true };
}

export async function expireOrders(minutes = ORDER_PAY_WINDOW_MINUTES): Promise<number> {
  const sql = await getSql();
  // Quais pedidos vão vencer: a função do banco só devolve a contagem, e cada cancelamento precisa avisar o cliente.
  const states = (await extendedStatusesSupported()) ? "'pending_payment', 'payment_failed'" : "'pending_payment'";
  const due = await sql.query<{ number: string }>(`select number from orders where status in (${states}) and placed_at < now() - make_interval(mins => $1::int)`, [minutes]);
  const [row] = await sql.query<{ n: number }>("select expire_pending_orders($1) as n", [minutes]);
  for (const o of due) notifyLater("order.cancelled", o.number, { reason: "Pagamento não confirmado no prazo" });
  return row.n;
}

/** createOrder + renova o cache da vitrine (estoque e disponibilidade podem ter mudado). */
export async function createOrder(req: OrderRequest, account?: { id: string; email: string }): Promise<OrderCreated> {
  const result = await createOrderImpl(req, account);
  catalogChanged();
  return result;
}

/** handleMpNotification + renova o cache da vitrine (estoque e disponibilidade podem ter mudado). */
export async function handleMpNotification(paymentId: string): Promise<{ handled: boolean; reason?: string }> {
  const result = await handleMpNotificationImpl(paymentId);
  catalogChanged();
  return result;
}
