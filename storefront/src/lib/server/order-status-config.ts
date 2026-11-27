import "server-only";
import { defaultStatusConfig, normalizeStatusConfig, type StatusConfig } from "@/lib/order-status-config";
import { getSql } from "./sql";

const KEY = "order_statuses";
const g = globalThis as unknown as { __dinoStatusConfig?: { at: number; value: StatusConfig } };

/** Configuração dos status (Configurações → Status do pedido). Cache curto: é lida em cada lista, e-mail e página de pedido. */
export async function getStatusConfig(): Promise<StatusConfig> {
  const cached = g.__dinoStatusConfig;
  if (cached && Date.now() - cached.at < 15_000) return cached.value;
  let value = defaultStatusConfig();
  try {
    const sql = await getSql();
    const rows = await sql.query<{ value: unknown }>("select value from store_settings where key = $1 limit 1", [KEY]);
    if (rows[0]?.value) value = normalizeStatusConfig(rows[0].value);
  } catch {
    // banco indisponível: segue com o padrão
  }
  g.__dinoStatusConfig = { at: Date.now(), value };
  return value;
}

export async function saveStatusConfig(raw: unknown): Promise<StatusConfig> {
  const value = normalizeStatusConfig(raw);
  const sql = await getSql();
  await sql.query(
    "insert into store_settings (key, value, is_public) values ($1, $2::jsonb, false) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [KEY, JSON.stringify(value)],
  );
  g.__dinoStatusConfig = { at: Date.now(), value };
  return value;
}
