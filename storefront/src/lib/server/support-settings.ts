import "server-only";
import { DEFAULT_SUPPORT, normalizeSupport, type SupportSettings } from "@/lib/support";
import { CheckoutError } from "./checkout";
import { getSql } from "./sql";

const KEY = "support";
const g = globalThis as unknown as { __dinoSupport?: { at: number; value: SupportSettings } };

/** Canais de atendimento (Configurações → Suporte). Sem nada salvo, usa o WhatsApp fixo da loja. */
export async function getSupportSettings(): Promise<SupportSettings> {
  const cached = g.__dinoSupport;
  if (cached && Date.now() - cached.at < 15_000) return cached.value;
  let value = DEFAULT_SUPPORT;
  try {
    const sql = await getSql();
    const rows = await sql.query<{ value: unknown }>("select value from store_settings where key = $1 limit 1", [KEY]);
    if (rows[0]?.value) value = normalizeSupport(rows[0].value);
  } catch {
    // banco indisponível: segue com o padrão
  }
  g.__dinoSupport = { at: Date.now(), value };
  return value;
}

export async function saveSupportSettings(raw: unknown): Promise<SupportSettings> {
  const value = normalizeSupport(raw);
  if (value.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) throw new CheckoutError("E-mail de suporte inválido.");
  if (value.whatsapp && value.whatsapp.length < 12) throw new CheckoutError("Informe o WhatsApp com DDD (ex.: 61 99292-6551).");
  const sql = await getSql();
  await sql.query(
    "insert into store_settings (key, value, is_public) values ($1, $2::jsonb, false) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [KEY, JSON.stringify(value)],
  );
  g.__dinoSupport = { at: Date.now(), value };
  return value;
}
