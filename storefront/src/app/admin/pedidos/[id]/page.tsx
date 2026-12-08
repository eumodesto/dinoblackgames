/* eslint-disable @next/next/no-img-element -- miniaturas do painel, vindas do Supabase e de links externos */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminOrderDetail } from "@/lib/server/catalog";
import { maskDocument } from "@/lib/document";
import { getTrackingSyncInfo } from "@/lib/server/shipment-tracking";
import { OrderStatusActions } from "@/components/admin/OrderStatusActions";
import { ShipmentActions } from "@/components/admin/ShipmentActions";
import { OrderEmailResend, type EmailOption } from "@/components/admin/OrderEmailResend";
import { listOrderRequests } from "@/lib/server/order-requests";
import { customStatusSupported, extendedStatusesSupported } from "@/lib/server/status-support";
import { getStatusConfig } from "@/lib/server/order-status-config";
import { getEmailTemplates } from "@/lib/server/email";
import { customerIdForOrder, orderCountsFor } from "@/lib/server/customers";
import { CUSTOM_STATUS_TEMPLATE, SYSTEM_EMAIL_TEMPLATE, resolveStatus, statusChoices, statusEmailTemplate } from "@/lib/order-status-config";
import { TONE_CLASS } from "@/lib/order-status";
import { EMAIL_TEMPLATES } from "@/lib/email-templates";
import { brl, paymentLabel, when, whatsappUrl } from "@/lib/admin-format";

export const dynamic = "force-dynamic";

const PAYMENT_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Pendente", cls: "text-amber-400" }, authorized: { label: "Autorizado", cls: "text-sky-400" }, paid: { label: "Pago", cls: "text-emerald-400" },
  failed: { label: "Recusado", cls: "text-red-400" }, expired: { label: "Expirado", cls: "text-zinc-400" }, refunded: { label: "Estornado", cls: "text-zinc-300" },
};
const SHIPMENT_STATUS: Record<string, string> = { pending: "Aguardando", ready: "Pronto para envio", shipped: "Enviado", delivered: "Entregue", failed: "Problema na entrega" };
/** E-mails do pedido que podem ser reenviados à mão (o do status atual vem primeiro, à parte). */
const RESEND_KEYS = ["order_created", "order_paid", "payment_pending_reminder", "payment_failed", "order_preparing", "order_shipped", "order_delivered", "order_cancelled", "exchange_requested", "order_refunded"];

type Item = Record<string, unknown> & { snapshot?: { name?: string; image?: string | null; sku?: string; options?: Record<string, string>; addons?: { option: string; label: string; price: number }[]; condition?: string; grade?: string } | null };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-4"><dt className="shrink-0 text-zinc-500">{label}</dt><dd className="min-w-0 text-right text-zinc-200">{children}</dd></div>;
}

const card = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5";

