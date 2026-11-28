import "server-only";
import { getSql } from "./sql";
import { extendedStatusesSupported } from "./status-support";
import type { Range } from "./analytics";
import { getReminderStats, type ReminderStats } from "./email-tracking";
import { isLegacySql } from "@/lib/legacy-orders";

/** Indicadores do período escolhido, com o período anterior de mesma duração para comparar. */
export type PeriodKpis = {
  revenue: number;
  orders: number;
  paidOrders: number;
  /** Receita ÷ pedidos pagos. Nulo sem venda no período. */
  avgTicket: number | null;
  sessions: number;
  /** Pedidos pagos feitos no site novo ÷ sessões (importados do site antigo ficam de fora). Nulo sem sessão no período. */
  conversion: number | null;
};

/** Vendas do site antigo (pedidos importados): total geral e por mês. */
export type LegacySales = {
  orders: number;
  revenue: number;
  avgTicket: number | null;
  customers: number;
  firstAt: string | null;
  lastAt: string | null;
  /** Do mais antigo ao mais recente: "AAAA-MM". */
  months: { month: string; orders: number; revenue: number }[];
};

export type Kpi = { label: string; value: number | null; previous: number | null; kind: "money" | "int" | "percent" };

export type ActionItem = {
  id: string;
  title: string;
  count: number;
  detail: string;
  href: string;
  tone: "danger" | "warn" | "info";
};

export type StockHealth = {
  visibleProducts: number;
  /** Produtos visíveis na loja sem nenhuma unidade disponível. */
  visibleOutOfStock: number;
  /** Produtos publicados mas ocultos (a importação oculta o que está sem estoque). */
  hiddenProducts: number;
  hiddenOutOfStock: number;
};

export type UnsoldView = { slug: string; name: string; views: number };

export type DashboardInsights = {
  range: Range;
  kpis: Kpi[];
  /** Poucas sessões: percentuais do funil e conversão ainda não dizem nada. */
  smallSample: boolean;
  actions: ActionItem[];
  stock: StockHealth;
  viewedNotSold: UnsoldView[];
  /** Lembrete de pagamento pendente: envios, cliques e compras depois do e-mail. */
  reminders: ReminderStats;
  legacy: LegacySales;
};

/** Abaixo disto, conversão e funil são ruído estatístico: o painel avisa em vez de sugerir tendência. */
export const MIN_SESSIONS = 100;

const pct = (a: number, b: number) => (b > 0 ? a / b : null);

async function periodKpis(from: Date, to: Date): Promise<PeriodKpis> {
  const sql = await getSql();
  const [o] = await sql.query<{ orders: number; paid: number; site_paid: number; revenue: string | number }>(
    `select count(*) filter (where placed_at >= $1::timestamptz and placed_at < $2::timestamptz)::int as orders,
            count(*) filter (where paid_at >= $1::timestamptz and paid_at < $2::timestamptz and status <> 'cancelled')::int as paid,
            count(*) filter (where paid_at >= $1::timestamptz and paid_at < $2::timestamptz and status <> 'cancelled' and not ${isLegacySql()})::int as site_paid,
            coalesce(sum(total) filter (where paid_at >= $1::timestamptz and paid_at < $2::timestamptz and status <> 'cancelled'), 0) as revenue
     from orders o`,
    [from.toISOString(), to.toISOString()],
  );
  const [s] = await sql.query<{ sessions: number }>(
    `select count(distinct session_id)::int as sessions from analytics_events
     where event = 'page_view' and created_at >= $1::timestamptz and created_at < $2::timestamptz`,
    [from.toISOString(), to.toISOString()],
  );
  const revenue = Number(o?.revenue ?? 0);
  const paidOrders = o?.paid ?? 0;
  const sessions = s?.sessions ?? 0;
  return {
    revenue,
    orders: o?.orders ?? 0,
    paidOrders,
    avgTicket: paidOrders > 0 ? revenue / paidOrders : null,
    sessions,
    conversion: pct(o?.site_paid ?? 0, sessions),
  };
}

