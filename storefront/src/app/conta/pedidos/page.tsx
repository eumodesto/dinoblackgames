import Link from "next/link";
import { ACTIVE_STATUSES, CLOSED_STATUSES, DONE_STATUSES, PageHead, StatusBadge, Thumb, card, primaryBtn } from "@/components/account/ui";
import { brl, day, PAYMENT_LABEL } from "@/lib/admin-format";
import { listMyOrders, requireCustomer, trackingUrl } from "@/lib/server/customer-area";

export const dynamic = "force-dynamic";

const FILTERS = [
  { id: "", label: "Todos", match: () => true },
  { id: "andamento", label: "Em andamento", match: (s: string) => ACTIVE_STATUSES.includes(s) },
  { id: "entregues", label: "Entregues", match: (s: string) => DONE_STATUSES.includes(s) },
  { id: "cancelados", label: "Cancelados", match: (s: string) => CLOSED_STATUSES.includes(s) },
] as const;

export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const customer = await requireCustomer("/conta/pedidos");
  const { f = "" } = await searchParams;
  const filter = FILTERS.find((x) => x.id === f) ?? FILTERS[0];
  const all = await listMyOrders(customer, 200);
  const orders = all.filter((o) => filter.match(o.status));

  return (
    <div className="space-y-6">
      <PageHead kicker="Área do cliente" title="Meus pedidos" text={`${all.length} ${all.length === 1 ? "pedido" : "pedidos"} na sua conta, do mais recente ao mais antigo.`} />

      <nav className="gd-tabs" aria-label="Filtrar pedidos">
        {FILTERS.map((x) => {
          const count = all.filter((o) => x.match(o.status)).length;
          return (
            <Link key={x.id} href={x.id ? `/conta/pedidos?f=${x.id}` : "/conta/pedidos"} aria-current={x.id === filter.id ? "page" : undefined} scroll={false}>
              {x.label}{count > 0 ? ` (${count})` : ""}
            </Link>
          );
        })}
      </nav>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-700 p-12 text-center">
          <p className="font-display text-xl font-black text-white">{all.length === 0 ? "Nenhum pedido ainda" : "Nenhum pedido neste filtro"}</p>
          <p className="mt-2 text-sm text-zinc-500">{all.length === 0 ? "Suas compras aparecem aqui assim que forem feitas." : "Escolha outro filtro para ver os demais pedidos."}</p>
          {all.length === 0 && <Link href="/" className={`${primaryBtn} mt-5`}>Ir para a loja</Link>}
        </div>
      ) : (
        <ul className="space-y-3">
          {orders.map((o) => {
            const pay = (o.status === "pending_payment" || o.status === "payment_failed") && !o.paymentExpired;
            const track = o.status === "shipped" ? trackingUrl(o.trackingCode) : null;
            return (
              <li key={o.number} className={`${card} flex flex-wrap items-center gap-4`}>
                <Thumb src={o.firstItem?.image} alt="" size={64} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/conta/pedidos/${o.number}`} className="font-bold text-white hover:text-dino-red">{o.number}</Link>
                    <StatusBadge label={o.statusLabel} tone={o.tone} />
                  </div>
                  <p className="mt-1 truncate text-sm text-zinc-300">{o.firstItem?.name ?? "Pedido"}{o.itemCount > 1 ? ` e mais ${o.itemCount - 1} ${o.itemCount - 1 === 1 ? "item" : "itens"}` : ""}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">{day(o.placedAt)} · {brl(o.total)}{o.paymentMethod ? ` · ${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}` : ""}</p>
                </div>
                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                  {pay && <Link href={`/conta/pedidos/${o.number}`} className={`${primaryBtn} flex-1 sm:flex-none`}>Finalizar pagamento</Link>}
                  {track && <a href={track} target="_blank" rel="noreferrer" className={`${primaryBtn} flex-1 sm:flex-none`}>Rastrear</a>}
                  <Link href={`/conta/pedidos/${o.number}`} className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-zinc-700 px-4 text-sm font-bold text-zinc-300 hover:text-white sm:flex-none">Detalhes</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
