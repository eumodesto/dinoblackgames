import "server-only";
import { MP_DEFAULTS, mergeMpSettings, type MpEnvironment, type MpSettings } from "@/lib/mp-config";
import { env, mpMode } from "./env";
import { hintSecret, openSecret, sealSecret } from "./secret-box";
import { getSql } from "./sql";

/**
 * Configuração do Mercado Pago num único registro de store_settings:
 *   - preferências do checkout (meios, parcelas, nome na fatura...) — ver src/lib/mp-config.ts;
 *   - `gateway`: credenciais digitadas no painel, um par por ambiente (teste e produção), com os segredos
 *     cifrados por secret-box. Trocar de ambiente não apaga as chaves do outro.
 * Sem credenciais ativas no painel, valem as variáveis de ambiente (MP_MODE, MP_ACCESS_TOKEN...), como antes.
 */
const KEY = "mercadopago_config";

type Sealed = { sealed: string; hint: string; updatedAt: string };
export type MpEnvCredentials = { publicKey: string; accessToken: Sealed | null; webhookSecret: Sealed | null };
export type MpGateway = {
  /** Usar as credenciais do painel. Desligado = variáveis de ambiente. */
  enabled: boolean;
  environment: MpEnvironment;
  test: MpEnvCredentials;
  production: MpEnvCredentials;
  lastTest?: { ok: boolean; at: string; message: string; environment: MpEnvironment } | null;
};

const EMPTY_CREDS: MpEnvCredentials = { publicKey: "", accessToken: null, webhookSecret: null };
export const GATEWAY_DEFAULTS: MpGateway = { enabled: false, environment: "test", test: EMPTY_CREDS, production: EMPTY_CREDS, lastTest: null };

const isSealed = (v: unknown): v is Sealed => Boolean(v && typeof v === "object" && typeof (v as Sealed).sealed === "string");

function mergeCreds(raw: unknown): MpEnvCredentials {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<MpEnvCredentials>;
  return {
    publicKey: typeof v.publicKey === "string" ? v.publicKey.trim().slice(0, 200) : "",
    accessToken: isSealed(v.accessToken) ? v.accessToken : null,
    webhookSecret: isSealed(v.webhookSecret) ? v.webhookSecret : null,
  };
}

function mergeGateway(raw: unknown): MpGateway {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<MpGateway>;
  return {
    enabled: v.enabled === true,
    environment: v.environment === "production" ? "production" : "test",
    test: mergeCreds(v.test),
    production: mergeCreds(v.production),
    lastTest: v.lastTest && typeof v.lastTest === "object" ? v.lastTest : null,
  };
}

