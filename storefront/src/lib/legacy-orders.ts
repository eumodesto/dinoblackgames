/**
 * Pedidos importados do site antigo (WooCommerce): número "WP-<nº antigo>" (scripts/importar-pedidos-woocommerce.mjs).
 * Contam como venda (receita, compras do cliente), mas não como conversão do site novo: não houve visita aqui.
 */
export const LEGACY_PREFIX = "WP-";

/** Condição SQL para pedido importado; `alias` é o apelido da tabela orders na consulta. */
export const isLegacySql = (alias = "o") => `${alias}.number like '${LEGACY_PREFIX}%'`;

export const isLegacyNumber = (number: string) => number.startsWith(LEGACY_PREFIX);