export default async function AdminOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, trackingSync] = await Promise.all([getAdminOrderDetail(id), getTrackingSyncInfo(id)]);
  if (!detail) notFound();
  const o = detail.order;
  const address = (o.shipping_address ?? {}) as Record<string, string | undefined>;
  const status = String(o.status ?? "");
  const email = String(o.customer_email ?? o.guest_email ?? "");
  const [extended, requests, customSupported, config, templates, customerId] = await Promise.all([
    extendedStatusesSupported(), listOrderRequests(id), customStatusSupported(), getStatusConfig(), getEmailTemplates(), customerIdForOrder(o),
  ]);
  const counts = await orderCountsFor(customerId, email);
  const custom = typeof o.custom_status === "string" ? o.custom_status : null;
  const current = resolveStatus(config, status, custom);
  const choices = statusChoices(config, status, custom, { extended, customSupported }).map((c) => {
    const key = c.system ? SYSTEM_EMAIL_TEMPLATE[c.base] : c.notifyEmail ? CUSTOM_STATUS_TEMPLATE : undefined;
    return { code: c.code, label: c.label, tone: c.tone, base: c.base, custom: !c.system, email: Boolean(key && templates[key]?.enabled !== false) };
  });

  const off = (key: string) => (templates[key]?.enabled === false ? " (desativado)" : "");
  const currentMail = statusEmailTemplate(config, status, custom);
  const emailOptions: EmailOption[] = [
    ...(currentMail ? [{ value: "status_current", label: `Status atual: ${currentMail.label}${off(currentMail.template)}` }] : []),
    ...RESEND_KEYS.map((key) => ({ value: key, label: `${EMAIL_TEMPLATES.find((t) => t.key === key)?.label ?? key}${off(key)}` })),
  ];

  const payment = detail.payments[0];
  const paidPayment = detail.payments.find((p) => p.status === "paid") ?? payment;
  const shipment = detail.shipments[0];
  const wa = whatsappUrl(String(o.customer_phone ?? address.phone ?? ""));
  const clientUrl = o.public_token ? `/checkout/confirmacao/${encodeURIComponent(String(o.number))}?t=${encodeURIComponent(String(o.public_token))}` : null;
  const itemCount = detail.items.reduce((n, i) => n + Number(i.quantity ?? 0), 0);

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/pedidos" className="text-sm font-semibold text-zinc-500 hover:text-white">← Voltar para pedidos</Link>
          <h1 className="mt-3 font-display text-3xl font-black text-white">Pedido #{String(o.number)}</h1>
          <p className="mt-1 text-sm text-zinc-500">Feito em {when(String(o.placed_at))} · {itemCount} {itemCount === 1 ? "item" : "itens"} · {brl(Number(o.total))}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-3 py-1.5 text-xs font-bold ${TONE_CLASS[current.tone]}`}>{current.label}</span>
          <a href={`/admin/pedidos/${id}/recibo`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-700 px-3 text-sm font-bold text-zinc-200 hover:border-zinc-500 hover:text-white">
            <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 3h9l3 3v15H6z" /><path d="M9 10h6M9 14h6M9 18h4" /></svg>Recibo (PDF)
          </a>
          {clientUrl && <a href={clientUrl} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-xl border border-zinc-700 px-3 text-sm font-bold text-zinc-200 hover:border-zinc-500 hover:text-white">Ver como o cliente ↗</a>}
        </div>
      </div>

      <OrderStatusActions orderId={id} currentLabel={current.label} choices={choices} extendedSupported={extended} />

      {requests.length > 0 && (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5">
          <h2 className="font-bold text-white">Pedidos de troca e estorno</h2>
          <ul className="mt-3 space-y-3">
            {requests.map((r) => (
              <li key={r.id} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm">
                <p className="font-semibold text-white">{r.kind === "exchange" ? "Troca" : "Estorno"} · {r.status === "open" ? "em análise" : r.status === "approved" ? "aprovado" : r.status === "rejected" ? "recusado" : "concluído"} <span className="font-normal text-zinc-500">· {when(r.createdAt)}</span></p>
                <p className="mt-1 text-zinc-300">“{r.reason}”</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section className="space-y-6">
          <div className={card}>
            <h2 className="font-bold text-white">Itens do pedido</h2>
            <div className="mt-4 divide-y divide-zinc-800">
              {(detail.items as Item[]).map((item) => {
                const snap = item.snapshot ?? {};
                const name = String(item.product_name ?? snap.name ?? "Produto");
                const image = snap.image || (item.product_image as string | null);
                const slug = item.product_slug ? String(item.product_slug) : null;
                const qty = Number(item.quantity ?? 1);
                const options = Object.entries(snap.options ?? {});
                return (
                  <div key={String(item.id)} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                    {slug ? (
                      <a href={`/produto/${slug}`} target="_blank" rel="noreferrer" className="block h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-zinc-800" aria-label={`Abrir ${name} na loja`}>
                        {image && <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" />}
                      </a>
                    ) : (
                      <span className="block h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-zinc-800">{image && <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" />}</span>
                    )}
                    <div className="min-w-0 flex-1">
                      {slug ? <a href={`/produto/${slug}`} target="_blank" rel="noreferrer" className="font-semibold text-white hover:text-dino-red">{name} <span className="text-xs text-zinc-500">↗</span></a> : <p className="font-semibold text-white">{name}</p>}
                      {options.length > 0 && <p className="mt-1 text-xs text-zinc-300">{options.map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>}
                      {snap.addons?.map((a) => <p key={`${a.option}-${a.label}`} className="text-xs text-zinc-400">+ {a.option}: {a.label}{a.price ? ` (${brl(a.price)})` : ""}</p>)}
                      <p className="mt-1 text-xs text-zinc-500">
                        SKU {String(item.variant_sku ?? snap.sku ?? "—")}{snap.condition ? ` · ${snap.condition}` : ""}{snap.grade ? ` · nota ${snap.grade}` : ""}{item.serial_number ? ` · série ${String(item.serial_number)}` : ""}
                      </p>
                      {item.product_id ? <Link href={`/admin/produtos/${String(item.product_id)}`} className="mt-1 inline-block text-xs font-semibold text-zinc-400 hover:text-white">Editar produto</Link> : null}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono font-bold text-white">{brl(Number(item.unit_price) * qty)}</p>
                      <p className="text-xs text-zinc-500">{qty} × {brl(Number(item.unit_price))}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={card}>
            <h2 className="font-bold text-white">Reenviar e-mail ao cliente</h2>
            <p className="mt-1 text-xs text-zinc-500">Usa o template de Configurações → E-mails, com os dados atuais do pedido.{email ? ` Vai para ${email}.` : ""}</p>
            <div className="mt-3">{email ? <OrderEmailResend orderId={id} options={emailOptions} email={email} /> : <p className="text-sm text-zinc-500">O pedido não tem e-mail.</p>}</div>
          </div>

          <div className={card}>
            <h2 className="font-bold text-white">Linha do tempo</h2>
            <div className="mt-4 space-y-4">
              {detail.events.length === 0 ? <p className="text-sm text-zinc-500">Nenhum evento registrado.</p> : detail.events.map((event) => <div key={String(event.id)} className="border-l-2 border-dino-red/60 pl-4"><p className="text-sm font-semibold text-white">{String(event.message ?? event.type)}</p><p className="mt-1 text-xs text-zinc-500">{when(String(event.created_at))}{event.actor_name ? ` · ${String(event.actor_name)}` : ""}</p></div>)}
            </div>
          </div>
        </section>

        <aside className="space-y-6">
          <div className={card}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-white">Cliente</h2>
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${o.user_id ? "border-sky-500/30 bg-sky-500/10 text-sky-300" : "border-zinc-700 text-zinc-400"}`}>{o.user_id ? "Com conta" : customerId ? "Sem login · tem conta" : "Sem cadastro"}</span>
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              <Row label="Nome">{String(o.customer_name ?? address.recipient ?? "—")}</Row>
              <Row label="E-mail">{email ? <a href={`mailto:${email}`} className="break-all hover:text-white">{email}</a> : "—"}</Row>
              <Row label="Telefone">{o.customer_phone ? <>{String(o.customer_phone)}{wa && <a href={wa} target="_blank" rel="noreferrer" className="ml-2 font-semibold text-emerald-400 hover:text-emerald-300">WhatsApp</a>}</> : "—"}</Row>
              <Row label="CPF/CNPJ">{o.customer_document ? <span className="font-mono">{maskDocument(String(o.customer_document))}</span> : "—"}</Row>
              <Row label="Pedidos na loja">{counts.purchases} {counts.purchases === 1 ? "compra" : "compras"}{counts.orders > counts.purchases ? ` · ${counts.orders} pedidos` : ""}</Row>
            </dl>
            {customerId ? (
              <Link href={`/admin/clientes/${customerId}`} className="mt-4 inline-flex h-10 w-full items-center justify-center rounded-xl border border-zinc-700 text-sm font-bold text-white hover:border-zinc-500">Editar cliente: perfil, senha e dados</Link>
            ) : <p className="mt-4 text-xs text-zinc-500">Comprou sem conta: não há perfil para editar.</p>}
          </div>

          <div className={card}>
            <h2 className="font-bold text-white">Entrega</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <Row label="Frete">{String(o.shipping_method ?? "—")}</Row>
              <Row label="Valor">{Number(o.shipping_total) ? brl(Number(o.shipping_total)) : "Grátis"}</Row>
              <Row label="Prazo">{o.shipping_eta_days ? `${String(o.shipping_eta_days)} dias úteis` : "—"}</Row>
              {shipment && <Row label="Remessa">{SHIPMENT_STATUS[String(shipment.status)] ?? String(shipment.status)}{shipment.carrier ? ` · ${String(shipment.carrier)}` : ""}</Row>}
              {shipment?.tracking_code ? <Row label="Rastreio"><span className="font-mono">{String(shipment.tracking_code)}</span></Row> : null}
              {shipment?.shipped_at ? <Row label="Enviado em">{when(String(shipment.shipped_at))}</Row> : null}
              {shipment?.delivered_at ? <Row label="Entregue em">{when(String(shipment.delivered_at))}</Row> : null}
            </dl>
            <address className="mt-4 rounded-xl bg-zinc-950 p-3 text-sm not-italic leading-6 text-zinc-300">
              <span className="block font-semibold text-white">{address.recipient ?? String(o.customer_name ?? "")}</span>
              {address.street ? <span className="block">{address.street}, {address.number}{address.complement ? ` – ${address.complement}` : ""}</span> : null}
              {address.district || address.city ? <span className="block">{[address.district, address.city && `${address.city}/${address.state ?? ""}`].filter(Boolean).join(" · ")}</span> : null}
              {address.cep ? <span className="block">CEP {String(address.cep).replace(/^(\d{5})(\d{3})$/, "$1-$2")}</span> : null}
              {address.phone ? <span className="block text-zinc-500">Contato: {address.phone}</span> : null}
            </address>
          </div>

          <div className={card}>
            <h2 className="font-bold text-white">Pagamento e compra</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <Row label="Forma">{paidPayment ? `${paymentLabel(paidPayment.method, paidPayment.method_id)}${Number(paidPayment.installments) > 1 ? ` em ${String(paidPayment.installments)}x` : ""}` : paymentLabel(o.payment_method, null)}</Row>
              {paidPayment && <Row label="Situação"><span className={PAYMENT_STATUS[String(paidPayment.status)]?.cls}>{PAYMENT_STATUS[String(paidPayment.status)]?.label ?? String(paidPayment.status)}</span></Row>}
              {paidPayment?.method_id ? <Row label="Bandeira/meio">{String(paidPayment.method_id)}</Row> : null}
              <Row label="Pedido feito">{when(String(o.placed_at))}</Row>
              <Row label="Pago em">{o.paid_at ? when(String(o.paid_at)) : "—"}</Row>
              {o.cancelled_at ? <Row label="Cancelado em">{when(String(o.cancelled_at))}</Row> : null}
              {o.cancel_reason ? <Row label="Motivo">{String(o.cancel_reason)}</Row> : null}
            </dl>
            <dl className="mt-4 space-y-2 border-t border-zinc-800 pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-zinc-500">Subtotal</dt><dd className="font-mono text-zinc-200">{brl(Number(o.subtotal))}</dd></div>
              <div className="flex justify-between"><dt className="text-zinc-500">Desconto {o.coupon_code ? `(${String(o.coupon_code)})` : ""}</dt><dd className="font-mono text-zinc-200">− {brl(Number(o.discount_total))}</dd></div>
              <div className="flex justify-between"><dt className="text-zinc-500">Frete</dt><dd className="font-mono text-zinc-200">{brl(Number(o.shipping_total))}</dd></div>
              <div className="mt-3 flex justify-between border-t border-zinc-800 pt-3 text-base font-black"><dt className="text-white">Total</dt><dd className="font-mono text-white">{brl(Number(o.total))}</dd></div>
            </dl>
            {o.notes ? <p className="mt-4 rounded-xl bg-zinc-950 p-3 text-xs text-zinc-400">Observação: {String(o.notes)}</p> : null}
          </div>
        </aside>
      </div>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className={card}><h2 className="font-bold text-white">Tentativas de pagamento</h2><div className="mt-4 space-y-3">{detail.payments.length === 0 ? <p className="text-sm text-zinc-500">Nenhum pagamento registrado.</p> : detail.payments.map((p) => <div key={String(p.id)} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm"><div className="flex justify-between gap-3"><span className="text-zinc-300">{paymentLabel(p.method, p.method_id)}{Number(p.installments) > 1 ? ` · ${String(p.installments)}x` : ""} · <span className={PAYMENT_STATUS[String(p.status)]?.cls}>{PAYMENT_STATUS[String(p.status)]?.label ?? String(p.status)}</span></span><strong className="font-mono text-white">{brl(Number(p.amount))}</strong></div><p className="mt-1 text-xs text-zinc-500">{String(p.provider ?? "—")}{p.provider_ref ? ` · ref. ${String(p.provider_ref)}` : ""} · criado {when(String(p.created_at))}{p.paid_at ? ` · pago ${when(String(p.paid_at))}` : ""}{p.status_detail ? ` · ${String(p.status_detail)}` : ""}</p></div>)}</div></div>
        <div className={card}><h2 className="font-bold text-white">Envios</h2><div className="mt-4 space-y-3">{detail.shipments.length === 0 ? <p className="text-sm text-zinc-500">Nenhum envio registrado.</p> : detail.shipments.map((s) => <div key={String(s.id)} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm"><p className="font-semibold text-white">{String(s.carrier ?? "Transportadora não definida")} · {SHIPMENT_STATUS[String(s.status)] ?? String(s.status)}</p><p className="mt-1 text-xs text-zinc-500">Serviço: {String(s.service ?? "—")} · Rastreio: {String(s.tracking_code ?? "—")}</p></div>)}</div></div>
      </section>
      <ShipmentActions orderId={id} shipment={(detail.shipments[0] as { status?: unknown; carrier?: unknown; service?: unknown; tracking_code?: unknown } | undefined) ?? null} sync={trackingSync} />
    </div>
  );
}
