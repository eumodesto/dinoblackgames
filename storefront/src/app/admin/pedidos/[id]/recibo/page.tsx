/* eslint-disable @next/next/no-img-element -- recibo para impressão: imagens simples carregam melhor no PDF */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminOrderDetail } from "@/lib/server/catalog";
import { getStatusConfig } from "@/lib/server/order-status-config";
import { resolveStatus } from "@/lib/order-status-config";
import { PrintButton } from "@/components/admin/PrintButton";
import { brl, paymentLabel, when } from "@/lib/admin-format";

export const dynamic = "force-dynamic";

type Snap = { name?: string; sku?: string; options?: Record<string, string>; addons?: { option: string; label: string; price: number }[]; condition?: string } | null;

/**
 * Recibo / confirmação do pedido para salvar em PDF pela impressão do navegador.
 * Na impressão só a folha aparece (o painel some), sempre em fundo branco, qualquer que seja o tema do painel.
 */
export default async function OrderReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, config] = await Promise.all([getAdminOrderDetail(id), getStatusConfig()]);
  if (!detail) notFound();
  const o = detail.order;
  const a = (o.shipping_address ?? {}) as Record<string, string | undefined>;
  const pay = detail.payments.find((p) => p.status === "paid") ?? detail.payments[0];
  const status = resolveStatus(config, String(o.status), typeof o.custom_status === "string" ? o.custom_status : null);
  const paid = Boolean(o.paid_at);
  const tracking = detail.shipments[0]?.tracking_code;

  return (
    <div className="rcpt-wrap">
      <style>{`
        .rcpt-wrap { width: 100%; max-width: 820px; margin: 0 auto; }
        .rcpt-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between; margin-bottom:16px; }
        .rcpt { background:#fff; color:#18181b; border-radius:16px; padding:40px; font-size:13px; line-height:1.5; box-shadow:0 10px 40px rgba(0,0,0,.25); }
        .rcpt h1 { font-size:22px; font-weight:900; margin:0; color:#09090b !important; line-height:1.2; }
        .rcpt h2 { font-size:11px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; color:#71717a !important; margin:0 0 6px; }
        .rcpt p, .rcpt td, .rcpt strong { color:inherit; }
        .rcpt-head { display:flex; justify-content:space-between; gap:24px; align-items:flex-start; padding-bottom:20px; border-bottom:2px solid #09090b; }
        .rcpt-logo { background:#09090b; border-radius:10px; padding:8px 12px; display:inline-block; }
        .rcpt-logo img { height:34px; width:auto; display:block; }
        .rcpt-grid { display:grid; grid-template-columns:1fr 1fr; gap:24px; padding:20px 0; border-bottom:1px solid #e4e4e7; }
        .rcpt table { width:100%; border-collapse:collapse; margin-top:16px; }
        .rcpt th { text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:.06em; color:#71717a; border-bottom:1px solid #d4d4d8; padding:8px 6px; }
        .rcpt td { border-bottom:1px solid #f4f4f5; padding:10px 6px; vertical-align:top; }
        .rcpt .num { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
        .rcpt-muted { color:#71717a; font-size:12px; }
        .rcpt-totals { margin-left:auto; width:280px; margin-top:16px; }
        .rcpt-totals div { display:flex; justify-content:space-between; padding:3px 0; }
        .rcpt-total { border-top:2px solid #09090b; margin-top:6px; padding-top:8px !important; font-size:16px; font-weight:900; }
        .rcpt-stamp { display:inline-block; border:2px solid ${paid ? "#059669" : "#d97706"}; color:${paid ? "#059669" : "#d97706"}; border-radius:8px; padding:2px 10px; font-weight:900; font-size:12px; letter-spacing:.06em; text-transform:uppercase; margin-top:8px; }
        .rcpt-head-meta { text-align:right; }
        .rcpt-table { overflow-x:auto; -webkit-overflow-scrolling:touch; }
        .rcpt-bottom { display:flex; gap:24px; align-items:flex-start; flex-wrap:wrap; }
        .rcpt-foot { margin-top:28px; padding-top:14px; border-top:1px solid #e4e4e7; color:#71717a; font-size:11px; }
        @media (max-width: 640px) {
          .rcpt { padding:20px; border-radius:12px; font-size:12.5px; }
          .rcpt h1 { font-size:18px; }
          .rcpt-head { flex-direction:column; gap:14px; }
          .rcpt-head-meta { text-align:left; }
          .rcpt-grid { grid-template-columns:1fr; gap:16px; }
          .rcpt table { min-width:460px; }
          .rcpt-totals { width:100%; }
          .rcpt-bar { flex-direction:column-reverse; align-items:stretch; }
          .rcpt-bar button { width:100%; }
        }
        @media print {
          @page { size: A4; margin: 12mm; }
          body * { visibility: hidden !important; }
          .rcpt, .rcpt * { visibility: visible !important; }
          .rcpt { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none; border-radius: 0; padding: 0; }
          .rcpt-table { overflow: visible; }
          .rcpt table { min-width: 0; }
          .rcpt-logo { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <div className="rcpt-bar">
        <Link href={`/admin/pedidos/${id}`} className="text-sm font-semibold text-zinc-500 hover:text-white">← Voltar para o pedido</Link>
        <PrintButton className="h-11 rounded-xl bg-dino-red px-4 text-sm font-bold text-white hover:bg-dino-red-hover" />
      </div>

      <article className="rcpt" aria-label={`Recibo do pedido ${String(o.number)}`}>
        <header className="rcpt-head">
          <div>
            <span className="rcpt-logo"><img src="/brand/logo.png" alt="DinoBlack Games" /></span>
            <p className="rcpt-muted" style={{ marginTop: 8 }}>DinoBlack Games e Informática</p>
          </div>
          <div className="rcpt-head-meta">
            <h1>{paid ? "Recibo de compra" : "Confirmação do pedido"}</h1>
            <p style={{ fontSize: 15, fontWeight: 800, margin: "4px 0 0" }}>Pedido #{String(o.number)}</p>
            <p className="rcpt-muted">Feito em {when(String(o.placed_at))}</p>
            <span className="rcpt-stamp">{paid ? "Pago" : status.label}</span>
          </div>
        </header>

        <section className="rcpt-grid">
          <div>
            <h2>Cliente</h2>
            <p style={{ fontWeight: 700, margin: 0 }}>{String(o.customer_name ?? a.recipient ?? "—")}</p>
            <p style={{ margin: 0 }}>{String(o.customer_email ?? o.guest_email ?? "")}</p>
            {o.customer_phone ? <p style={{ margin: 0 }}>{String(o.customer_phone)}</p> : null}
          </div>
          <div>
            <h2>Entrega</h2>
            <p style={{ fontWeight: 700, margin: 0 }}>{a.recipient ?? ""}</p>
            {a.street ? <p style={{ margin: 0 }}>{a.street}, {a.number}{a.complement ? ` – ${a.complement}` : ""}</p> : null}
            <p style={{ margin: 0 }}>{[a.district, a.city && `${a.city}/${a.state ?? ""}`].filter(Boolean).join(" · ")}</p>
            {a.cep ? <p style={{ margin: 0 }}>CEP {String(a.cep).replace(/^(\d{5})(\d{3})$/, "$1-$2")}</p> : null}
            <p className="rcpt-muted" style={{ margin: "4px 0 0" }}>{String(o.shipping_method ?? "")}{o.shipping_eta_days ? ` · ${String(o.shipping_eta_days)} dias úteis` : ""}{tracking ? ` · rastreio ${String(tracking)}` : ""}</p>
          </div>
        </section>

        <div className="rcpt-table">
        <table>
          <thead><tr><th>Produto</th><th className="num">Qtd.</th><th className="num">Unitário</th><th className="num">Total</th></tr></thead>
          <tbody>
            {detail.items.map((item) => {
              const snap = (item.snapshot ?? null) as Snap;
              const qty = Number(item.quantity ?? 1);
              const opts = Object.entries(snap?.options ?? {}).map(([k, v]) => `${k}: ${v}`).join(" · ");
              return (
                <tr key={String(item.id)}>
                  <td>
                    <strong>{String(item.product_name ?? snap?.name ?? "Produto")}</strong>
                    {opts && <div className="rcpt-muted">{opts}</div>}
                    {snap?.addons?.map((ad) => <div key={`${ad.option}-${ad.label}`} className="rcpt-muted">+ {ad.option}: {ad.label}</div>)}
                    <div className="rcpt-muted">SKU {String(item.variant_sku ?? snap?.sku ?? "—")}{snap?.condition ? ` · ${snap.condition}` : ""}{item.serial_number ? ` · série ${String(item.serial_number)}` : ""}</div>
                  </td>
                  <td className="num">{qty}</td>
                  <td className="num">{brl(Number(item.unit_price))}</td>
                  <td className="num">{brl(Number(item.unit_price) * qty)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>

        <div className="rcpt-bottom">
          <div style={{ marginTop: 16, flex: 1, minWidth: 220 }}>
            <h2>Pagamento</h2>
            <p style={{ margin: 0 }}>{pay ? `${paymentLabel(pay.method, pay.method_id)}${Number(pay.installments) > 1 ? ` em ${String(pay.installments)}x` : " à vista"}` : paymentLabel(o.payment_method, null)}</p>
            <p className="rcpt-muted" style={{ margin: 0 }}>{o.paid_at ? `Pago em ${when(String(o.paid_at))}` : "Pagamento ainda não confirmado"}</p>
            {pay?.provider_ref ? <p className="rcpt-muted" style={{ margin: 0 }}>Transação {String(pay.provider_ref)}</p> : null}
          </div>
          <div className="rcpt-totals">
            <div><span>Subtotal</span><span className="num">{brl(Number(o.subtotal))}</span></div>
            {Number(o.discount_total) > 0 && <div><span>Desconto{o.coupon_code ? ` (${String(o.coupon_code)})` : ""}</span><span className="num">− {brl(Number(o.discount_total))}</span></div>}
            <div><span>Frete</span><span className="num">{Number(o.shipping_total) ? brl(Number(o.shipping_total)) : "Grátis"}</span></div>
            <div className="rcpt-total"><span>Total</span><span className="num">{brl(Number(o.total))}</span></div>
          </div>
        </div>

        <footer className="rcpt-foot">
          Documento emitido em {when(new Date().toISOString())}. Este recibo confirma o pedido e o pagamento na loja; não substitui a nota fiscal.
        </footer>
      </article>
    </div>
  );
}
