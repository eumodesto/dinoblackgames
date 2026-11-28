"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { AdminSelect } from "./AdminSelect";

type Values = { q: string; filter: string; sort: string };

export const CUSTOMER_FILTERS = [
  { value: "", label: "Todos os clientes" },
  { value: "buyers", label: "Já compraram" },
  { value: "no_orders", label: "Sem pedidos" },
  { value: "active", label: "Ativos" },
  { value: "blocked", label: "Bloqueados" },
  { value: "unconfirmed", label: "E-mail não confirmado" },
  { value: "guests", label: "Compraram sem conta" },
];
export const CUSTOMER_SORTS = [
  { value: "", label: "Cadastro mais recente" },
  { value: "spent", label: "Quem mais gastou" },
  { value: "purchases", label: "Mais compras" },
  { value: "last_order", label: "Último pedido" },
  { value: "last_seen", label: "Última visita" },
  { value: "name", label: "Nome (A–Z)" },
];

/** Busca e filtros da lista de clientes; atualiza a lista sozinho (texto com pequena espera). */
export function CustomersFilters({ initial }: { initial: Values }) {
  const router = useRouter();
  const pathname = usePathname();
  const current = useSearchParams();
  const [values, setValues] = useState(initial);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const params = new URLSearchParams();
  for (const k of ["q", "filter", "sort"] as const) if (values[k]) params.set(k, values[k]);
  const query = params.toString();

  useEffect(() => {
    const shown = new URLSearchParams(current.toString());
    shown.delete("page");
    if (shown.toString() === query) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })), 300);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [query, current, pathname, router]);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3" role="search" aria-busy={pending}>
      <div className="relative min-w-[220px] flex-1">
        <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={values.q} onChange={(e) => setValues({ ...values, q: e.target.value })} placeholder="Nome, e-mail ou telefone" aria-label="Buscar cliente"
          className="h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 pl-9 pr-3 text-sm text-white outline-none focus:border-dino-red" />
      </div>
      <div className="w-[200px]"><AdminSelect value={values.filter} onValueChange={(v) => setValues({ ...values, filter: v })} options={CUSTOMER_FILTERS} aria-label="Filtrar clientes" /></div>
      <div className="w-[210px]"><AdminSelect value={values.sort} onValueChange={(v) => setValues({ ...values, sort: v })} options={CUSTOMER_SORTS} aria-label="Ordenar clientes" /></div>
      {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-600 border-t-dino-red" />}
    </div>
  );
}