async function legacySales(): Promise<LegacySales> {
  const sql = await getSql();
  const [[t], months] = await Promise.all([
    sql.query<{ orders: number; revenue: string | number; customers: number; first_at: string | null; last_at: string | null }>(
      `select count(*)::int as orders, coalesce(sum(total), 0) as revenue,
              count(distinct lower(coalesce(customer_email, guest_email)))::int as customers,
              min(paid_at) as first_at, max(paid_at) as last_at
         from orders o where ${isLegacySql()} and status <> 'cancelled'`,
    ),
    sql.query<{ month: string; orders: number; revenue: string | number }>(
      `select to_char(date_trunc('month', paid_at at time zone 'America/Sao_Paulo'), 'YYYY-MM') as month,
              count(*)::int as orders, coalesce(sum(total), 0) as revenue
         from orders o where ${isLegacySql()} and status <> 'cancelled' and paid_at is not null
        group by 1 order by 1`,
    ),
  ]);
  const orders = t?.orders ?? 0;
  const revenue = Number(t?.revenue ?? 0);
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
  return {
    orders,
    revenue,
    avgTicket: orders > 0 ? revenue / orders : null,
    customers: t?.customers ?? 0,
    firstAt: iso(t?.first_at),
    lastAt: iso(t?.last_at),
    months: months.map((m) => ({ month: m.month, orders: m.orders, revenue: Number(m.revenue) })),
  };
}

async function actionItems(): Promise<ActionItem[]> {
  const sql = await getSql();

  // Pagos que ainda não saíram: pago/preparando sem envio despachado. Mostra há quanto tempo o mais antigo espera.
  const [toShip] = await sql.query<{ n: number; oldest_hours: string | number | null }>(
    `select count(*)::int as n, round(extract(epoch from (now() - min(o.paid_at))) / 3600)::int as oldest_hours
     from orders o
     where o.status in ('paid', 'preparing')
       and not exists (select 1 from shipments s where s.order_id = o.id and s.status in ('shipped', 'delivered'))`,
  );

  // Pix gerado e ainda não pago, vencendo nas próximas 2 horas: dá para recuperar com um aviso ao cliente.
  const [pixExpiring] = await sql.query<{ n: number }>(
    `select count(*)::int as n from payments p
     join orders o on o.id = p.order_id
     where p.method = 'pix' and p.status = 'pending' and o.status::text = 'pending_payment'
       and p.pix_expires_at > now() and p.pix_expires_at <= now() + interval '2 hours'`,
  );

  // Recusados ou expirados nas últimas 24 horas, em pedidos que ainda não foram pagos nem cancelados.
  const [failed] = await sql.query<{ n: number }>(
    `select count(distinct p.order_id)::int as n from payments p
     join orders o on o.id = p.order_id
     where p.status in ('failed', 'expired') and p.created_at >= now() - interval '24 hours'
       and o.status::text in ('pending_payment', 'payment_failed')`,
  );

  // Enviado sem código de rastreio: o cliente não consegue acompanhar.
  const [noTracking] = await sql.query<{ n: number }>(
    `select count(*)::int as n from orders o
     where o.status = 'shipped'
       and not exists (select 1 from shipments s where s.order_id = o.id and coalesce(s.tracking_code, '') <> '')`,
  );

  const extended = await extendedStatusesSupported();
  const hours = Number(toShip?.oldest_hours ?? 0);
  const waiting = hours >= 48 ? `o mais antigo espera há ${Math.floor(hours / 24)} dias` : hours >= 1 ? `o mais antigo espera há ${hours} h` : "recém-pagos";

  return [
    { id: "ship", title: "Pagos aguardando envio", count: toShip?.n ?? 0, detail: (toShip?.n ?? 0) > 0 ? waiting : "Nada pendente", href: "/admin/pedidos?status=paid", tone: hours >= 48 ? "danger" : "warn" },
    { id: "pix", title: "Pix vencendo em 2 h", count: pixExpiring?.n ?? 0, detail: (pixExpiring?.n ?? 0) > 0 ? "chame o cliente antes de expirar" : "Nenhum prestes a expirar", href: "/admin/pedidos?status=pending_payment", tone: "warn" },
    { id: "failed", title: "Pagamentos recusados (24 h)", count: failed?.n ?? 0, detail: (failed?.n ?? 0) > 0 ? "pedidos ainda abertos" : "Nenhum recusado", href: `/admin/pedidos?status=${extended ? "payment_failed" : "pending_payment"}`, tone: "danger" },
    { id: "tracking", title: "Enviados sem rastreio", count: noTracking?.n ?? 0, detail: (noTracking?.n ?? 0) > 0 ? "cliente sem como acompanhar" : "Todos com código", href: "/admin/pedidos?status=shipped", tone: "info" },
  ];
}

