/* eslint-disable @next/next/no-img-element -- miniaturas do painel, vindas do Supabase e de links externos */
import Link from "next/link";
import { notFound } from "next/navigation";
import { CustomerActions } from "@/components/admin/CustomerActions";
import { OrderEmailResend } from "@/components/admin/OrderEmailResend";
import { OrderItemsStack } from "@/components/admin/OrderItemsStack";
import { getCustomerDetail } from "@/lib/server/customers";
import { maskDocument } from "@/lib/document";
import { getStatusConfig } from "@/lib/server/order-status-config";
import { resolveStatus, statusEmailTemplate } from "@/lib/order-status-config";
import { TONE_CLASS } from "@/lib/order-status";
import { PAYMENT_LABEL, ago, brl, day, initials, when, whatsappUrl } from "@/lib/admin-format";

export const dynamic = "force-dynamic";

const EVENT_LABEL: Record<string, string> = {
  page_view: "Abriu uma página", product_view: "Viu um produto", add_to_cart: "Adicionou ao carrinho", checkout_start: "Começou o checkout",
  shipping_quoted: "Calculou o frete", payment_created: "Gerou o pagamento", search: "Buscou na loja", stock_out_view: "Viu produto esgotado", coupon_applied: "Aplicou cupom",
};

export default async function AdminCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [c, config] = await Promise.all([getCustomerDetail(id), getStatusConfig()]);
  if (!c) notFound();
  const wa = whatsappUrl(c.phone);
  const stats = [
    { label: "Compras na vida", value: String(c.stats.purchases), hint: c.stats.orders > c.stats.purchases ? `${c.stats.orders} pedidos no total` : `${c.stats.items} ${c.stats.items === 1 ? "item" : "itens"} comprados` },
    { label: "Total gasto", value: brl(c.stats.spent), hint: c.stats.purchases ? `Ticket médio ${brl(c.stats.averageTicket)}` : "Ainda sem compra paga" },
    { label: "Última visita", value: c.lastSeenAt ? ago(c.lastSeenAt) : "—", hint: c.visits ? `${c.visits} ${c.visits === 1 ? "visita registrada" : "visitas registradas"}` : c.lastSignInAt ? `Último login ${day(c.lastSignInAt)}` : "Sem registro" },
    { label: "Cliente desde", value: day(c.createdAt), hint: c.stats.firstPurchaseAt ? `1ª compra ${day(c.stats.firstPurchaseAt)}` : "Sem compras" },
  ];

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <Link href="/admin/clientes" className="text-sm font-semibold text-zinc-500 hover:text-white">← Voltar para clientes</Link>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <span aria-hidden className="grid h-14 w-14 place-items-center rounded-2xl bg-dino-red/15 text-lg font-black text-dino-red">{initials(c.name || c.email)}</span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-3xl font-black text-white">{c.name || "Sem nome"}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-400">
              <a href={`mailto:${c.email}`} className="hover:text-white">{c.email}</a>
              {c.phone && <span>{c.phone}</span>}
              {c.document && <span className="font-mono">CPF/CNPJ {maskDocument(c.document)}</span>}
              {wa && <a href={wa} target="_blank" rel="noreferrer" className="font-semibold text-emerald-400 hover:text-emerald-300">WhatsApp ↗</a>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.blocked
              ? <span className="rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-400">Conta bloqueada</span>
              : <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-400">Conta ativa</span>}
            <span className={`rounded-full border px-3 py-1.5 text-xs font-bold ${c.confirmed ? "border-zinc-700 text-zinc-300" : "border-amber-500/30 bg-amber-500/10 text-amber-400"}`}>{c.confirmed ? "E-mail confirmado" : "E-mail não confirmado"}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs font-semibold text-zinc-500">{s.label}</p>
            <p className="mt-1 font-display text-2xl font-black text-white">{s.value}</p>
            <p className="mt-1 text-xs text-zinc-500">{s.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 className="font-bold text-white">Histórico de pedidos <span className="font-normal text-zinc-500">· {c.orders.length}</span></h2>
            {c.orders.length === 0 ? <p className="mt-3 text-sm text-zinc-500">Nenhum pedido ainda.</p> : (
              <ul className="mt-4 divide-y divide-zinc-800">
                {c.orders.map((o) => {
                  const def = resolveStatus(config, o.status, o.customStatus);
                  const canEmail = Boolean(statusEmailTemplate(config, o.status, o.customStatus));
                  return (
                    <li key={o.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                      <OrderItemsStack images={o.images} count={o.itemCount} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/admin/pedidos/${o.id}`} className="font-mono font-semibold text-white hover:text-dino-red">#{o.number}</Link>
                        <p className="text-xs text-zinc-500">{when(o.placedAt)} · {o.itemCount} {o.itemCount === 1 ? "item" : "itens"}{o.paymentMethod ? ` · ${PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}` : ""}{o.viaAccount ? "" : " · sem login"}</p>
                      </div>
                      <span className="font-mono text-sm font-bold text-white">{brl(o.total)}</span>
                      <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${TONE_CLASS[def.tone]}`}>{def.label}</span>
                      {canEmail && <OrderEmailResend orderId={o.id} compact email={c.email} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 className="font-bold text-white">Produtos visualizados</h2>
            {c.viewed.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500">Nada registrado ainda. As visitas passam a ser ligadas ao cliente quando ele navega logado na loja.</p>
            ) : (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {c.viewed.map((v) => (
                  <li key={v.slug} className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-2.5">
                    <span className="block h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-white">{v.image && <img src={v.image} alt="" loading="lazy" className="h-full w-full object-cover" />}</span>
                    <div className="min-w-0 flex-1">
                      <a href={`/produto/${v.slug}`} target="_blank" rel="noreferrer" className="block truncate text-sm font-semibold text-white hover:text-dino-red">{v.name ?? v.slug}</a>
                      <p className="text-xs text-zinc-500">{v.views} {v.views === 1 ? "visualização" : "visualizações"} · {ago(v.lastAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 className="font-bold text-white">Atividade recente na loja</h2>
            {c.activity.length === 0 ? <p className="mt-3 text-sm text-zinc-500">Sem atividade registrada com a conta logada.</p> : (
              <ol className="mt-4 space-y-3">
                {c.activity.map((a, i) => (
                  <li key={`${a.at}-${i}`} className="border-l-2 border-zinc-700 pl-4">
                    <p className="text-sm text-white">{EVENT_LABEL[a.event] ?? a.event}{a.productSlug ? <> · <a href={`/produto/${a.productSlug}`} target="_blank" rel="noreferrer" className="text-zinc-300 hover:text-dino-red">{a.productSlug}</a></> : a.path ? <span className="text-zinc-500"> · {a.path}</span> : null}</p>
                    <p className="text-xs text-zinc-500">{when(a.at)}{a.device ? ` · ${a.device}` : ""}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <CustomerActions id={c.id} name={c.name} email={c.email} phone={c.phone} blocked={c.blocked} />
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 className="font-bold text-white">Endereços</h2>
            {c.addresses.length === 0 ? <p className="mt-3 text-sm text-zinc-500">Nenhum endereço salvo na conta.</p> : (
              <ul className="mt-3 space-y-3">
                {c.addresses.map((a) => (
                  <li key={a.id} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm text-zinc-300">
                    <p className="font-semibold text-white">{a.label}{a.isDefault && <span className="ml-2 text-[11px] font-bold text-dino-red">padrão</span>}</p>
                    <p>{a.recipient}{a.phone ? ` · ${a.phone}` : ""}</p>
                    <p>{a.street}, {a.number}{a.complement ? ` – ${a.complement}` : ""}</p>
                    <p>{a.district} · {a.city}/{a.state} · CEP {a.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
