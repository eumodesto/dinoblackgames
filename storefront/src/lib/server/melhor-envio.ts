import "server-only";
import { onlyDigits } from "@/lib/shipping";
import { env } from "./env";
import { hintSecret, openSecret, sealSecret } from "./secret-box";
import { getSql } from "./sql";

/**
 * Conexão com o Melhor Envio feita pelo painel (Configurações → Integrações → Frete).
 * Segredos (token, Client Secret, tokens OAuth) vão cifrados para store_settings e nunca voltam inteiros ao navegador.
 * Sem configuração no painel, vale a variável MELHOR_ENVIO_TOKEN (comportamento antigo).
 */
export const ME_SETTING = "melhor_envio_config";

export type MeEnvironment = "sandbox" | "production";
export type MeAuthMode = "token" | "oauth";
/** primary = Melhor Envio primeiro; fallback = SuperFrete primeiro; combined = as duas juntas (mais barato de cada serviço). */
export type MeRole = "primary" | "fallback" | "combined";

export const ME_BASE: Record<MeEnvironment, string> = {
  sandbox: "https://sandbox.melhorenvio.com.br",
  production: "https://melhorenvio.com.br",
};

/**
 * Escopos pedidos no OAuth: cotação, leitura da conta e leitura de etiquetas para o rastreio (busca pelo código e
 * status). Nada de comprar ou gerar etiquetas. Contas conectadas antes do rastreio precisam reconectar.
 */
export const ME_SCOPES = "shipping-calculate users-read orders-read shipping-tracking";

type Sealed = { sealed: string; hint: string; updatedAt: string };

export type MeStored = {
  enabled: boolean;
  environment: MeEnvironment;
  authMode: MeAuthMode;
  role: MeRole;
  originCep: string;
  contactEmail: string;
  /** IDs de serviço separados por vírgula; vazio = todos os que a conta tiver. */
  services: string;
  receipt: boolean;
  ownHand: boolean;
  /** Dias somados ao prazo da transportadora (tempo de separação). */
  extraDays: number;
  token?: Sealed | null;
  clientId?: string;
  clientSecret?: Sealed | null;
  oauth?: { access: Sealed; refresh: Sealed | null; expiresAt: string | null } | null;
  lastTest?: { ok: boolean; at: string; message: string } | null;
};

export const ME_DEFAULTS: MeStored = {
  enabled: false,
  environment: "sandbox",
  authMode: "token",
  role: "primary",
  originCep: "",
  contactEmail: "",
  services: "",
  receipt: false,
  ownHand: false,
  extraDays: 0,
};

const isEnv = (v: unknown): v is MeEnvironment => v === "sandbox" || v === "production";

function merge(raw: unknown): MeStored {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<MeStored>;
  return {
    ...ME_DEFAULTS,
    ...v,
    environment: isEnv(v.environment) ? v.environment : ME_DEFAULTS.environment,
    authMode: v.authMode === "oauth" ? "oauth" : "token",
    role: v.role === "fallback" || v.role === "combined" ? v.role : "primary",
    originCep: onlyDigits(String(v.originCep ?? "")).slice(0, 8),
    extraDays: Math.max(0, Math.min(30, Math.trunc(Number(v.extraDays) || 0))),
  };
}

export async function getMeStored(): Promise<MeStored> {
  try {
    const sql = await getSql();
    const rows = await sql.query<{ value: unknown }>("select value from store_settings where key = $1 limit 1", [ME_SETTING]);
    return merge(rows[0]?.value);
  } catch {
    return ME_DEFAULTS;
  }
}

export async function saveMeStored(value: MeStored) {
  const sql = await getSql();
  await sql.query(
    "insert into store_settings (key, value, is_public) values ($1, $2::jsonb, false) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [ME_SETTING, JSON.stringify(value)],
  );
}

export const seal = (plain: string): Sealed => ({ sealed: sealSecret(plain), hint: hintSecret(plain), updatedAt: new Date().toISOString() });

/** O que o painel pode ver: tudo menos os segredos (só a pista de cada um). */
export function publicView(s: MeStored) {
  return {
    enabled: s.enabled,
    environment: s.environment,
    authMode: s.authMode,
    role: s.role,
    originCep: s.originCep,
    contactEmail: s.contactEmail,
    services: s.services,
    receipt: s.receipt,
    ownHand: s.ownHand,
    extraDays: s.extraDays,
    clientId: s.clientId ?? "",
    tokenHint: s.token?.hint ?? null,
    tokenUnreadable: Boolean(s.token && openSecret(s.token.sealed) === null),
    clientSecretHint: s.clientSecret?.hint ?? null,
    oauthConnected: Boolean(s.oauth?.access),
    oauthExpiresAt: s.oauth?.expiresAt ?? null,
    lastTest: s.lastTest ?? null,
  };
}

export type MeRuntime = {
  source: "panel" | "env";
  environment: MeEnvironment | "env";
  base: string;
  token: string;
  role: MeRole | "env";
  originCep: string;
  userAgent: string;
  services: string;
  receipt: boolean;
  ownHand: boolean;
  extraDays: number;
};

export function userAgentFor(email: string) {
  const e = email.trim();
  return e ? `DinoBlack Games (${e})` : env.shippingUserAgent;
}