async function stockHealth(): Promise<StockHealth> {
  const sql = await getSql();
  const [row] = await sql.query<{ vis: number; vis_out: number; hid: number; hid_out: number }>(
    `with st as (
       select p.id, p.visibility,
              coalesce(sum(il.on_hand - il.reserved), 0) as available
       from products p
       left join product_variants v on v.product_id = p.id and v.is_active
       left join inventory_levels il on il.variant_id = v.id
       where p.status = 'published'
       group by p.id, p.visibility
     )
     select count(*) filter (where visibility <> 'hidden')::int as vis,
            count(*) filter (where visibility <> 'hidden' and available <= 0)::int as vis_out,
            count(*) filter (where visibility = 'hidden')::int as hid,
            count(*) filter (where visibility = 'hidden' and available <= 0)::int as hid_out
     from st`,
  );
  return {
    visibleProducts: row?.vis ?? 0,
    visibleOutOfStock: row?.vis_out ?? 0,
    hiddenProducts: row?.hid ?? 0,
    hiddenOutOfStock: row?.hid_out ?? 0,
  };
}

/** Produtos mais visitados no período que não venderam nenhuma unidade: preço, foto ou descrição a revisar. */
async function viewedNotSold(range: Range): Promise<UnsoldView[]> {
  const sql = await getSql();
  const rows = await sql.query<{ slug: string; name: string; views: number }>(
    `select p.slug, p.name, v.views::int as views
     from (
       select product_slug, count(*) as views from analytics_events
       where event = 'product_view' and product_slug is not null
         and created_at >= $1::timestamptz and created_at < $2::timestamptz
       group by product_slug
     ) v
     join products p on p.slug = v.product_slug
     where not exists (
       select 1 from order_items oi join orders o on o.id = oi.order_id
       where oi.product_id = p.id and o.paid_at >= $1::timestamptz and o.paid_at < $2::timestamptz and o.status <> 'cancelled'
     )
     order by v.views desc, p.name
     limit 5`,
    [range.from.toISOString(), range.to.toISOString()],
  );
  return rows;
}

export async function getDashboardInsights(range: Range): Promise<DashboardInsights> {
  const span = range.to.getTime() - range.from.getTime();
  const prevFrom = new Date(range.from.getTime() - span);
  const [cur, prev, actions, stock, unsold, reminders, legacy] = await Promise.all([
    periodKpis(range.from, range.to),
    periodKpis(prevFrom, range.from),
    actionItems(),
    stockHealth(),
    viewedNotSold(range),
    getReminderStats(range.from, range.to).catch((): ReminderStats => ({ sent: 0, failed: 0, clickedOrders: 0, clicks: 0, paidAfter: 0, paidAfterClick: 0, revenueAfter: 0, revenueAfterClick: 0 })),
    legacySales(),
  ]);

  const kpis: Kpi[] = [
    { label: "Receita", value: cur.revenue, previous: prev.revenue, kind: "money" },
    { label: "Pedidos pagos", value: cur.paidOrders, previous: prev.paidOrders, kind: "int" },
    { label: "Ticket médio", value: cur.avgTicket, previous: prev.avgTicket, kind: "money" },
    { label: "Sessões", value: cur.sessions, previous: prev.sessions, kind: "int" },
    { label: "Conversão", value: cur.conversion, previous: prev.conversion, kind: "percent" },
  ];

  return { range, kpis, smallSample: cur.sessions < MIN_SESSIONS, actions, stock, viewedNotSold: unsold, reminders, legacy };
}
