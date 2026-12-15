import "server-only";
import { redirect } from "next/navigation";
import { ORDER_PAY_WINDOW_MINUTES, type OrderDto } from "@/lib/checkout-types";
import { customerView } from "@/lib/order-status-config";
import { orderPolicy, type PolicyResult } from "@/lib/order-policy";
import { CheckoutError, getOrderStatus } from "./checkout";
import { getStatusConfig } from "./order-status-config";
import { refreshOrderTracking } from "./shipment-tracking";
import { getSql } from "./sql";
import { currentUser } from "./supabase-auth";

export type Customer = { id: string; email: string; name: string; phone: string | null; confirmed: boolean; createdAt: string | null };

/** Cliente da sessão. Conta bloqueada no painel (is_active = false) não entra na área do cliente. */
export async function getCustomer(): Promise<Customer | null> {
  const user = await currentUser().catch(() => null);
  return customerFromUser(user);
}

type AuthUser = { id: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> };

/** Monta o cliente a partir de um usuário do Supabase Auth já obtido (sem perguntar ao Auth de novo). */
export async function customerFromUser(user: AuthUser | null | undefined): Promise<Customer | null> {
  if (!user?.id) return null;
  const meta = user.user_metadata ?? {};
  let profile: { full_name: string | null; phone: string | null; is_active: boolean | null; created_at: string | Date | null } | undefined;
  try {
    const sql = await getSql();
    [profile] = await sql.query<{ full_name: string | null; phone: string | null; is_active: boolean | null; created_at: string | Date | null }>(
      "select full_name, phone, is_active, created_at from profiles where id = $1::uuid",
      [user.id],
    );
  } catch {
    profile = undefined;
  }
  if (profile?.is_active === false) return null;
  return {
    id: user.id,
    email: (user.email ?? "").toLowerCase(),
    name: profile?.full_name || (typeof meta.full_name === "string" ? meta.full_name : "") || "",
    phone: profile?.phone ?? (typeof meta.phone === "string" ? meta.phone : null),
    confirmed: Boolean(user.email_confirmed_at),
    createdAt: profile?.created_at ? new Date(profile.created_at).toISOString() : null,
  };
}

/** Páginas da área do cliente: sem sessão, vai para o login e volta para onde estava. */
export async function requireCustomer(next = "/conta"): Promise<Customer> {
  const customer = await getCustomer();
  if (!customer) redirect(`/minhaconta?next=${encodeURIComponent(next)}`);
  return customer;
}

/** Checkout: a compra exige conta com o e-mail confirmado. Sem sessão vai para o login; sem confirmação, para o aviso de confirmar. */
export async function requireBuyer(next = "/checkout"): Promise<Customer> {
  const customer = await requireCustomer(next);
  if (!customer.confirmed) redirect(`/minhaconta?confirmar=1&next=${encodeURIComponent(next)}`);
  return customer;
}

/**
 * Pedidos do cliente: os feitos logado e os feitos sem login com o mesmo e-mail — estes só com o e-mail
 * confirmado, para ninguém ver pedidos alheios criando conta com o e-mail de outra pessoa.
 */
function ownership(c: Customer, first: number) {
  if (!c.confirmed || !c.email) return { where: `o.user_id = $${first}::uuid`, params: [c.id] };
  return {
    where: `(o.user_id = $${first}::uuid or (o.user_id is null and lower(coalesce(o.customer_email, o.guest_email)) = $${first + 1}))`,
    params: [c.id, c.email],
  };
}

export type MyOrderSummary = {
  number: string;
  status: string;
  statusLabel: string;
  tone: "wait" | "ok" | "bad" | "info";
  total: number;
  placedAt: string;
  itemCount: number;
  firstItem: { name: string; image: string | null } | null;
  trackingCode: string | null;
  paymentMethod: string | null;
  /** Pendente e fora do prazo de pagamento (a rotina de expiração ainda não cancelou). */
  paymentExpired: boolean;
};

