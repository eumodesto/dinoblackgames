import "server-only";
import { getSql } from "./sql";

/**
 * Relatório de Leads do "Avise-me quando chegar".
 * Lead = um pedido de aviso (e-mail + produto) em back_in_stock_alerts. O que veio depois:
 *   - e-mail: email_status/notified_at no próprio aviso e envios em lead_events;
 *   - clique: lead_events 'click' (botão do e-mail, via /api/e/lead);
 *   - voltou: lead_events 'visit' (página do produto aberta pelo navegador do lead), sem contar os 30 minutos da inscrição
 *     (depois do e-mail de aviso, toda visita conta);
 *   - comprou: pedido pago com o mesmo e-mail que contém o produto, feito depois da inscrição.
 */

/** Pedido que conta como compra (igual ao resto do painel). */
const PURCHASE = "o.paid_at is not null and o.status::text not in ('cancelled', 'refunded', 'pending_payment', 'payment_failed', 'expired')";

export type LeadStatusFilter = "" | "waiting" | "sent" | "clicked" | "returned" | "bought" | "failed";
export const LEAD_STATUS_OPTIONS: { value: LeadStatusFilter; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "waiting", label: "Aguardando o produto" },
  { value: "sent", label: "E-mail enviado" },
  { value: "clicked", label: "Clicaram no e-mail" },
  { value: "returned", label: "Voltaram ao site" },
  { value: "bought", label: "Compraram" },
  { value: "failed", label: "Falha no envio" },
];
export const isLeadStatus = (v: string): v is LeadStatusFilter => LEAD_STATUS_OPTIONS.some((o) => o.value === v);

export type LeadRow = {
  id: string;
  name: string | null;
  email: string;
  source: "popup" | "buybox";
  createdAt: string;
  product: { id: string; name: string; slug: string; image: string | null; available: number };
  /** null = ainda aguardando o produto voltar. */
  emailStatus: "sent" | "failed" | "disabled" | "not_configured" | null;
  emailError: string | null;
  notifiedAt: string | null;
  sends: number;
  clicks: number;
  firstClickAt: string | null;
  visits: number;
  lastVisitAt: string | null;
  purchase: { number: string; paidAt: string; total: number; clicked: boolean } | null;
};

export type LeadsSummary = {
  leads: number;
  emails: number;
  waiting: number;
  sent: number;
  clicked: number;
  returned: number;
  bought: number;
  boughtAfterClick: number;
  revenue: number;
  failed: number;
};

export type LeadProduct = { id: string; name: string; slug: string; image: string | null; available: number; leads: number; waiting: number; sent: number; clicked: number; bought: number };

const BASE = `
  with base as (
    select a.id, a.name, lower(a.email) as email, a.source, a.created_at, a.notified_at, a.email_status, a.email_error,
           p.id as product_id, p.name as product_name, p.slug, pl.image_url, coalesce(pl.available, 0)::int as available
      from back_in_stock_alerts a
      join products p on p.id = a.product_id
      left join v_product_listing pl on pl.id = a.product_id
     where a.email is not null
  ),
  ev as (
    select b.id,
           count(*) filter (where e.type = 'email_sent')::int as sends,
           count(*) filter (where e.type = 'click')::int as clicks,
           min(e.created_at) filter (where e.type = 'click') as first_click_at,
           count(*) filter (where e.type = 'visit' and (e.created_at > b.created_at + interval '30 minutes' or (b.notified_at is not null and e.created_at >= b.notified_at)))::int as visits,
           max(e.created_at) filter (where e.type = 'visit' and (e.created_at > b.created_at + interval '30 minutes' or (b.notified_at is not null and e.created_at >= b.notified_at))) as last_visit_at
      from base b left join lead_events e on e.alert_id = b.id
     group by b.id
  ),
  lead_rows as (
    select b.*, ev.sends, ev.clicks, ev.first_click_at, ev.visits, ev.last_visit_at,
           buy.number as buy_number, buy.paid_at as buy_paid_at, buy.item_total as buy_total
      from base b
      join ev on ev.id = b.id
      left join lateral (
        select o.number, o.paid_at, sum(oi.unit_price * oi.quantity) as item_total
          from orders o join order_items oi on oi.order_id = o.id
         where oi.product_id = b.product_id
           and lower(coalesce(o.customer_email, o.guest_email)) = b.email
           and o.paid_at >= b.created_at and ${PURCHASE}
         group by o.id, o.number, o.paid_at
         order by o.paid_at
         limit 1
      ) buy on true
  )`;

function statusWhere(status: LeadStatusFilter) {
  switch (status) {
    case "waiting": return "notified_at is null";
    case "sent": return "email_status = 'sent'";
    case "clicked": return "clicks > 0";
    case "returned": return "visits > 0";
    case "bought": return "buy_number is not null";
    case "failed": return "email_status = 'failed'";
    default: return "true";
  }
}

