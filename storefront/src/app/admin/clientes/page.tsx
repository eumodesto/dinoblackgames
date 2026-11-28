import Link from "next/link";
import { CustomersFilters } from "@/components/admin/CustomersFilters";
import { UsersSectionTabs } from "@/components/admin/UsersSectionTabs";
import { listCustomers, listGuestBuyers, type GuestBuyer } from "@/lib/server/customers";
import { ago, brl, initials } from "@/lib/admin-format";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
const LIMIT = 25;

function valueOf(params: SearchParams, key: string) {
  const value = params[key];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function pageUrl(params: SearchParams, page: number) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (typeof value === "string" && value) next.set(key, value);
  next.set("page", String(page));
  return `/admin/clientes?${next.toString()}`;
}

/** Compradores sem conta (pedidos sem login ou importados do site antigo), agrupados por e-mail. */
function GuestBuyersTable({ rows }: { rows: GuestBuyer[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-zinc-800 bg-zinc-900">
          <tr>
            <th className="px-4 py-3 font-bold text-zinc-400">Comprador</th>
            <th className="px-4 py-3 font-bold text-zinc-400">Compras</th>
            <th className="hidden px-4 py-3 font-bold text-zinc-400 sm:table-cell">Total gasto</th>
            <th className="hidden px-4 py-3 font-bold text-zinc-400 md:table-cell">Último pedido</th>
            <th className="px-4 py-3 font-bold text-zinc-400">Origem</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800 bg-zinc-950">
          {rows.map((c) => (
            <tr key={c.email} className="hover:bg-zinc-900/50">
              <td className="px-4 py-3">
                <Link href={`/admin/pedidos?q=${encodeURIComponent(c.email)}`} className="group flex items-center gap-3" title="Ver os pedidos deste e-mail">
                  <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-zinc-800 text-xs font-black text-zinc-300">{initials(c.name || c.email)}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-white group-hover:text-dino-red">{c.name || "Sem nome"}</span>
                    <span className="block truncate text-xs text-zinc-500">{c.email}{c.phone ? ` · ${c.phone}` : ""}</span>
                  </span>
                </Link>
              </td>
              <td className="px-4 py-3">
                <span className="font-mono font-bold text-white">{c.purchases}</span>
                {c.orders > c.purchases && <span className="ml-1 text-xs text-zinc-500">de {c.orders} pedidos</span>}
              </td>
              <td className="hidden px-4 py-3 font-mono font-semibold text-white sm:table-cell">{brl(c.spent)}</td>
              <td className="hidden px-4 py-3 text-xs text-zinc-400 md:table-cell">{c.lastOrderAt ? ago(c.lastOrderAt) : "—"}</td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1">
                  {c.legacyOrders > 0 && <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold text-sky-300">Site antigo</span>}
                  {c.orders > c.legacyOrders && <span className="rounded-full border border-zinc-600 px-2 py-0.5 text-[11px] font-bold text-zinc-300">Sem login</span>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function AdminCustomersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const page = Math.max(Number(valueOf(params, "page")) || 1, 1);
  const guests = valueOf(params, "filter") === "guests";
  const query = { q: valueOf(params, "q"), filter: valueOf(params, "filter"), sort: valueOf(params, "sort"), page, limit: LIMIT };
  const [accounts, guestList] = await Promise.all([
    guests ? null : listCustomers(query),
    listGuestBuyers(guests ? query : { limit: 1 }),
  ]);
  const total = guests ? guestList.total : accounts!.total;
  const rows = accounts?.rows ?? [];
  const pages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="space-y-6">
      <UsersSectionTabs current="/admin/clientes" />
      <div>
        <h1 className="font-display text-3xl font-black text-white">Clientes</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {guests
            ? `${total} ${total === 1 ? "comprador" : "compradores"} sem conta na loja · pedidos sem login e importados do site antigo, agrupados por e-mail`
            : `${total} ${total === 1 ? "conta" : "contas"} · compras contam pedidos pagos, inclusive os feitos sem login com o mesmo e-mail`}
        </p>
      </div>

      {/* key: um link para outro filtro (ex.: o aviso de compradores sem conta) remonta o componente com o valor novo, em vez de ele devolver a URL antiga. */}
      <CustomersFilters key={valueOf(params, "filter")} initial={{ q: valueOf(params, "q"), filter: valueOf(params, "filter"), sort: valueOf(params, "sort") }} />

      {!guests && guestList.total > 0 && (
        <Link href="/admin/clientes?filter=guests" className="flex items-center justify-between gap-3 rounded-2xl border border-sky-500/20 bg-sky-500/5 px-4 py-3 text-sm text-sky-200 hover:border-sky-500/40">
          <span><strong className="text-white">{guestList.total} {guestList.total === 1 ? "comprador" : "compradores"} sem conta</strong> · inclui os clientes do site antigo. Quando criarem a conta com o mesmo e-mail, aparecem aqui com as compras.</span>
          <span className="shrink-0 font-bold">Ver →</span>
        </Link>
      )}

      {guests ? (
        guestList.rows.length === 0
          ? <div className="rounded-2xl border border-dashed border-zinc-700 p-12 text-center"><p className="font-display text-xl font-black text-white">Nenhum comprador sem conta</p></div>
          : <GuestBuyersTable rows={guestList.rows} />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-700 p-12 text-center">
          <p className="font-display text-xl font-black text-white">Nenhum cliente encontrado</p>
          <p className="mt-2 text-sm text-zinc-500">As contas aparecem aqui quando os clientes se cadastram na loja.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 bg-zinc-900">
              <tr>
                <th className="px-4 py-3 font-bold text-zinc-400">Cliente</th>
                <th className="px-4 py-3 font-bold text-zinc-400">Compras</th>
                <th className="hidden px-4 py-3 font-bold text-zinc-400 sm:table-cell">Total gasto</th>
                <th className="hidden px-4 py-3 font-bold text-zinc-400 md:table-cell">Último pedido</th>
                <th className="hidden px-4 py-3 font-bold text-zinc-400 lg:table-cell">Última visita</th>
                <th className="px-4 py-3 font-bold text-zinc-400">Conta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 bg-zinc-950">
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-zinc-900/50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/clientes/${c.id}`} className="group flex items-center gap-3">
                      <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-dino-red/15 text-xs font-black text-dino-red">{initials(c.name || c.email)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-white group-hover:text-dino-red">{c.name || "Sem nome"}</span>
                        <span className="block truncate text-xs text-zinc-500">{c.email}{c.phone ? ` · ${c.phone}` : ""}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono font-bold text-white">{c.purchases}</span>
                    {c.orders > c.purchases && <span className="ml-1 text-xs text-zinc-500">de {c.orders} pedidos</span>}
                  </td>
                  <td className="hidden px-4 py-3 font-mono font-semibold text-white sm:table-cell">{brl(c.spent)}</td>
                  <td className="hidden px-4 py-3 text-xs text-zinc-400 md:table-cell">{c.lastOrderAt ? ago(c.lastOrderAt) : "—"}</td>
                  <td className="hidden px-4 py-3 text-xs text-zinc-400 lg:table-cell">{c.lastSeenAt ? ago(c.lastSeenAt) : "—"}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.blocked
                        ? <span className="rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-bold text-red-400">Bloqueada</span>
                        : <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-400">Ativa</span>}
                      {!c.confirmed && <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-400">Sem confirmação</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between">
          {page > 1 ? <Link href={pageUrl(params, page - 1)} className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-300 hover:text-white">← Anterior</Link> : <span />}
          <span className="text-xs text-zinc-500">Página {page} de {pages}</span>
          {page < pages ? <Link href={pageUrl(params, page + 1)} className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-300 hover:text-white">Próxima →</Link> : <span />}
        </div>
      )}
    </div>
  );
}