export async function listMyOrders(c: Customer, limit = 100): Promise<MyOrderSummary[]> {
  const sql = await getSql();
  const own = ownership(c, 1);
  const rows = await sql.query<{
    number: string; status: string; custom_status: string | null; total: string | number; placed_at: string | Date;
    item_count: number; first_name: string | null; first_image: string | null; tracking_code: string | null; method: string | null;
  }>(
    `select o.number, o.status::text as status, o.custom_status, o.total, o.placed_at,
            (select coalesce(sum(oi.quantity), 0)::int from order_items oi where oi.order_id = o.id) as item_count,
            (select oi.snapshot ->> 'name' from order_items oi where oi.order_id = o.id order by oi.id limit 1) as first_name,
            (select oi.snapshot ->> 'image' from order_items oi where oi.order_id = o.id order by oi.id limit 1) as first_image,
            (select s.tracking_code from shipments s where s.order_id = o.id and coalesce(s.tracking_code, '') <> '' order by s.created_at desc limit 1) as tracking_code,
            (select p.method::text from payments p where p.order_id = o.id order by (p.status = 'paid') desc, p.created_at desc limit 1) as method
       from orders o
      where ${own.where}
      order by o.placed_at desc
      limit ${Math.min(Math.max(Math.trunc(limit), 1), 200)}`,
    own.params,
  );
  const config = await getStatusConfig();
  return rows.map((r) => {
    const view = customerView(config, r.status, r.custom_status);
    return {
      number: r.number,
      status: r.status,
      statusLabel: view.label,
      tone: view.tone,
      total: Number(r.total),
      placedAt: new Date(r.placed_at).toISOString(),
      itemCount: Number(r.item_count) || 0,
      firstItem: r.first_name ? { name: r.first_name, image: r.first_image } : null,
      trackingCode: r.tracking_code,
      paymentMethod: r.method,
      paymentExpired: (r.status === "pending_payment" || r.status === "payment_failed") && Date.now() - new Date(r.placed_at).getTime() > ORDER_PAY_WINDOW_MINUTES * 60_000,
    };
  });
}

export type ShipmentView = {
  status: string;
  carrier: string | null;
  service: string | null;
  trackingCode: string | null;
  trackingUrl: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  /** Última consulta automática ao Melhor Envio; null se a remessa não está ligada a uma etiqueta de lá. */
  syncedAt: string | null;
  events: { at: string | null; status: string; place: string | null }[];
};

export type TimelineEntry = { at: string; label: string };
export type MyRequest = { kind: "exchange" | "refund"; status: string; createdAt: string; reason: string };

export type MyOrder = OrderDto & {
  token: string;
  shipments: ShipmentView[];
  timeline: TimelineEntry[];
  requests: MyRequest[];
  deliveredAt: string | null;
  policy: PolicyResult;
};

