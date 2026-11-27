import Link from "next/link";
import { ArrowRight, CreditCard, PackageCheck, Truck } from "lucide-react";
import { ACTIVE_STATUSES, PAID_STATUSES, PageHead, StatusBadge, SupportCard, Thumb, card, eyebrow, ghostBtn, primaryBtn } from "@/components/account/ui";
import { brl, day } from "@/lib/admin-format";
import { listMyOrders, requireCustomer, trackingUrl } from "@/lib/server/customer-area";
import { getSupportSettings } from "@/lib/server/support-settings";

export const dynamic = "force-dynamic";

export default async function AccountHome() {
  const customer = await requireCustomer("/conta");
  const [orders, support] = await Promise.all([listMyOrders(customer), getSupportSettings()]);
  const first = (customer.name || customer.email).split(/[\s@]/)[0];

  const active = orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const spent = orders.filter((o) => PAID_STATUSES.includes(o.status)).reduce((sum, o) => sum + o.total, 0);
  const toPay = active.filter((o) => (o.status === "pending_payment" || o.status === "payment_failed") && !o.paymentExpired);
  const onTheWay = active.filter((o) => o.status === "shipped");

  return (
    <div className="space-y-6">
      <PageHead kicker="Área do cliente" title={`Olá, ${first}`} text="Acompanhe seus pedidos, finalize pagamentos, rastreie entregas e fale com a loja." />

      {!customer.confirmed && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-300">
          Confirme seu e-mail pelo link que enviamos no cadastro. Depois disso, as compras feitas sem login com <strong>{customer.email}</strong> também aparecem aqui.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className={card}><p className={eyebrow}>Pedidos</p><p className="mt-2 font-display text-3xl font-black text-white">{orders.length}</p></div>
        <div className={card}><p className={eyebrow}>Em andamento</p><p className="mt-2 font-display text-3xl font-black text-white">{active.length}</p></div>
        <div className={card}><p className={eyebrow}>Total comprado</p><p className="mt-2 font-display text-3xl font-black text-white">{brl(spent)}</p></div>
      </div>

      {(toPay.length > 0 || onTheWay.length > 0) && (
        <section className={card}>
          <p className={eyebrow}>Precisa da sua atenção</p>
          <ul className="mt-4 space-y-3">
            {toPay.map((o) => (
              <li key={o.number} className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                <CreditCard className="h-5 w-5 shrink-0 text-amber-400" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-white">{o.number} · {brl(o.total)}</p>
                  <p className="text-xs text-zinc-500">{o.status === "payment_failed" ? "O pagamento foi recusado. Tente de novo com outra forma de pagamento." : "Pagamento ainda não confirmado. O pedido é cancelado se não for pago no prazo."}</p>
                </div>
                <Link href={`/conta/pedidos/${o.number}`} className={primaryBtn}>Finalizar pagamento</Link>
              </li>
            ))}
            {onTheWay.map((o) => {
              const url = trackingUrl(o.trackingCode);
              return (
                <li key={o.number} className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3">
                  <Truck className="h-5 w-5 shrink-0 text-sky-300" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-white">{o.number} está a caminho</p>
                    <p className="text-xs text-zinc-500">{o.trackingCode ? <>Rastreio <span className="font-mono text-zinc-300">{o.trackingCode}</span></> : "O código de rastreio aparece aqui assim que a transportadora registrar o envio."}</p>
                  </div>
                  {url ? <a href={url} target="_blank" rel="noreferrer" className={primaryBtn}>Rastrear entrega</a> : <Link href={`/conta/pedidos/${o.number}`} className={ghostBtn}>Ver pedido</Link>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className={card}>
          <div className="flex items-center justify-between gap-3">
            <p className={eyebrow}>Pedidos recentes</p>
            {orders.length > 0 && <Link href="/conta/pedidos" className="text-xs font-bold text-zinc-400 hover:text-white">Ver todos →</Link>}
          </div>
          {orders.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-zinc-700 p-8 text-center">
              <PackageCheck className="mx-auto h-8 w-8 text-zinc-500" aria-hidden />
              <p className="mt-3 font-bold text-white">Você ainda não fez nenhum pedido</p>
              <p className="mt-1 text-sm text-zinc-500">Quando comprar, o pedido aparece aqui com pagamento, envio e rastreio.</p>
              <Link href="/" className={`${primaryBtn} mt-5`}>Ir para a loja</Link>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-zinc-800">
              {orders.slice(0, 5).map((o) => (
                <li key={o.number}>
                  <Link href={`/conta/pedidos/${o.number}`} className="group flex items-center gap-3 py-3">
                    <Thumb src={o.firstItem?.image} alt="" size={48} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-white group-hover:text-dino-red">{o.firstItem?.name ?? o.number}{o.itemCount > 1 ? ` + ${o.itemCount - 1}` : ""}</p>
                      <p className="text-xs text-zinc-500">{o.number} · {day(o.placedAt)} · {brl(o.total)}</p>
                    </div>
                    <StatusBadge label={o.statusLabel} tone={o.tone} />
                    <ArrowRight className="hidden h-4 w-4 text-zinc-500 sm:block" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <SupportCard support={support} compact />
      </div>
    </div>
  );
}
