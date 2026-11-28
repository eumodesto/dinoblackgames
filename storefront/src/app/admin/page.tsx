import Link from "next/link";
import { ArrowUpRight, CircleDollarSign, Gauge, Percent, ShoppingBag, Users, type LucideIcon } from "lucide-react";
import { getFunnel, resolveRange } from "@/lib/server/analytics";
import { getDashboardInsights, MIN_SESSIONS, type Kpi as KpiData, type LegacySales } from "@/lib/server/dashboard";
import { FunnelPanel } from "@/components/admin/FunnelPanel";

function formatBRL(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const nf = new Intl.NumberFormat("pt-BR");
const fmt = (kpi: KpiData, value: number | null) => {
  if (value === null) return "—";
  if (kpi.kind === "money") return formatBRL(value);
  if (kpi.kind === "percent") return `${(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  return nf.format(value);
};

/** Variação contra o período anterior de mesma duração. Sem base de comparação, diz isso em vez de inventar um %. */
function delta(kpi: KpiData): { text: string; tone: "up" | "down" | "flat" } {
  const { value, previous } = kpi;
  if (value === null || previous === null) return { text: "sem base para comparar", tone: "flat" };
  if (kpi.kind === "percent") {
    const pp = (value - previous) * 100;
    if (Math.abs(pp) < 0.05) return { text: "igual ao período anterior", tone: "flat" };
    return { text: `${pp > 0 ? "+" : "−"}${Math.abs(pp).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p. vs. anterior`, tone: pp > 0 ? "up" : "down" };
  }
  if (previous === 0) return value === 0 ? { text: "igual ao período anterior", tone: "flat" } : { text: "novo (anterior foi 0)", tone: "up" };
  const change = ((value - previous) / previous) * 100;
  if (Math.abs(change) < 0.5) return { text: "igual ao período anterior", tone: "flat" };
  return { text: `${change > 0 ? "↑" : "↓"} ${Math.abs(change).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}% vs. anterior`, tone: change > 0 ? "up" : "down" };
}

const KPI_META: Record<string, { icon: LucideIcon; href: string; tone?: "featured" }> = {
  // Pagamento aprovado (qualquer etapa: pago, enviado, entregue), como a receita conta.
  "Receita": { icon: CircleDollarSign, href: "/admin/pedidos?payment=paid", tone: "featured" },
  "Pedidos pagos": { icon: ShoppingBag, href: "/admin/pedidos?payment=paid" },
  "Ticket médio": { icon: Gauge, href: "/admin/pedidos?payment=paid" },
  "Sessões": { icon: Users, href: "/admin" },
  "Conversão": { icon: Percent, href: "/admin" },
};

function Kpi({ kpi }: { kpi: KpiData }) {
  const meta = KPI_META[kpi.label];
  const d = delta(kpi);
  const Icon = meta.icon;
  const value = fmt(kpi, kpi.value);
  return (
    <Link href={meta.href} className="gd-metric" data-tone={meta.tone} aria-label={`${kpi.label}: ${value}. ${d.text}`}>
      <div className="gd-metric-head"><span>{kpi.label}</span><span className="gd-metric-icon" aria-hidden="true"><Icon /></span></div>
      <strong className="gd-metric-value">{value}</strong>
      <div className="gd-metric-caption" style={{ color: d.tone === "up" ? "var(--gd-teal)" : d.tone === "down" ? "var(--gd-coral)" : undefined }}>{d.text}</div>
    </Link>
  );
}

// Lê o catálogo do banco em tempo de execução. Sem isto o Next tenta pré-renderizar a página
// durante `next build`, quando não há banco (a Vercel não tem DATABASE_URL no build).
export const dynamic = "force-dynamic";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monthLabel = (ym: string) => { const [y, m] = ym.split("-"); return `${MONTHS[Number(m) - 1]}/${y.slice(2)}`; };
const dateBR = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "America/Sao_Paulo" }) : "—");

/** Vendas do site antigo (WooCommerce): total geral e receita por mês, de ponta a ponta, sem depender do período escolhido. */
function LegacyPanel({ legacy }: { legacy: LegacySales }) {
  // Todos os meses entre o primeiro e o último, inclusive os sem venda (barra vazia), para o ritmo ficar visível.
  const byMonth = new Map(legacy.months.map((m) => [m.month, m]));
  const series: { month: string; orders: number; revenue: number }[] = [];
  if (legacy.months.length) {
    const [fy, fm] = legacy.months[0].month.split("-").map(Number);
    const [ly, lm] = legacy.months.at(-1)!.month.split("-").map(Number);
    for (let y = fy, m = fm; y < ly || (y === ly && m <= lm); m === 12 ? (y++, m = 1) : m++) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      series.push(byMonth.get(key) ?? { month: key, orders: 0, revenue: 0 });
    }
  }
  const max = Math.max(1, ...series.map((m) => m.revenue));
  const best = series.reduce((a, b) => (b.revenue > a.revenue ? b : a), series[0]);
  const stats = [
    { label: "Pedidos pagos", value: nf.format(legacy.orders) },
    { label: "Receita", value: formatBRL(legacy.revenue) },
    { label: "Ticket médio", value: legacy.avgTicket === null ? "—" : formatBRL(legacy.avgTicket) },
    { label: "Clientes", value: nf.format(legacy.customers) },
  ];
  return (
    <section className="gd-panel" aria-labelledby="legacy-title">
      <header className="gd-panel-head">
        <div><h2 id="legacy-title">Histórico do site antigo</h2><p>Pedidos pagos importados do WooCommerce · {dateBR(legacy.firstAt)} a {dateBR(legacy.lastAt)}</p></div>
        <Link href="/admin/pedidos?origem=antigo" style={{ fontSize: 12, fontWeight: 700 }}>Ver pedidos</Link>
      </header>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
        {stats.map((m) => (
          <div key={m.label} style={{ padding: "10px 12px", borderRadius: 14, background: "var(--gd-card-light)" }}>
            <small style={{ color: "var(--gd-muted)", fontWeight: 650 }}>{m.label}</small>
            <strong style={{ display: "block", fontSize: 22, lineHeight: 1.2 }}>{m.value}</strong>
          </div>
        ))}
      </div>
      {series.length > 1 && (
        <figure style={{ margin: "14px 0 0" }}>
          <figcaption style={{ color: "var(--gd-muted)", fontSize: 12, marginBottom: 8 }}>
            Receita por mês{best && best.revenue > 0 ? ` · melhor mês: ${monthLabel(best.month)} (${formatBRL(best.revenue)})` : ""}
          </figcaption>
          <div role="list" aria-label="Receita por mês do site antigo" style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 96 }}>
            {series.map((m) => (
              <div key={m.month} role="listitem" title={`${monthLabel(m.month)}: ${formatBRL(m.revenue)} · ${m.orders} ${m.orders === 1 ? "pedido" : "pedidos"}`}
                aria-label={`${monthLabel(m.month)}: ${formatBRL(m.revenue)}, ${m.orders} ${m.orders === 1 ? "pedido" : "pedidos"}`}
                style={{ flex: 1, minWidth: 4, height: `${Math.max(m.revenue > 0 ? 4 : 1, (m.revenue / max) * 100)}%`, borderRadius: "4px 4px 0 0",
                  background: m.revenue > 0 ? "var(--gd-teal)" : "var(--gd-card-light)" }} />
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", color: "var(--gd-muted)", fontSize: 11, marginTop: 4 }}>
            <span>{monthLabel(series[0].month)}</span><span>{monthLabel(series.at(-1)!.month)}</span>
          </div>
        </figure>
      )}
      <p style={{ margin: "10px 0 0", color: "var(--gd-muted)", fontSize: 11 }}>
        Esses pedidos também entram em Receita e Pedidos pagos acima quando o pagamento cai no período escolhido, mas não na conversão (as visitas do site antigo não foram registradas aqui).
      </p>
    </section>
  );
}

const QUICK = [
  { href: "/admin/produtos", label: "Gerenciar produtos", hint: "Catálogo, preços e estoque" },
  { href: "/admin/pedidos", label: "Ver pedidos", hint: "Pagamentos, envio e status" },
  { href: "/", label: "Abrir loja pública", hint: "Como o cliente vê a loja" },
];

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ periodo?: string; de?: string; ate?: string; dispositivo?: string; origem?: string }> }) {
  const params = await searchParams;
  const range = resolveRange(params);
  const [insights, funnel] = await Promise.all([getDashboardInsights(range), getFunnel(range, { dispositivo: params.dispositivo, origem: params.origem })]);
  const { stock, actions, viewedNotSold, reminders } = insights;
  const pending = actions.filter((a) => a.count > 0);
  const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <header className="gd-view-head">
        <div>
          <h1>Dashboard</h1>
          <p style={{ color: "var(--gd-muted)", fontSize: 13, margin: "8px 0 0" }}>Visão geral da loja DinoBlack Games.</p>
        </div>
      </header>

      <div className="gd-metric-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        {insights.kpis.map((kpi) => <Kpi key={kpi.label} kpi={kpi} />)}
      </div>
      <p style={{ margin: "-6px 2px 0", color: "var(--gd-muted)", fontSize: 11 }}>
        {range.label}, comparado com o período imediatamente anterior de mesma duração. Receita conta pedidos pagos no período, inclusive os importados do site antigo (pela data do pagamento); a conversão conta só os feitos no site novo.
      </p>

      <section className="gd-panel" aria-labelledby="actions-title">
        <header className="gd-panel-head"><div><h2 id="actions-title">Precisa de ação hoje</h2><p>{pending.length > 0 ? `${pending.length} ${pending.length === 1 ? "assunto pede" : "assuntos pedem"} atenção` : "Nada pendente agora"}</p></div></header>
        <div className="gd-quick-list">
          {actions.map((item) => (
            <Link key={item.id} href={item.href} style={{ opacity: item.count === 0 ? 0.55 : 1 }}>
              <div style={{ flex: 1 }}><strong>{item.title}</strong><small>{item.detail}</small></div>
              <span style={{ fontWeight: 800, fontSize: 18, color: item.count === 0 ? "var(--gd-muted)" : item.tone === "danger" ? "var(--gd-coral)" : "var(--gd-ink)" }}>{nf.format(item.count)}</span>
              <ArrowUpRight aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      {insights.smallSample && (
        <p role="note" style={{ margin: 0, padding: "8px 12px", borderRadius: 12, background: "var(--gd-card-light)", color: "var(--gd-muted)", fontSize: 12 }}>
          Poucas visitas no período (menos de {MIN_SESSIONS} sessões). Conversão e funil ainda oscilam muito com cada pessoa; não tire conclusões só daqui.
        </p>
      )}

      <FunnelPanel funnel={funnel} today={today} />

      <section id="lembretes" className="gd-panel" aria-labelledby="reminders-title">
        <header className="gd-panel-head">
          <div><h2 id="reminders-title">Lembretes de pagamento pendente</h2><p>{range.label} · e-mail enviado ao cliente que não pagou</p></div>
          <Link href="/admin/configuracoes/integracoes/email" style={{ fontSize: 12, fontWeight: 700 }}>Ajustar e-mail</Link>
        </header>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
          {[
            { label: "E-mails enviados", value: nf.format(reminders.sent), hint: reminders.failed > 0 ? `${nf.format(reminders.failed)} com falha` : "lembretes ao cliente" },
            { label: "Voltaram à loja", value: nf.format(reminders.clickedOrders), hint: reminders.sent > 0 ? `${((reminders.clickedOrders / reminders.sent) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% dos enviados · ${nf.format(reminders.clicks)} ${reminders.clicks === 1 ? "clique" : "cliques"}` : "clique no botão do e-mail" },
            { label: "Pagaram depois", value: nf.format(reminders.paidAfter), hint: reminders.sent > 0 ? `${((reminders.paidAfter / reminders.sent) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% dos enviados · ${formatBRL(reminders.revenueAfter)}` : "pedidos pagos após o e-mail" },
            { label: "Clicaram e pagaram", value: nf.format(reminders.paidAfterClick), hint: formatBRL(reminders.revenueAfterClick) },
          ].map((m) => (
            <div key={m.label} style={{ padding: "10px 12px", borderRadius: 14, background: "var(--gd-card-light)" }}>
              <small style={{ color: "var(--gd-muted)", fontWeight: 650 }}>{m.label}</small>
              <strong style={{ display: "block", fontSize: 24, lineHeight: 1.2 }}>{m.value}</strong>
              <small style={{ color: "var(--gd-muted)" }}>{m.hint}</small>
            </div>
          ))}
        </div>
        <p style={{ margin: "10px 0 0", color: "var(--gd-muted)", fontSize: 11 }}>
          {reminders.sent === 0 ? "Nenhum lembrete enviado neste período. O envio depende do agendador (cron) e do Resend configurado. " : ""}
          “Pagaram depois” conta pedidos pagos após o lembrete, mesmo sem clique (o cliente pode ter voltado por conta própria); “Clicaram e pagaram” é a parte ligada ao botão do e-mail. Alguns provedores abrem os links para checar segurança, então cliques podem incluir verificações automáticas.
        </p>
      </section>

      {insights.legacy.orders > 0 && <LegacyPanel legacy={insights.legacy} />}

      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <section className="gd-panel">
            <header className="gd-panel-head"><div><h2>Saúde do estoque</h2><p>Produtos publicados</p></div></header>
            <div style={{ display: "grid", gap: 10 }}>
              <Link href="/admin/produtos?status=published" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontWeight: 650 }}>Visíveis na loja</span><strong>{nf.format(stock.visibleProducts)}</strong>
              </Link>
              <Link href="/admin/produtos?estoque=alerta" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontWeight: 650 }}>Visíveis sem estoque</span>
                <strong style={{ color: stock.visibleOutOfStock > 0 ? "var(--gd-coral)" : undefined }}>{nf.format(stock.visibleOutOfStock)}</strong>
              </Link>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }} title="Produtos publicados com visibilidade oculta; quase todos estão sem estoque">
                <span style={{ fontWeight: 650 }}>Ocultos da loja</span><strong>{nf.format(stock.hiddenProducts)}</strong>
              </div>
              <small style={{ color: "var(--gd-muted)" }}>{nf.format(stock.hiddenOutOfStock)} dos ocultos estão sem estoque. “Sem estoque” é saldo disponível zerado, não nível mínimo.</small>
            </div>
          </section>

          <section className="gd-panel">
            <header className="gd-panel-head"><div><h2>Ações rápidas</h2><p>Atalhos para o que você mais usa</p></div></header>
            <div className="gd-quick-list">
              {QUICK.map((item) => (
                <Link key={item.href} href={item.href}>
                  <div style={{ flex: 1 }}><strong>{item.label}</strong><small>{item.hint}</small></div>
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        </div>

        <section className="gd-panel">
          <header className="gd-panel-head"><div><h2>Visitados e não vendidos</h2><p>{insights.range.label} · revise preço, foto ou descrição</p></div></header>
          {viewedNotSold.length > 0 ? (
            <div className="gd-quick-list">
              {viewedNotSold.map((item) => (
                <Link key={item.slug} href={`/produto/${item.slug}`} target="_blank">
                  <div style={{ flex: 1 }}><strong>{item.name}</strong><small>{nf.format(item.views)} {item.views === 1 ? "visita" : "visitas"}, nenhuma venda</small></div>
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0, color: "var(--gd-muted)", fontSize: 13 }}>Nenhum produto visitado sem venda neste período.</p>
          )}
        </section>
      </div>
    </div>
  );
}
