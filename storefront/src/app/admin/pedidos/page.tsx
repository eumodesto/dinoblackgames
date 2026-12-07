import { ORDER_TABS, getOrderTabCounts, getOrders, isOrderTab, type OrderTab } from "@/lib/server/catalog";
import { Ban, CircleCheckBig, Clock, Inbox, PackageCheck, RotateCcw, Truck } from "lucide-react";
import { ViewTabs, type ViewTab } from "@/components/admin/ViewTabs";
import Link from "next/link";
import { OrdersFilters } from "@/components/admin/OrdersFilters";
import { EXTENDED_STATUSES } from "@/lib/order-status";
import { CUSTOM_STATUS_TEMPLATE, SYSTEM_EMAIL_TEMPLATE, resolveStatus, statusChoices, type StatusDef } from "@/lib/order-status-config";
import { customStatusSupported, extendedStatusesSupported } from "@/lib/server/status-support";
import { getStatusConfig } from "@/lib/server/order-status-config";
import { getEmailTemplates } from "@/lib/server/email";
import type { QuickChoice } from "@/components/admin/OrderQuickStatus";
import { OrdersTable, type OrderRowView } from "@/components/admin/OrdersTable";

const PAYMENT_OPTIONS = [
  { value: "", label: "Todos os pagamentos" },
  { value: "pending", label: "Pendente" },
  { value: "authorized", label: "Autorizado" },
  { value: "paid", label: "Pago" },
  { value: "failed", label: "Falhou" },
  { value: "refunded", label: "Reembolsado" },
];

const PAGE_SIZES = [10, 25, 50, 100];

const TABS: (Omit<ViewTab, "key" | "count"> & { key: OrderTab | "" })[] = [
  { key: "", label: "Todos", icon: Inbox },
  { key: "pagamento", label: "Aguardando pagamento", icon: Clock },
  { key: "enviar", label: "Para enviar", icon: PackageCheck },
  { key: "enviados", label: "Enviados", icon: Truck },
  { key: "entregues", label: "Entregues", icon: CircleCheckBig },
  { key: "trocas", label: "Trocas e devoluções", icon: RotateCcw },
  { key: "cancelados", label: "Cancelados", icon: Ban },
];

const ORIGIN_OPTIONS = [
  { value: "", label: "Todas as origens" },
  { value: "site", label: "Site novo" },
  { value: "antigo", label: "Site antigo (importados)" },
];

// Lê o catálogo do banco em tempo de execução. Sem isto o Next tenta pré-renderizar a página
// durante `next build`, quando não há banco (a Vercel não tem DATABASE_URL no build).
export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function valueOf(params: SearchParams, key: string) {
  const value = params[key];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function pageUrl(params: SearchParams, page: number) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && value) next.set(key, value);
  }
  next.set("page", String(page));
  return `/admin/pedidos?${next.toString()}`;
}


async function statusFilter(value: string) {
  if (!value) return "";
  return (EXTENDED_STATUSES as readonly string[]).includes(value) && !(await extendedStatusesSupported()) ? "" : value;
}

/** Status escolhido avisa o cliente por e-mail? (template do sistema ligado, ou personalizado com aviso). */
function sendsEmail(def: StatusDef, enabled: Record<string, boolean>) {
  if (!def.system) return def.notifyEmail && enabled[CUSTOM_STATUS_TEMPLATE] !== false;
  const key = SYSTEM_EMAIL_TEMPLATE[def.base];
  return Boolean(key && enabled[key] !== false);
}

