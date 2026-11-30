import "server-only";
import { env } from "./env";
import { hintSecret, openSecret, sealSecret } from "./secret-box";
import { getSql } from "./sql";

/**
 * SuperFrete configurado pelo painel (Configurações → Integrações → Frete).
 * A chave vai cifrada para store_settings e nunca volta inteira ao navegador.
 * Sem chave no painel, vale a variável SUPERFRETE_TOKEN (comportamento antigo).
 */
export const SF_SETTING = "superfrete_config";

/** Serviços cotados quando nada foi escolhido (os mesmos de antes). */
export const SF_DEFAULT_SERVICES = "1,2,17,3,33";
/** IDs consultados para montar a lista do painel: o nome e a transportadora vêm da própria resposta do SuperFrete. */
export const SF_CATALOG_SERVICES = "1,2,3,4,17,31,33";

type Sealed = { sealed: string; hint: string; updatedAt: string };

export type SfStored = {
  enabled: boolean;
  /** IDs separados por vírgula; vazio = SF_DEFAULT_SERVICES. */
  services: string;
  token?: Sealed | null;
  lastTest?: { ok: boolean; at: string; message: string } | null;
};

const DEFAULTS: SfStored = { enabled: true, services: "" };

function merge(raw: unknown): SfStored {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<SfStored>;
  const services = typeof v.services === "string" && /^\d+(,\d+)*$/.test(v.services) ? v.services : "";
  return { ...DEFAULTS, ...v, enabled: v.enabled !== false, services };
}

export async function getSfStored(): Promise<SfStored> {
  try {
    const sql = await getSql();
    const rows = await sql.query<{ value: unknown }>("select value from store_settings where key = $1 limit 1", [SF_SETTING]);
    return merge(rows[0]?.value);
  } catch {
    return DEFAULTS;
  }
}

export async function saveSfStored(value: SfStored) {
  const sql = await getSql();
  await sql.query(
    "insert into store_settings (key, value, is_public) values ($1, $2::jsonb, false) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [SF_SETTING, JSON.stringify(value)],
  );
}

export const sealSf = (plain: string): Sealed => ({ sealed: sealSecret(plain), hint: hintSecret(plain), updatedAt: new Date().toISOString() });

export function sfPublicView(s: SfStored) {
  return {
    enabled: s.enabled,
    services: s.services,
    tokenHint: s.token?.hint ?? null,
    tokenUnreadable: Boolean(s.token && openSecret(s.token.sealed) === null),
    envToken: Boolean(env.superfreteToken),
    lastTest: s.lastTest ?? null,
  };
}

export type SfRuntime = { source: "panel" | "env"; token: string; services: string };

/** Configuração em uso na cotação: chave do painel (ou a variável), desde que o SuperFrete esteja ligado. */
export async function sfRuntime(opts: { ignoreEnabled?: boolean } = {}): Promise<SfRuntime | null> {
  const s = await getSfStored();
  if (!s.enabled && !opts.ignoreEnabled) return null;
  const panel = s.token ? openSecret(s.token.sealed) : null;
  const token = panel || env.superfreteToken;
  if (!token) return null;
  return { source: panel ? "panel" : "env", token, services: s.services || SF_DEFAULT_SERVICES };
}