export async function getLeadsReport(opts: { q?: string; status?: LeadStatusFilter; product?: string; page?: number; limit?: number }) {
  const sql = await getSql();
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  const page = Math.max(opts.page ?? 1, 1);
  const q = (opts.q ?? "").trim().toLowerCase().slice(0, 120);
  const product = /^[0-9a-f-]{36}$/i.test(opts.product ?? "") ? opts.product! : null;
  const where = `(${statusWhere(opts.status ?? "")})
    and ($1 = '' or email like '%' || $1 || '%' or lower(coalesce(name, '')) like '%' || $1 || '%' or lower(product_name) like '%' || $1 || '%')
    and ($2::uuid is null or product_id = $2::uuid)`;

  const [summaryRow] = await sql.query<Record<string, string | number>>(
    `${BASE}
     select count(*)::int as leads,
            count(distinct email)::int as emails,
            count(*) filter (where notified_at is null)::int as waiting,
            count(*) filter (where email_status = 'sent')::int as sent,
            count(*) filter (where clicks > 0)::int as clicked,
            count(*) filter (where visits > 0)::int as returned,
            count(*) filter (where buy_number is not null)::int as bought,
            count(*) filter (where buy_number is not null and first_click_at is not null and first_click_at <= buy_paid_at)::int as bought_after_click,
            coalesce(sum(buy_total), 0) as revenue,
            count(*) filter (where email_status = 'failed')::int as failed
       from lead_rows`,
  );

  const [{ total }] = await sql.query<{ total: number }>(`${BASE} select count(*)::int as total from lead_rows where ${where}`, [q, product]);

  const list = await sql.query<Record<string, unknown>>(
    `${BASE} select * from lead_rows where ${where} order by created_at desc limit ${limit} offset ${(page - 1) * limit}`,
    [q, product],
  );

  const products = await sql.query<Record<string, unknown>>(
    `${BASE}
     select product_id, product_name, slug, max(image_url) as image_url, max(available)::int as available,
            count(*)::int as leads,
            count(*) filter (where notified_at is null)::int as waiting,
            count(*) filter (where email_status = 'sent')::int as sent,
            count(*) filter (where clicks > 0)::int as clicked,
            count(*) filter (where buy_number is not null)::int as bought
       from lead_rows group by product_id, product_name, slug
      order by count(*) filter (where notified_at is null) desc, count(*) desc
      limit 12`,
  );

  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  const rows: LeadRow[] = list.map((r) => ({
    id: String(r.id),
    name: (r.name as string) || null,
    email: String(r.email),
    source: r.source === "popup" ? "popup" : "buybox",
    createdAt: iso(r.created_at)!,
    product: { id: String(r.product_id), name: String(r.product_name), slug: String(r.slug), image: (r.image_url as string) || null, available: Number(r.available) },
    emailStatus: (r.email_status as LeadRow["emailStatus"]) ?? null,
    emailError: (r.email_error as string) || null,
    notifiedAt: iso(r.notified_at),
    sends: Number(r.sends),
    clicks: Number(r.clicks),
    firstClickAt: iso(r.first_click_at),
    visits: Number(r.visits),
    lastVisitAt: iso(r.last_visit_at),
    purchase: r.buy_number
      ? { number: String(r.buy_number), paidAt: iso(r.buy_paid_at)!, total: Number(r.buy_total), clicked: Boolean(r.first_click_at && new Date(r.first_click_at as string) <= new Date(r.buy_paid_at as string)) }
      : null,
  }));

  const n = (k: string) => Number(summaryRow?.[k] ?? 0);
  const summary: LeadsSummary = {
    leads: n("leads"), emails: n("emails"), waiting: n("waiting"), sent: n("sent"), clicked: n("clicked"), returned: n("returned"),
    bought: n("bought"), boughtAfterClick: n("bought_after_click"), revenue: n("revenue"), failed: n("failed"),
  };

  const topProducts: LeadProduct[] = products.map((p) => ({
    id: String(p.product_id), name: String(p.product_name), slug: String(p.slug), image: (p.image_url as string) || null, available: Number(p.available),
    leads: Number(p.leads), waiting: Number(p.waiting), sent: Number(p.sent), clicked: Number(p.clicked), bought: Number(p.bought),
  }));

  return { summary, rows, total: Number(total), page, pages: Math.max(1, Math.ceil(Number(total) / limit)), topProducts };
}

/** CSV com todos os leads (mesmos filtros da tela). */
export async function exportLeadsCsv(opts: { q?: string; status?: LeadStatusFilter; product?: string }) {
  const all: LeadRow[] = [];
  for (let page = 1; page <= 50; page++) {
    const { rows, pages } = await getLeadsReport({ ...opts, page, limit: 100 });
    all.push(...rows);
    if (page >= pages) break;
  }
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[";\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s;
  };
  const head = ["Nome", "E-mail", "Produto", "Origem", "Inscrição", "Status do e-mail", "E-mail enviado em", "Cliques", "Primeiro clique", "Visitas de volta", "Última visita", "Pedido", "Pago em", "Valor do produto"];
  const lines = all.map((r) => [
    r.name, r.email, r.product.name, r.source === "popup" ? "Popup" : "Página do produto", r.createdAt,
    r.emailStatus ?? "aguardando", r.notifiedAt, r.clicks, r.firstClickAt, r.visits, r.lastVisitAt,
    r.purchase?.number, r.purchase?.paidAt, r.purchase ? r.purchase.total.toFixed(2).replace(".", ",") : "",
  ].map(esc).join(";"));
  return "﻿" + [head.join(";"), ...lines].join("\r\n");
}