export default async function AdminOrdersPage({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const params = (await searchParams) ?? {};
  const page = Math.max(Number(valueOf(params, "page")) || 1, 1);
  // Pedidos por página (escolhido nos filtros): só valores da lista, para a URL não pedir páginas enormes.
  const limit = PAGE_SIZES.includes(Number(valueOf(params, "limit"))) ? Number(valueOf(params, "limit")) : 25;
  const tabParam = valueOf(params, "aba");
  const tab = isOrderTab(tabParam) ? tabParam : "";
  const [orders, counts] = await Promise.all([getOrders({
    ...(tab ? { statuses: ORDER_TABS[tab], withOpenRequests: tab === "trocas" } : {}),
    query: valueOf(params, "q") || undefined,
    status: (await statusFilter(valueOf(params, "status"))) || undefined,
    paymentStatus: valueOf(params, "payment") || undefined,
    carrier: valueOf(params, "carrier") || undefined,
    from: valueOf(params, "from") || undefined,
    to: valueOf(params, "to") || undefined,
    origin: valueOf(params, "origem") || undefined,
    limit,
    offset: (page - 1) * limit,
  }), getOrderTabCounts()]);
  const hasNext = orders.length === limit;
  const [extended, customSupported, config, templates] = await Promise.all([extendedStatusesSupported(), customStatusSupported(), getStatusConfig(), getEmailTemplates()]);
  const enabled = Object.fromEntries(Object.entries(templates).map(([k, t]) => [k, t.enabled]));
  const filterStatuses = config.statuses.filter((d) => (d.system ? extended || !(EXTENDED_STATUSES as readonly string[]).includes(d.code) : customSupported && d.active));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-black text-white">Pedidos</h1>
        <p className="mt-1 text-sm text-zinc-500">Página {page} · {orders.length} {orders.length === 1 ? "pedido" : "pedidos"} · {limit} por página</p>
      </div>

      <ViewTabs label="Visões dos pedidos" basePath="/admin/pedidos" params={params} current={tab}
        tabs={TABS.map((t) => ({ ...t, count: counts[t.key || "todos"] }))} />

      <OrdersFilters
        initial={{ q: valueOf(params, "q"), status: valueOf(params, "status"), payment: valueOf(params, "payment"), carrier: valueOf(params, "carrier"), from: valueOf(params, "from"), to: valueOf(params, "to"), origem: valueOf(params, "origem"), limit: limit === 25 ? "" : String(limit) }}
        pageSizes={PAGE_SIZES}
        originOptions={ORIGIN_OPTIONS}
        statusOptions={[{ value: "", label: "Todos os status" }, ...filterStatuses.map((d) => ({ value: d.code, label: d.system ? d.label : `${d.label} (personalizado)` }))]}
        paymentOptions={PAYMENT_OPTIONS}
      />

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-700 p-12 text-center">
          <p className="font-display text-xl font-black text-white">{counts.todos ? "Nenhum pedido nesta visão" : "Nenhum pedido ainda"}</p>
          <p className="mt-2 text-sm text-zinc-500">{counts.todos ? "Troque de aba ou ajuste a busca e os filtros." : "Os pedidos aparecerão aqui conforme os clientes comprarem na loja."}</p>
        </div>
      ) : (
        <OrdersTable rows={orders.map((o): OrderRowView => {
          const def = resolveStatus(config, o.status, o.customStatus);
          const choices: QuickChoice[] = statusChoices(config, o.status, o.customStatus, { extended, customSupported })
            .map((c) => ({ code: c.code, label: c.label, tone: c.tone, base: c.base, custom: !c.system, email: sendsEmail(c, enabled) }));
          return { id: o.id, number: o.number, customerName: o.customerName, customerEmail: o.customerEmail, total: o.total, itemCount: o.itemCount, images: o.images, placedAt: o.placedAt, status: { label: def.label, tone: def.tone }, choices };
        })} />
      )}

      {(page > 1 || hasNext) && (
        <div className="flex items-center justify-between">
          {page > 1 ? <Link href={pageUrl(params, page - 1)} className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-300 hover:text-white">← Anterior</Link> : <span />}
          {hasNext ? <Link href={pageUrl(params, page + 1)} className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-300 hover:text-white">Próxima →</Link> : <span />}
        </div>
      )}
    </div>
  );
}
