import Image from "next/image";
import Link from "next/link";
import { UsersSectionTabs } from "@/components/admin/UsersSectionTabs";
import { ago, brl, initials, when } from "@/lib/admin-format";
import { getLeadsReport, isLeadStatus, LEAD_STATUS_OPTIONS, type LeadRow } from "@/lib/server/leads";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
const valueOf = (params: SearchParams, key: string) => {
  const value = params[key];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
};

function query(params: SearchParams, patch: Record<string, string | number | null>) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (typeof value === "string" && value) next.set(key, value);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === "") next.delete(key);
    else next.set(key, String(value));
  }
  const s = next.toString();
  return s ? `?${s}` : "";
}

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

function Kpi({ label, value, hint, href, tone = "default" }: { label: string; value: string | number; hint?: string; href?: string; tone?: "default" | "good" | "warn" }) {
  const body = (
    <>
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">{label}</p>
      <p className={`mt-2 font-display text-3xl font-black ${tone === "good" ? "text-emerald-400" : tone === "warn" ? "text-amber-300" : "text-white"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </>
  );
  const cls = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4";
  return href ? <Link href={href} className={`${cls} transition hover:border-zinc-600`}>{body}</Link> : <div className={cls}>{body}</div>;
}

function EmailCell({ r }: { r: LeadRow }) {
  if (!r.emailStatus) {
    return r.product.available > 0
      ? <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold text-sky-300" title="O produto já voltou; o aviso sai na próxima alteração de estoque ou rotina.">Na fila de envio</span>
      : <span className="rounded-full border border-zinc-600 px-2 py-0.5 text-[11px] font-bold text-zinc-300">Aguardando produto</span>;
  }
  if (r.emailStatus === "sent") {
    return (
      <span className="block">
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-400">Enviado</span>
        {r.notifiedAt && <span className="mt-1 block text-[11px] text-zinc-500">{when(r.notifiedAt)}</span>}
      </span>
    );
  }
  if (r.emailStatus === "failed") return <span className="rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-bold text-red-400" title={r.emailError ?? undefined}>Falhou · tenta de novo</span>;
  if (r.emailStatus === "disabled") return <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-300" title="O template estava desligado quando o produto voltou.">Template desligado</span>;
  return <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-300" title="O Resend não estava configurado.">Resend sem chave</span>;
}

export default async function AdminLeadsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const status = valueOf(params, "status");
  const filters = { q: valueOf(params, "q"), status: isLeadStatus(status) ? status : "" as const, product: valueOf(params, "produto"), page: Math.max(Number(valueOf(params, "page")) || 1, 1) };
  const { summary: s, rows, total, page, pages, topProducts } = await getLeadsReport(filters);
  const selectedProduct = topProducts.find((p) => p.id === filters.product);
  const exportHref = `/api/admin/leads/export${query(params, { page: null })}`;

  return (
    <div className="space-y-6">
      <UsersSectionTabs current="/admin/leads" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-black text-white">Leads</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Quem pediu aviso de produto esgotado (popup e página do produto) e o que aconteceu depois: e-mail, clique, visita e compra.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/configuracoes/integracoes/email" className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-300 hover:text-white">Editar o e-mail</Link>
          <a href={exportHref} className="rounded-xl bg-dino-red px-4 py-2 text-sm font-bold text-white hover:bg-red-700">Exportar CSV</a>
        </div>
      </div>

      {/* Funil: inscritos → e-mail enviado → clicou → voltou → comprou. */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Leads" value={s.leads} hint={`${s.emails} ${s.emails === 1 ? "e-mail" : "e-mails"} diferentes`} href="/admin/leads" />
        <Kpi label="Aguardando" value={s.waiting} hint="produto ainda esgotado" href={`/admin/leads${query(params, { status: "waiting", page: null })}`} tone={s.waiting ? "warn" : "default"} />
        <Kpi label="E-mails enviados" value={s.sent} hint={s.failed ? `${s.failed} com falha` : "aviso de volta ao estoque"} href={`/admin/leads${query(params, { status: "sent", page: null })}`} />
        <Kpi label="Clicaram" value={s.clicked} hint={`${pct(s.clicked, s.sent)} dos enviados`} href={`/admin/leads${query(params, { status: "clicked", page: null })}`} />
        <Kpi label="Voltaram ao site" value={s.returned} hint="abriram o produto de novo" href={`/admin/leads${query(params, { status: "returned", page: null })}`} />
        <Kpi label="Compraram" value={s.bought} hint={s.bought ? `${brl(s.revenue)} · ${s.boughtAfterClick} pelo e-mail` : `${pct(s.bought, s.sent)} dos enviados`} href={`/admin/leads${query(params, { status: "bought", page: null })}`} tone={s.bought ? "good" : "default"} />
      </section>

      {topProducts.length > 0 && (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-500">Produtos com mais interessados</h2>
            {selectedProduct && <Link href={`/admin/leads${query(params, { produto: null, page: null })}`} className="text-xs font-bold text-dino-red hover:underline">Ver todos os produtos</Link>}
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {topProducts.map((p) => (
              <li key={p.id}>
                <Link href={`/admin/leads${query(params, { produto: p.id, page: null })}`}
                  className={`flex items-center gap-3 rounded-xl border p-2.5 transition ${p.id === filters.product ? "border-dino-red bg-dino-red/10" : "border-zinc-800 bg-zinc-950 hover:border-zinc-600"}`}>
                  <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-white">
                    {p.image && <Image src={p.image} alt="" fill sizes="44px" className="object-contain p-0.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">{p.name}</span>
                    <span className="block text-[11px] text-zinc-500">
                      {p.leads} {p.leads === 1 ? "lead" : "leads"} · {p.waiting} aguardando · {p.clicked} clicaram · {p.bought} compraram
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${p.available > 0 ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-800 text-zinc-400"}`}>
                    {p.available > 0 ? "Em estoque" : "Esgotado"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form method="get" className="flex flex-wrap items-end gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
        {filters.product && <input type="hidden" name="produto" value={filters.product} />}
        <label className="min-w-[220px] flex-1">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">Buscar</span>
          <input name="q" defaultValue={filters.q} placeholder="Nome, e-mail ou produto" className="h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red" />
        </label>
        <label>
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">Situação</span>
          <select name="status" defaultValue={filters.status} className="h-10 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red">
            {LEAD_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <button type="submit" className="h-10 rounded-xl bg-white px-4 text-sm font-bold text-zinc-950 hover:bg-zinc-200">Filtrar</button>
        {(filters.q || filters.status || filters.product) && <Link href="/admin/leads" className="h-10 rounded-xl px-3 text-sm font-bold leading-10 text-zinc-400 hover:text-white">Limpar</Link>}
      </form>

      <p className="text-xs text-zinc-500">{total} {total === 1 ? "lead" : "leads"}{selectedProduct ? ` de ${selectedProduct.name}` : ""}</p>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-700 p-12 text-center">
          <p className="font-display text-xl font-black text-white">Nenhum lead {filters.q || filters.status || filters.product ? "com esses filtros" : "ainda"}</p>
          <p className="mt-2 text-sm text-zinc-500">Os leads aparecem quando alguém pede aviso num produto esgotado, pelo popup ou pela página do produto.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-zinc-800">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="border-b border-zinc-800 bg-zinc-900">
              <tr>
                <th className="px-4 py-3 font-bold text-zinc-400">Lead</th>
                <th className="px-4 py-3 font-bold text-zinc-400">Produto</th>
                <th className="px-4 py-3 font-bold text-zinc-400">Inscrição</th>
                <th className="px-4 py-3 font-bold text-zinc-400">E-mail de aviso</th>
                <th className="px-4 py-3 font-bold text-zinc-400">Clicou</th>
                <th className="px-4 py-3 font-bold text-zinc-400">Voltou</th>
                <th className="px-4 py-3 font-bold text-zinc-400">Comprou</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 bg-zinc-950">
              {rows.map((r) => (
                <tr key={r.id} className="align-top hover:bg-zinc-900/50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/leads?q=${encodeURIComponent(r.email)}`} className="group flex items-center gap-3" title="Ver todos os avisos deste e-mail">
                      <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-400/15 text-xs font-black text-amber-300">{initials(r.name || r.email)}</span>
                      <span className="min-w-0">
                        <span className="block max-w-[200px] truncate font-semibold text-white group-hover:text-dino-red">{r.name || "Sem nome"}</span>
                        <span className="block max-w-[200px] truncate text-xs text-zinc-500">{r.email}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <a href={`/produto/${r.product.slug}`} target="_blank" rel="noreferrer" className="group flex items-center gap-2.5">
                      <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white">
                        {r.product.image && <Image src={r.product.image} alt="" fill sizes="40px" className="object-contain p-0.5" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block max-w-[220px] truncate text-sm text-white group-hover:text-dino-red">{r.product.name}</span>
                        <span className={`text-[11px] font-bold ${r.product.available > 0 ? "text-emerald-400" : "text-zinc-500"}`}>{r.product.available > 0 ? `${r.product.available} em estoque` : "Esgotado"}</span>
                      </span>
                    </a>
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-400">
                    <span className="block text-zinc-300">{ago(r.createdAt)}</span>
                    <span className="block">{r.source === "popup" ? "Popup" : "Página do produto"}</span>
                  </td>
                  <td className="px-4 py-3"><EmailCell r={r} /></td>
                  <td className="px-4 py-3 text-xs">
                    {r.clicks > 0
                      ? <><span className="font-bold text-white">{r.clicks}× </span><span className="block text-zinc-500">{r.firstClickAt ? when(r.firstClickAt) : ""}</span></>
                      : <span className="text-zinc-600">—</span>}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {r.visits > 0
                      ? <><span className="font-bold text-white">{r.visits} {r.visits === 1 ? "visita" : "visitas"}</span><span className="block text-zinc-500">{r.lastVisitAt ? `última ${ago(r.lastVisitAt)}` : ""}</span></>
                      : <span className="text-zinc-600">—</span>}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {r.purchase ? (
                      <Link href={`/admin/pedidos?q=${encodeURIComponent(r.purchase.number)}`} className="block hover:underline">
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-400">{r.purchase.number}</span>
                        <span className="mt-1 block font-mono text-white">{brl(r.purchase.total)}</span>
                        <span className="block text-zinc-500">{r.purchase.clicked ? "pelo e-mail" : "sem clique no e-mail"}</span>
                      </Link>
                    ) : <span className="text-zinc-600">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between">
          {page > 1 ? <Link href={`/admin/leads${query(params, { page: page - 1 })}`} className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-300 hover:text-white">← Anterior</Link> : <span />}
          <span className="text-xs text-zinc-500">Página {page} de {pages}</span>
          {page < pages ? <Link href={`/admin/leads${query(params, { page: page + 1 })}`} className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-300 hover:text-white">Próxima →</Link> : <span />}
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-zinc-600">
        Como contamos: <strong className="text-zinc-400">clique</strong> é o botão do e-mail de aviso; <strong className="text-zinc-400">voltou</strong> é a página do produto aberta de novo pelo mesmo navegador
        (30 minutos depois da inscrição, ou qualquer visita depois do e-mail de aviso); <strong className="text-zinc-400">comprou</strong> é um pedido pago com o mesmo e-mail, com o produto, depois da inscrição.
        Uma compra sem clique no e-mail não prova que o aviso causou a venda.
      </p>
    </div>
  );
}
