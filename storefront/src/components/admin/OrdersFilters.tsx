"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { AdminSelect, type SelectOption } from "./AdminSelect";
import { sameQuery, withTab } from "@/lib/admin-query";

export type OrdersFilterValues = { q: string; status: string; payment: string; carrier: string; from: string; to: string; origem: string; limit: string };

type Props = {
  initial: OrdersFilterValues;
  statusOptions: SelectOption[];
  paymentOptions: SelectOption[];
  originOptions: SelectOption[];
  pageSizes: number[];
};

const KEYS: (keyof OrdersFilterValues)[] = ["q", "status", "payment", "carrier", "from", "to", "origem", "limit"];
/** Filtros que ficam no painel recolhível (a busca e "por página" ficam sempre à vista). */
const PANEL: (keyof OrdersFilterValues)[] = ["status", "payment", "origem", "carrier", "from", "to"];
const EMPTY: OrdersFilterValues = { q: "", status: "", payment: "", carrier: "", from: "", to: "", origem: "", limit: "" };

function toQuery(values: OrdersFilterValues) {
  const params = new URLSearchParams();
  for (const key of KEYS) if (values[key]) params.set(key, values[key]);
  return params.toString();
}

/**
 * Filtros de pedidos sem botão "Filtrar": a lista se atualiza sozinha enquanto os campos são preenchidos
 * (texto com pequena espera para não consultar a cada tecla; selects e datas na hora).
 * Compacto: busca, "Filtros" (abre o painel com status, pagamento, transportadora e datas), por página e exportar.
 */
export function OrdersFilters({ initial, statusOptions, paymentOptions, originOptions, pageSizes }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const current = useSearchParams();
  const [values, setValues] = useState(initial);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = PANEL.filter((k) => values[k]).length;
  // Chegou com filtro do painel na URL (ex.: link "Ver pedidos" do dashboard): mostra o painel aberto.
  const [open, setOpen] = useState(() => PANEL.some((k) => initial[k]));

  // A aba da lista (?aba=) não é um filtro daqui, mas segue na URL quando os filtros mudam.
  const query = withTab(toQuery(values), current.get("aba"));
  const set = (key: keyof OrdersFilterValues) => (value: string) => setValues((old) => ({ ...old, [key]: value }));

  useEffect(() => {
    // O que já está na URL (sem a página) não precisa ser buscado de novo.
    const shown = new URLSearchParams(current.toString());
    shown.delete("page");
    if (sameQuery(shown, query)) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
    }, 300);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [query, current, pathname, router]);

  const text = "h-11 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-dino-red";
  const exportQuery = withTab(toQuery({ ...values, limit: "" }), current.get("aba"));

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3" role="search" aria-busy={pending}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input name="q" value={values.q} onChange={(event) => set("q")(event.target.value)} placeholder="Pedido, cliente, e-mail ou SKU" aria-label="Buscar pedido" className={`${text} w-full pl-9`} />
        </div>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="orders-filters-panel"
          className={`inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-bold transition ${open || active ? "border-dino-red/60 bg-dino-red/10 text-white" : "border-zinc-700 text-zinc-300 hover:border-zinc-500 hover:text-white"}`}>
          <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
          Filtros
          {active > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-dino-red px-1.5 text-[11px] text-white">{active}</span>}
          <svg aria-hidden viewBox="0 0 12 12" className={`h-3 w-3 transition ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 4.5l3 3 3-3" /></svg>
        </button>
        <div className="w-[150px]">
          <AdminSelect value={values.limit || "25"} onValueChange={(v) => set("limit")(v === "25" ? "" : v)} aria-label="Pedidos por página"
            options={pageSizes.map((n) => ({ value: String(n), label: `${n} por página` }))} />
        </div>
        <a href={`/api/admin/orders/export${exportQuery ? `?${exportQuery}` : ""}`} className="inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-700/60 px-4 text-sm font-bold text-emerald-300 hover:border-emerald-500 hover:text-emerald-200">
          <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg>
          CSV
        </a>
        {(active > 0 || values.q) && (
          <Link href="/admin/pedidos" onClick={() => setValues({ ...EMPTY, limit: values.limit })} className="h-11 px-2 text-sm font-semibold leading-[44px] text-zinc-400 hover:text-white">Limpar</Link>
        )}
        <p className="gd-filter-status sr-only" role="status" aria-live="polite">{pending ? "Atualizando…" : ""}</p>
        {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-600 border-t-dino-red" />}
      </div>

      <div id="orders-filters-panel" hidden={!open} className="mt-3 grid gap-2 border-t border-zinc-800 pt-3 md:grid-cols-2 xl:grid-cols-6">
        <AdminSelect options={statusOptions} value={values.status} onValueChange={set("status")} aria-label="Filtrar por status" />
        <AdminSelect options={paymentOptions} value={values.payment} onValueChange={set("payment")} aria-label="Filtrar por pagamento" />
        <AdminSelect options={originOptions} value={values.origem} onValueChange={set("origem")} aria-label="Filtrar por origem do pedido" />
        <input name="carrier" value={values.carrier} onChange={(event) => set("carrier")(event.target.value)} placeholder="Transportadora" aria-label="Transportadora" className={text} />
        <div className="flex gap-2 xl:col-span-2">
          <input type="date" name="from" value={values.from} onChange={(event) => set("from")(event.target.value)} aria-label="De" className={`${text} min-w-0 flex-1`} />
          <input type="date" name="to" value={values.to} onChange={(event) => set("to")(event.target.value)} aria-label="Até" className={`${text} min-w-0 flex-1`} />
        </div>
      </div>
    </div>
  );
}