/** Lê o registro bruto (tolerando valor gravado como texto JSON). */
async function readRaw(): Promise<Record<string, unknown> | null> {
  const sql = await getSql();
  const rows = await sql.query<{ value: unknown }>("select value from store_settings where key = $1 limit 1", [KEY]);
  let value = rows[0]?.value ?? null;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

async function writeRaw(value: Record<string, unknown>) {
  memo.__dinoMpSettings = undefined;
  const sql = await getSql();
  await sql.query(
    "insert into store_settings (key, value, is_public) values ($1, $2::jsonb, false) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [KEY, JSON.stringify(value)],
  );
}

// Cache curto das preferências: as vitrines calculam parcelas várias vezes por página e cada cálculo lia o banco.
// Só as preferências (meios e parcelas); as credenciais (getMpGateway) continuam lidas na hora.
const SETTINGS_TTL_MS = 15_000;
const memo = globalThis as unknown as { __dinoMpSettings?: { at: number; value: Promise<MpSettings> } };

/** Preferências do Mercado Pago. Sem banco ou sem registro, valem os padrões (Pix, crédito e débito, 10x). */
export async function getMpSettings(): Promise<MpSettings> {
  const cached = memo.__dinoMpSettings;
  if (cached && Date.now() - cached.at < SETTINGS_TTL_MS) return cached.value;
  const value = readRaw()
    .then((raw) => (raw ? mergeMpSettings(raw) : MP_DEFAULTS))
    .catch(() => MP_DEFAULTS);
  memo.__dinoMpSettings = { at: Date.now(), value };
  return value;
}

/** Salva só as preferências, mantendo as credenciais. */
export async function saveMpSettings(settings: MpSettings) {
  const raw = (await readRaw()) ?? {};
  await writeRaw({ ...raw, ...settings });
}

export async function getMpGateway(): Promise<MpGateway> {
  try {
    return mergeGateway((await readRaw())?.gateway);
  } catch {
    return GATEWAY_DEFAULTS;
  }
}

/** Salva só as credenciais, mantendo as preferências. */
export async function saveMpGateway(gateway: MpGateway) {
  const raw = (await readRaw()) ?? {};
  await writeRaw({ ...raw, gateway });
}

export const sealValue = (plain: string): Sealed => ({ sealed: sealSecret(plain), hint: hintSecret(plain), updatedAt: new Date().toISOString() });
const open = (s: Sealed | null) => (s ? openSecret(s.sealed) : null);

/** O que o painel pode ver: a Public Key (é pública) e só a pista dos segredos. */
export function gatewayPublicView(g: MpGateway) {
  const side = (c: MpEnvCredentials) => ({
    publicKey: c.publicKey,
    accessTokenHint: c.accessToken?.hint ?? null,
    accessTokenUnreadable: Boolean(c.accessToken && open(c.accessToken) === null),
    webhookSecretHint: c.webhookSecret?.hint ?? null,
    webhookSecretUnreadable: Boolean(c.webhookSecret && open(c.webhookSecret) === null),
    updatedAt: c.accessToken?.updatedAt ?? null,
  });
  return { enabled: g.enabled, environment: g.environment, test: side(g.test), production: side(g.production), lastTest: g.lastTest ?? null };
}
export type MpGatewayView = ReturnType<typeof gatewayPublicView>;

// ---------------------------------------------------------------------------- credenciais em uso
export type MpRuntime = {
  /** De onde vieram as credenciais. */
  source: "panel" | "env";
  /** simulated = nenhuma chamada ao Mercado Pago (só pelas variáveis, MP_MODE != live). */
  mode: "simulated" | "live";
  /** Ambiente do painel; "env" quando vem das variáveis (o ambiente é o da credencial). */
  environment: MpEnvironment | "env";
  accessToken: string;
  publicKey: string;
  /** Segredo do webhook do ambiente em uso. */
  webhookSecret: string;
  /** Todos os segredos conhecidos (painel, dos dois ambientes, e variável): o webhook aceita qualquer um deles. */
  webhookSecrets: string[];
  apiBase: string;
};

function credsOf(c: MpEnvCredentials) {
  return { accessToken: open(c.accessToken) ?? "", publicKey: c.publicKey, webhookSecret: open(c.webhookSecret) ?? "" };
}

/**
 * Credenciais que o checkout usa agora.
 * Painel ativo e com Access Token + Public Key no ambiente escolhido → chamadas reais com essas chaves
 * (no ambiente de teste ninguém é cobrado). Senão, variáveis de ambiente, com MP_MODE decidindo entre simulado e live.
 * `ignoreEnabled` serve ao teste de conexão do painel antes de ativar.
 */
export async function getMpRuntime(opts: { ignoreEnabled?: boolean } = {}): Promise<MpRuntime> {
  const g = await getMpGateway();
  const panelSecrets = [credsOf(g.test).webhookSecret, credsOf(g.production).webhookSecret];
  const webhookSecrets = [...new Set([...panelSecrets, env.mpWebhookSecret].filter(Boolean))];
  if (g.enabled || opts.ignoreEnabled) {
    const c = credsOf(g[g.environment]);
    if (c.accessToken && c.publicKey) {
      return {
        source: "panel",
        mode: "live",
        environment: g.environment,
        accessToken: c.accessToken,
        publicKey: c.publicKey,
        webhookSecret: c.webhookSecret || env.mpWebhookSecret,
        webhookSecrets,
        apiBase: env.mpApiBase,
      };
    }
  }
  return {
    source: "env",
    mode: mpMode(),
    environment: "env",
    accessToken: env.mpAccessToken,
    publicKey: env.mpPublicKey,
    webhookSecret: env.mpWebhookSecret,
    webhookSecrets,
    apiBase: env.mpApiBase,
  };
}

/** Pagamento de produção (cobrança real)? Teste do painel e modo simulado não contam. */
export const isRealMoney = (rt: MpRuntime) => rt.mode === "live" && rt.environment !== "test";

/**
 * O checkout pode receber? Banco em memória só no simulado. Para dinheiro real exigimos webhook assinado e HTTPS;
 * no ambiente de teste do painel bastam as chaves (o status também é conferido quando o cliente volta à tela).
 */
export async function checkoutReadiness(rt?: MpRuntime) {
  const r = rt ?? (await getMpRuntime());
  const db = Boolean(env.databaseUrl) || (r.mode === "simulated" && env.localDb);
  const keys = Boolean(r.accessToken) && Boolean(r.publicKey);
  const payments =
    r.mode === "simulated" ||
    (r.environment === "test" ? keys : keys && Boolean(r.webhookSecret) && env.siteUrl.startsWith("https://"));
  const shipping = Boolean(env.superfreteToken || env.melhorEnvioToken);
  return { db, payments, shipping, ok: db && payments };
}
