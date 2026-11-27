import "server-only";
import { getSql } from "./sql";

const g = globalThis as unknown as { __dinoVariantSupport?: { at: number; value: boolean } };

/**
 * O banco já tem preço do Pix e imagem por variação (migration 20261125000018)? Enquanto não tiver, o painel esconde
 * esses campos e as consultas não pedem as colunas novas, então a loja continua funcionando como antes.
 * O "sim" fica em cache; o "não" é revisto a cada minuto.
 */
export async function variantExtrasSupported(): Promise<boolean> {
  const cached = g.__dinoVariantSupport;
  if (cached && (cached.value || Date.now() - cached.at < 60_000)) return cached.value;
  let value = false;
  try {
    const sql = await getSql();
    const rows = await sql.query("select 1 as ok from information_schema.columns where table_schema = 'public' and table_name = 'product_variants' and column_name = 'cash_price' limit 1");
    value = rows.length > 0;
  } catch {
    value = false;
  }
  g.__dinoVariantSupport = { at: Date.now(), value };
  return value;
}

const g3 = globalThis as unknown as { __dinoMediaOption?: { at: number; value: boolean } };

/**
 * O banco já tem galeria por cor (migration 20261128000022: products.image_option e product_media.option_value)?
 * Sem ela, o painel esconde as abas de cor e a loja mostra a galeria única de sempre.
 */
export async function mediaOptionSupported(): Promise<boolean> {
  const cached = g3.__dinoMediaOption;
  if (cached && (cached.value || Date.now() - cached.at < 60_000)) return cached.value;
  let value = false;
  try {
    const sql = await getSql();
    const rows = await sql.query("select 1 as ok from information_schema.columns where table_schema = 'public' and table_name = 'product_media' and column_name = 'option_value' limit 1");
    value = rows.length > 0;
  } catch {
    value = false;
  }
  g3.__dinoMediaOption = { at: Date.now(), value };
  return value;
}

const g2 = globalThis as unknown as { __dinoOptionTypes?: { at: number; value: boolean } };

/**
 * O banco já tem tipo de campo, cor exata e acréscimo por valor (migration 20261127000021)?
 * Sem ela, o painel esconde esses controles e as consultas não pedem as colunas novas.
 */
export async function optionTypesSupported(): Promise<boolean> {
  const cached = g2.__dinoOptionTypes;
  if (cached && (cached.value || Date.now() - cached.at < 60_000)) return cached.value;
  let value = false;
  try {
    const sql = await getSql();
    const rows = await sql.query("select 1 as ok from information_schema.columns where table_schema = 'public' and table_name = 'product_option_values' and column_name = 'price_delta' limit 1");
    value = rows.length > 0;
  } catch {
    value = false;
  }
  g2.__dinoOptionTypes = { at: Date.now(), value };
  return value;
}
