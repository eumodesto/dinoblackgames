/** Query string das listas do admin: filtros + aba (?aba=), comparadas sem depender da ordem. */

/** Põe a aba atual na query dos filtros. */
export function withTab(query: string, tab: string | null) {
  if (!tab) return query;
  const params = new URLSearchParams(query);
  params.set("aba", tab);
  return params.toString();
}

/** A URL atual já mostra essa query? (a ordem dos parâmetros não importa) */
export function sameQuery(shown: URLSearchParams, query: string) {
  const sorted = (p: URLSearchParams) => { const c = new URLSearchParams(p); c.sort(); return c.toString(); };
  return sorted(shown) === sorted(new URLSearchParams(query));
}
