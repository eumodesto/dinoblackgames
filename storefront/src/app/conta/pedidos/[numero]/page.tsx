import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, CreditCard, ExternalLink, MapPin, Truck } from "lucide-react";
import { CopyButton } from "@/components/account/CopyButton";
import { OrderActions } from "@/components/account/OrderActions";
import { StatusBadge, SupportCard, Thumb, card, eyebrow, primaryBtn } from "@/components/account/ui";
import { brl, day, when, PAYMENT_LABEL } from "@/lib/admin-format";
import { getMyOrder, requireCustomer } from "@/lib/server/customer-area";
import { getSupportSettings } from "@/lib/server/support-settings";

export const dynamic = "force-dynamic";

const STEPS = ["Pedido realizado", "Pagamento aprovado", "Em preparação", "Enviado", "Entregue"];
const STEP_OF: Record<string, number> = { pending_payment: 0, payment_failed: 0, paid: 1, preparing: 2, shipped: 3, delivered: 4, exchange_requested: 4 };
const SHIPMENT_LABEL: Record<string, string> = { pending: "Aguardando envio", ready: "Pronto para envio", shipped: "Em trânsito", delivered: "Entregue", failed: "Problema na entrega" };
const REQUEST_LABEL: Record<string, string> = { open: "Em análise", approved: "Aprovada", rejected: "Recusada", done: "Concluída" };