/** Rastreio universal (Correios, Jadlog, Loggi e outras) pelo código. */
export function trackingUrl(code: string | null): string | null {
  const c = (code ?? "").trim();
  if (!c) return null;
  if (/^https?:\/\//i.test(c)) return c;
  return `https://www.melhorrastreio.com.br/rastreio/${encodeURIComponent(c)}`;
}

/** Id e token de um pedido do cliente, ou null se o pedido não for dele. */
export async function findMyOrder(c: Customer, number: string): Promise<{ id: string; token: string } | null> {
  if (!/^DB-\d{3,10}$/.test(number)) return null;
  const sql = await getSql();
  const own = ownership(c, 2);
  const [row] = await sql.query<{ id: string; public_token: string }>(
    `select o.id, o.public_token::text as public_token from orders o where o.number = $1 and ${own.where} limit 1`,
    [number, ...own.params],
  );
  return row ? { id: row.id, token: row.public_token } : null;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export async function getMyOrder(c: Customer, number: string): Promise<MyOrder | null> {
  const found = await findMyOrder(c, number);
  if (!found) return null;
  // Rastreio do Melhor Envio: se a última consulta tiver mais de 15 minutos, consulta agora (no máximo ~3,5 s).
  // Vem antes do retrato do pedido porque a consulta pode mudar o pedido para "Enviado" ou "Entregue".
  await refreshOrderTracking(found.id);
  let dto: OrderDto;
  try {
    // Mesmo retrato da página de confirmação: confere no Mercado Pago o pagamento pendente.
    dto = await getOrderStatus(number, found.token);
  } catch (e) {
    if (e instanceof CheckoutError && e.status === 404) return null;
    throw e;
  }
  const sql = await getSql();
  const [shipRows, eventRows, requestRows] = await Promise.all([
    sql.query<{ status: string; carrier: string | null; service: string | null; tracking_code: string | null; shipped_at: string | null; delivered_at: string | null; events: unknown; last_synced_at: string | null; provider_order_id: string | null }>(
      // to_jsonb: funciona com ou sem a migração do rastreio automático (colunas ausentes viram null).
      `select status::text as status, carrier, service, tracking_code, shipped_at, delivered_at, events,
              to_jsonb(s) ->> 'last_synced_at' as last_synced_at, to_jsonb(s) ->> 'provider_order_id' as provider_order_id
         from shipments s where order_id = $1::uuid order by created_at desc`,
      [found.id],
    ),
    // Só mudanças de status: notas internas da equipe não aparecem para o cliente.
    sql.query<{ to_status: string; created_at: string | Date }>(
      "select to_status, created_at from order_events where order_id = $1::uuid and type = 'status_changed' and to_status is not null order by created_at",
      [found.id],
    ),
    sql
      .query<{ kind: "exchange" | "refund"; status: string; created_at: string | Date; reason: string }>(
        "select kind, status, created_at, reason from order_requests where order_id = $1::uuid order by created_at desc",
        [found.id],
      )
      .catch(() => [] as { kind: "exchange" | "refund"; status: string; created_at: string | Date; reason: string }[]),
  ]);

  const shipments: ShipmentView[] = shipRows.map((s) => ({
    status: s.status,
    carrier: s.carrier,
    service: s.service,
    trackingCode: s.tracking_code?.trim() || null,
    trackingUrl: trackingUrl(s.tracking_code),
    shippedAt: iso(s.shipped_at),
    deliveredAt: iso(s.delivered_at),
    syncedAt: s.provider_order_id ? iso(s.last_synced_at) : null,
    events: (Array.isArray(s.events) ? s.events : [])
      .map((e) => (e && typeof e === "object" ? (e as Record<string, unknown>) : {}))
      .filter((e) => typeof e.status === "string")
      .map((e) => ({ at: iso(e.at), status: String(e.status), place: typeof e.place === "string" ? e.place : null }))
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")),
  }));

  const config = await getStatusConfig();
  const timeline: TimelineEntry[] = [{ at: dto.placedAt, label: "Pedido realizado" }];
  for (const e of eventRows) {
    // O pedido nasce aguardando pagamento: esse primeiro registro repete o "Pedido realizado".
    if (timeline.length === 1 && e.to_status === "pending_payment") continue;
    const label = customerView(config, e.to_status, null).label;
    if (timeline[timeline.length - 1]?.label !== label) timeline.push({ at: new Date(e.created_at).toISOString(), label });
  }

  const deliveredEvent = [...eventRows].reverse().find((e) => e.to_status === "delivered");
  const deliveredAt = shipments.find((s) => s.deliveredAt)?.deliveredAt ?? (deliveredEvent ? new Date(deliveredEvent.created_at).toISOString() : null);
  const requests: MyRequest[] = requestRows.map((r) => ({ kind: r.kind, status: r.status, createdAt: new Date(r.created_at).toISOString(), reason: r.reason }));
  const policy = orderPolicy({ status: dto.status, deliveredAt, openRequests: requests.filter((r) => r.status === "open") });

  return { ...dto, token: found.token, shipments, timeline, requests, deliveredAt, policy };
}