// ---------------------------------------------------------------- OAuth
type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; message?: string; error?: string; error_description?: string };

async function tokenRequest(base: string, body: Record<string, string>, userAgent: string): Promise<TokenResponse & { ok: boolean; status: number }> {
  const res = await fetch(`${base}/oauth/token`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": userAgent },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as TokenResponse;
  return { ...data, ok: res.ok, status: res.status };
}

/** Troca o `code` do retorno do Melhor Envio pelos tokens e guarda cifrados. */
export async function exchangeOauthCode(code: string, redirectUri: string) {
  const s = await getMeStored();
  const secret = s.clientSecret ? openSecret(s.clientSecret.sealed) : null;
  if (!s.clientId || !secret) throw new Error("Salve o Client ID e o Secret antes de conectar.");
  const r = await tokenRequest(ME_BASE[s.environment], {
    grant_type: "authorization_code",
    client_id: s.clientId,
    client_secret: secret,
    redirect_uri: redirectUri,
    code,
  }, userAgentFor(s.contactEmail));
  if (!r.ok || !r.access_token) throw new Error(r.error_description || r.message || r.error || `Melhor Envio respondeu ${r.status}`);
  await saveMeStored({ ...s, oauth: oauthFrom(r) });
}

function oauthFrom(r: TokenResponse): NonNullable<MeStored["oauth"]> {
  return {
    access: seal(r.access_token!),
    refresh: r.refresh_token ? seal(r.refresh_token) : null,
    expiresAt: r.expires_in ? new Date(Date.now() + r.expires_in * 1000).toISOString() : null,
  };
}

/** Renova o token OAuth (vale 30 dias; o refresh vale 45). Devolve o novo access_token ou null. */
async function refreshOauth(s: MeStored): Promise<string | null> {
  const refresh = s.oauth?.refresh ? openSecret(s.oauth.refresh.sealed) : null;
  const secret = s.clientSecret ? openSecret(s.clientSecret.sealed) : null;
  if (!refresh || !secret || !s.clientId) return null;
  const r = await tokenRequest(ME_BASE[s.environment], {
    grant_type: "refresh_token",
    refresh_token: refresh,
    client_id: s.clientId,
    client_secret: secret,
  }, userAgentFor(s.contactEmail));
  if (!r.ok || !r.access_token) {
    console.error("[melhor-envio] não foi possível renovar o token:", r.status);
    return null;
  }
  await saveMeStored({ ...s, oauth: oauthFrom(r) });
  return r.access_token;
}

let refreshing: Promise<string | null> | null = null;

async function oauthAccess(s: MeStored, force = false): Promise<string | null> {
  const access = s.oauth?.access ? openSecret(s.oauth.access.sealed) : null;
  const exp = s.oauth?.expiresAt ? Date.parse(s.oauth.expiresAt) : NaN;
  // Renova com 2 dias de folga ou quando a API recusou o token.
  const stale = force || (Number.isFinite(exp) && exp - Date.now() < 2 * 86_400_000);
  if (access && !stale) return access;
  refreshing ??= refreshOauth(s).finally(() => { refreshing = null; });
  return (await refreshing) ?? (force ? null : access);
}

/** Configuração em uso na cotação: painel (se ativo e com credencial) ou variável de ambiente. */
export async function meRuntime(opts: { forceRefresh?: boolean; ignoreEnabled?: boolean } = {}): Promise<MeRuntime | null> {
  const s = await getMeStored();
  if (s.enabled || opts.ignoreEnabled) {
    const token = s.authMode === "oauth"
      ? await oauthAccess(s, opts.forceRefresh)
      : s.token ? openSecret(s.token.sealed) : null;
    if (token) {
      return {
        source: "panel",
        environment: s.environment,
        base: ME_BASE[s.environment],
        token,
        role: s.role,
        originCep: s.originCep,
        userAgent: userAgentFor(s.contactEmail),
        services: s.services,
        receipt: s.receipt,
        ownHand: s.ownHand,
        extraDays: s.extraDays,
      };
    }
  }
  if (!env.melhorEnvioToken) return null;
  return {
    source: "env",
    environment: "env",
    base: env.melhorEnvioApiBase,
    token: env.melhorEnvioToken,
    role: "env",
    originCep: "",
    userAgent: env.shippingUserAgent,
    services: "1,2,18",
    receipt: false,
    ownHand: false,
    extraDays: 0,
  };
}

/** Renova o OAuth depois de um 401 (só faz algo no modo OAuth do painel). */
export async function meRuntimeAfter401(current: MeRuntime): Promise<MeRuntime | null> {
  if (current.source !== "panel") return null;
  const s = await getMeStored();
  if (s.authMode !== "oauth") return null;
  return meRuntime({ forceRefresh: true });
}

/** Conta ligada ao token (GET /api/v2/me). Só informativo: falha não invalida a conexão. */
export async function meAccount(rt: MeRuntime): Promise<string | null> {
  try {
    const res = await fetch(`${rt.base}/api/v2/me`, {
      headers: { Accept: "application/json", Authorization: `Bearer ${rt.token}`, "User-Agent": rt.userAgent },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const d = (await res.json()) as { firstname?: string; lastname?: string; email?: string };
    const name = [d.firstname, d.lastname].filter(Boolean).join(" ").trim();
    return name || null;
  } catch {
    return null;
  }
}