export default async function MyOrderPage({ params }: { params: Promise<{ numero: string }> }) {
  const { numero } = await params;
  const number = decodeURIComponent(numero).toUpperCase();
  const customer = await requireCustomer(`/conta/pedidos/${number}`);
  const [order, support] = await Promise.all([getMyOrder(customer, number), getSupportSettings()]);
  if (!order) notFound();

  const info = order.statusInfo;
  const step = STEP_OF[order.status];
  const closed = step === undefined;
  const pending = order.status === "pending_payment" || order.status === "payment_failed";
  // Passou do prazo e a rotina ainda não cancelou: não oferece pagar um pedido que vai ser cancelado.
  const expired = pending && order.expiresAt !== null && new Date(order.expiresAt).getTime() < Date.now();
  const pickup = /retir/i.test(order.shippingMethod);
  const payUrl = `/checkout/confirmacao/${encodeURIComponent(order.number)}?t=${encodeURIComponent(order.token)}`;
  const shipment = order.shipments[0] ?? null;
  const a = order.address ?? {};
  const pay = order.payment;

  return (
    <div className="space-y-6">
      <Link href="/conta/pedidos" className="inline-flex items-center gap-2 text-sm font-bold text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden /> Meus pedidos</Link>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-dino-red">Pedido</p>
          <h1 className="mt-2 font-display text-3xl font-black text-white">{order.number}</h1>
          <p className="mt-1 text-sm text-zinc-500">Feito em {when(order.placedAt)} · {brl(order.total)}</p>
        </div>
        {info && <StatusBadge label={info.label} tone={info.tone} />}
      </div>

      {/* Situação atual e próximos passos */}
      <section className={card}>
        <h2 className="text-lg font-black text-white">{info?.title ?? "Acompanhe seu pedido"}</h2>
        {info?.text && <p className="mt-1 max-w-2xl text-sm leading-6 text-zinc-400">{info.text}</p>}

        {!closed && (
          <ol className="mt-6 grid grid-cols-5 gap-1" aria-label="Etapas do pedido">
            {STEPS.map((label, i) => {
              const reached = i <= step;
              const current = i === step;
              return (
                <li key={label} className="flex flex-col items-center text-center" aria-current={current ? "step" : undefined}>
                  <div className="flex w-full items-center">
                    <span className={`h-0.5 flex-1 ${i === 0 ? "opacity-0" : reached ? "bg-dino-red" : "bg-zinc-800"}`} />
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 text-xs font-black ${reached ? "border-dino-red bg-dino-red text-white" : "border-zinc-700 text-zinc-500"} ${current ? "ring-4 ring-dino-red/20" : ""}`}>
                      {reached && !current ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                    </span>
                    <span className={`h-0.5 flex-1 ${i === STEPS.length - 1 ? "opacity-0" : i < step ? "bg-dino-red" : "bg-zinc-800"}`} />
                  </div>
                  <span className={`mt-2 text-[11px] font-bold leading-tight ${reached ? "text-white" : "text-zinc-500"}`}>{label}</span>
                </li>
              );
            })}
          </ol>
        )}

        {pending && (
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <CreditCard className="h-5 w-5 shrink-0 text-amber-400" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-white">{expired ? "Prazo de pagamento encerrado" : order.status === "payment_failed" ? "Pagamento recusado" : "Pagamento pendente"}</p>
              <p className="text-xs text-zinc-500">
                {expired
                  ? `O prazo terminou em ${when(order.expiresAt)}. O pedido será cancelado e os itens voltam ao estoque; faça um novo pedido ou fale com a loja.`
                  : order.expiresAt ? `Pague até ${when(order.expiresAt)}; depois disso o pedido é cancelado e os itens voltam ao estoque.` : "Conclua o pagamento para a loja separar seu pedido."}
              </p>
            </div>
            {expired ? (
              <Link href="/" className={`${primaryBtn} w-full sm:w-auto`}>Ir para a loja</Link>
            ) : (
              <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                {pay?.pix?.qrCode && order.status === "pending_payment" && <CopyButton value={pay.pix.qrCode} label="Copiar Pix" className="flex-1 sm:flex-none" />}
                <a href={payUrl} className={`${primaryBtn} flex-1 sm:flex-none`}>Finalizar pagamento</a>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {/* Entrega e rastreio */}
          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className={eyebrow}>Entrega</p>
              {shipment && <span className="text-xs font-bold text-zinc-400">{SHIPMENT_LABEL[shipment.status] ?? shipment.status}</span>}
            </div>
            <div className="mt-3 flex items-start gap-3">
              <Truck className="mt-0.5 h-5 w-5 shrink-0 text-zinc-500" aria-hidden />
              <div className="min-w-0">
                <p className="font-bold text-white">{[shipment?.carrier, shipment?.service].filter(Boolean).join(" · ") || order.shippingMethod}</p>
                <p className="text-xs text-zinc-500">
                  {shipment?.deliveredAt ? `${pickup ? "Retirado" : "Entregue"} em ${day(shipment.deliveredAt)}` : shipment?.shippedAt ? `Enviado em ${day(shipment.shippedAt)}` : pickup ? "Avisamos por e-mail quando o pedido estiver separado para retirada." : order.etaDays ? `Prazo estimado: ${order.etaDays} ${order.etaDays === 1 ? "dia útil" : "dias úteis"} após a postagem` : "Prazo informado no envio"}
                </p>
              </div>
            </div>

            {shipment?.trackingCode ? (
              <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Código de rastreio</p>
                <p className="mt-1 break-all font-mono text-lg font-bold text-white">{shipment.trackingCode}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {shipment.trackingUrl && (
                    <a href={shipment.trackingUrl} target="_blank" rel="noreferrer" className={`${primaryBtn} flex-1 sm:flex-none`}>
                      Rastrear entrega <ExternalLink className="h-4 w-4" aria-hidden />
                    </a>
                  )}
                  <CopyButton value={shipment.trackingCode} label="Copiar código" className="flex-1 sm:flex-none" />
                </div>
              </div>
            ) : pickup ? (
              (support.address || support.hours) && (
                <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-sm">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Onde retirar</p>
                  {support.address && <p className="mt-1 whitespace-pre-line leading-6 text-white">{support.address}</p>}
                  {support.hours && <p className="mt-1 text-zinc-400">{support.hours}</p>}
                  <p className="mt-2 text-xs text-zinc-500">Leve um documento com foto e o número do pedido.</p>
                  {support.address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(support.address)}`} target="_blank" rel="noreferrer" className="mt-3 inline-flex text-xs font-bold text-dino-red hover:underline">Abrir no mapa</a>}
                </div>
              )
            ) : (
              !closed && step < 4 && <p className="mt-4 rounded-xl border border-dashed border-zinc-700 p-4 text-sm text-zinc-500">O código de rastreio aparece aqui assim que o pedido for postado. Você também recebe por e-mail.</p>
            )}

            {shipment?.syncedAt && !shipment.deliveredAt && (
              <p className="mt-3 text-xs text-zinc-500">Status atualizado automaticamente pela transportadora · {when(shipment.syncedAt)}</p>
            )}

            {shipment && shipment.events.length > 0 && (
              <ol className="mt-5 space-y-3 border-l border-zinc-800 pl-4">
                {shipment.events.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="relative">
                    <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-dino-red" : "bg-zinc-700"}`} />
                    <p className="text-sm font-semibold text-white">{e.status}</p>
                    <p className="text-xs text-zinc-500">{[e.at ? when(e.at) : null, e.place].filter(Boolean).join(" · ")}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Itens */}
          <section className={card}>
            <p className={eyebrow}>Itens</p>
            <ul className="mt-3 divide-y divide-zinc-800">
              {order.items.map((it, i) => {
                const opts = Object.entries(it.options ?? {}).map(([k, v]) => `${k}: ${v}`);
                const addons = (it.addons ?? []).map((x) => `${x.option}: ${x.label}`);
                const name = it.slug ? <Link href={`/produto/${it.slug}`} className="font-semibold text-white hover:text-dino-red">{it.name}</Link> : <span className="font-semibold text-white">{it.name}</span>;
                return (
                  <li key={i} className="flex items-center gap-3 py-3">
                    <Thumb src={it.image} alt="" size={56} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{name}</p>
                      {(() => {
                        const detail = [it.condition === "usado" ? "Usado" : it.condition === "seminovo" ? "Seminovo" : null, ...opts, ...addons].filter(Boolean).join(" · ");
                        return detail ? <p className="text-xs text-zinc-500">{detail}</p> : null;
                      })()}
                    </div>
                    <div className="text-right text-sm">
                      <p className="font-mono font-bold text-white">{brl(it.unitPrice * it.qty)}</p>
                      <p className="text-xs text-zinc-500">{it.qty} × {brl(it.unitPrice)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <dl className="mt-3 space-y-1.5 border-t border-zinc-800 pt-3 text-sm">
              <div className="flex justify-between text-zinc-400"><dt>Subtotal</dt><dd className="font-mono">{brl(order.subtotal)}</dd></div>
              {order.discount > 0 && <div className="flex justify-between text-emerald-400"><dt>Desconto</dt><dd className="font-mono">− {brl(order.discount)}</dd></div>}
              <div className="flex justify-between text-zinc-400"><dt>Frete</dt><dd className="font-mono">{order.shipping > 0 ? brl(order.shipping) : "Grátis"}</dd></div>
              <div className="flex justify-between pt-1 text-base font-black text-white"><dt>Total</dt><dd className="font-mono">{brl(order.total)}</dd></div>
            </dl>
          </section>

          {/* Histórico */}
          <section className={card}>
            <p className={eyebrow}>Histórico</p>
            <ol className="mt-4 space-y-3 border-l border-zinc-800 pl-4">
              {[...order.timeline].reverse().map((t, i) => (
                <li key={`${t.at}-${i}`} className="relative">
                  <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-dino-red" : "bg-zinc-700"}`} />
                  <p className="text-sm font-semibold text-white">{t.label}</p>
                  <p className="text-xs text-zinc-500">{when(t.at)}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <SupportCard support={support} order={order.number} compact />

          <section className={card}>
            <p className={eyebrow}>{pickup ? "Dados do comprador" : "Endereço de entrega"}</p>
            <div className="mt-3 flex gap-3 text-sm text-zinc-300">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
              <p className="leading-6">
                {a.recipient && <><strong className="text-white">{a.recipient}</strong><br /></>}
                {[a.street, a.number].filter(Boolean).join(", ")}{a.complement ? ` – ${a.complement}` : ""}<br />
                {[a.district, a.city && a.state ? `${a.city}/${a.state}` : a.city].filter(Boolean).join(" · ")}<br />
                {a.cep && <>CEP {a.cep}</>}
              </p>
            </div>
          </section>

          <section className={card}>
            <p className={eyebrow}>Pagamento</p>
            <p className="mt-3 font-bold text-white">{pay ? PAYMENT_LABEL[pay.method] ?? pay.method : "Ainda não escolhido"}</p>
            {pay && <p className="text-xs text-zinc-500">{pay.method === "credit_card" && pay.installments > 1 ? `${pay.installments}x · ` : ""}{pay.status === "paid" ? "Aprovado" : pay.status === "failed" ? "Recusado" : pay.status === "refunded" ? "Estornado" : pay.status === "expired" ? "Expirado" : "Aguardando"}</p>}
          </section>

          {(order.policy.actions.length > 0 || order.policy.note || order.requests.length > 0) && (
            <section className={card}>
              <p className={eyebrow}>Cancelamento, troca e devolução</p>
              <div className="mt-3">
                <OrderActions number={order.number} actions={order.policy.actions} note={order.policy.note} />
              </div>
              {order.requests.length > 0 && (
                <ul className="mt-4 space-y-2 border-t border-zinc-800 pt-4">
                  {order.requests.map((r, i) => (
                    <li key={i} className="text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{r.kind === "exchange" ? "Troca" : "Cancelamento/estorno"}</span>
                        <span className={`text-xs font-bold ${r.status === "open" ? "text-amber-400" : r.status === "rejected" ? "text-red-400" : "text-emerald-400"}`}>{REQUEST_LABEL[r.status] ?? r.status}</span>
                      </div>
                      <p className="text-xs text-zinc-500">{day(r.createdAt)} · {r.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/conta/suporte#politica" className="mt-3 inline-block text-xs font-bold text-zinc-500 hover:text-white">Como funciona a política →</Link>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
