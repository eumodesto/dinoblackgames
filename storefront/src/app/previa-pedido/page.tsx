import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CustomerShell } from "@/components/account/CustomerShell";
import { OrderDetailView } from "@/components/account/OrderDetailView";
import { orderPolicy } from "@/lib/order-policy";
import { customerView } from "@/lib/order-status-config";
import { getProductListings } from "@/lib/server/catalog";
import type { MyOrder } from "@/lib/server/customer-area";
import { trackingUrl } from "@/lib/server/customer-area";
import { getStatusConfig } from "@/lib/server/order-status-config";
import { getSupportSettings } from "@/lib/server/support-settings";
import { supportWhatsappLink } from "@/lib/support";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Prévia do pedido · DinoBlack Games", robots: { index: false, follow: false } };

const H = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * H).toISOString();

/**
 * Só em desenvolvimento: a página do pedido do cliente com um pedido fictício, para ver o rastreio automático
 * sem login. Usa o mesmo componente da página real; nada é gravado. ?etapa=enviado (padrão) | entregue | preparando
 */
export default async function OrderPreviewPage({ searchParams }: { searchParams: Promise<{ etapa?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { etapa = "enviado" } = await searchParams;
  const stage = etapa === "entregue" ? "delivered" : etapa === "preparando" ? "preparing" : "shipped";

  const [support, config, products] = await Promise.all([
    getSupportSettings(),
    getStatusConfig(),
    getProductListings({}).catch(() => []),
  ]);
  const picks = products.slice(0, 2);
  const items = picks.length
    ? picks.map((p, i) => ({ slug: p.slug, name: p.name, image: p.image, options: {}, qty: i === 0 ? 1 : 2, unitPrice: p.price, condition: p.condition }))
    : [{ name: "Controle sem fio", image: null, options: {}, qty: 1, unitPrice: 349.9, condition: "novo" }];
  const subtotal = items.reduce((s, it) => s + it.unitPrice * it.qty, 0);
  const shipping = 24.9;

  const code = "AN123456789BR";
  const shipped = stage !== "preparing";
  const delivered = stage === "delivered";
  const events = [
    delivered && { at: ago(2), status: "Entregue ao destinatário", place: null },
    shipped && { at: ago(30), status: "Objeto postado na transportadora", place: null },
    { at: ago(44), status: "Etiqueta gerada", place: null },
  ].filter((e): e is { at: string; status: string; place: null } => Boolean(e));

  const timeline = [
    { at: ago(50), label: "Pedido realizado" },
    { at: ago(49.8), label: customerView(config, "paid").label },
    { at: ago(46), label: customerView(config, "preparing").label },
    ...(shipped ? [{ at: ago(30), label: customerView(config, "shipped").label }] : []),
    ...(delivered ? [{ at: ago(2), label: customerView(config, "delivered").label }] : []),
  ];

  const order: MyOrder = {
    number: "DB-000123",
    status: stage,
    total: subtotal + shipping,
    subtotal,
    discount: 0,
    shipping,
    shippingMethod: "Correios · SEDEX",
    etaDays: 3,
    placedAt: ago(50),
    expiresAt: null,
    customer: { name: "Cliente de teste", email: null },
    address: { recipient: "Cliente de teste", street: "Rua Exemplo", number: "100", complement: "Apto 12", district: "Centro", city: "Brasília", state: "DF", cep: "70000-000" },
    items,
    payment: { status: "paid", method: "pix", statusDetail: null, installments: 1 },
    statusInfo: customerView(config, stage),
    simulated: true,
    token: "previa",
    shipments: [{
      status: stage === "preparing" ? "ready" : stage,
      carrier: "Correios",
      service: "SEDEX",
      trackingCode: shipped ? code : null,
      trackingUrl: shipped ? trackingUrl(code) : null,
      shippedAt: shipped ? ago(30) : null,
      deliveredAt: delivered ? ago(2) : null,
      syncedAt: ago(0.15),
      events,
    }],
    timeline,
    requests: [],
    deliveredAt: delivered ? ago(2) : null,
    policy: orderPolicy({ status: stage, deliveredAt: delivered ? ago(2) : null, openRequests: [] }),
  };

  return (
    <CustomerShell me={{ name: "Cliente de teste", email: "cliente@exemplo.com" }} whatsapp={supportWhatsappLink(support)}>
      <p className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-bold text-amber-300">
        Prévia de desenvolvimento com pedido fictício. Etapas: <a className="underline" href="?etapa=preparando">preparando</a> · <a className="underline" href="?etapa=enviado">enviado</a> · <a className="underline" href="?etapa=entregue">entregue</a>
      </p>
      <OrderDetailView order={order} support={support} />
    </CustomerShell>
  );
}
