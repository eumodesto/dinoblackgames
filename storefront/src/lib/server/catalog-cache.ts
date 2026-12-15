import "server-only";
import { revalidateTag, unstable_cache } from "next/cache";

/**
 * Cache da vitrine (home, loja, produto, categorias do cabeçalho).
 *
 * As leituras públicas do catálogo passam por `cachedCatalog`: ficam guardadas por até CATALOG_REVALIDATE segundos e
 * marcadas com a etiqueta "catalog". As páginas que usam esses dados (home e produto, que são ISR) herdam a etiqueta.
 * Quando algo muda (painel salva produto, categoria, mídia, preferências de pagamento; pedido criado ou com status
 * alterado, o que mexe no estoque), `catalogChanged()` invalida tudo de uma vez e a próxima visita busca de novo.
 *
 * O carrinho e o checkout não usam este cache: preço e estoque continuam conferidos no banco na hora de comprar.
 */
export const CATALOG_TAG = "catalog";
export const CATALOG_REVALIDATE = 120;

export function cachedCatalog<A extends unknown[], R>(fn: (...args: A) => Promise<R>, key: string): (...args: A) => Promise<R> {
  return unstable_cache(fn, [key], { revalidate: CATALOG_REVALIDATE, tags: [CATALOG_TAG] });
}

/** Invalida o cache da vitrine. Fora de uma requisição do Next (scripts, testes) não faz nada. */
export function catalogChanged() {
  // memória local (30 s) das categorias ocultas, em catalog.ts
  delete (globalThis as { __dinoHiddenCategories?: unknown }).__dinoHiddenCategories;
  try {
    revalidateTag(CATALOG_TAG);
  } catch {
    // sem contexto de requisição: nada a invalidar
  }
}
