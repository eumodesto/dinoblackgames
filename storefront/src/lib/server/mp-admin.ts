import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { signatureManifest } from "./mp";
import type { MpRuntime } from "./mp-settings";
import { getSql } from "./sql";

export type CredentialKind = "test" | "app_usr" | "unknown";
export type Credentials = {
  mode: "simulated" | "live";
  source: MpRuntime["source"];
  environment: MpRuntime["environment"];
  accessToken: { set: boolean; kind: CredentialKind };
  publicKey: { set: boolean; kind: CredentialKind; hint: string };
  webhookSecret: { set: boolean };
  siteUrl: { value: string; https: boolean };
  database: boolean;
};

const kindOf = (value: string): CredentialKind => (value.startsWith("TEST-") ? "test" : value.startsWith("APP_USR-") ? "app_usr" : "unknown");

/** Só o status das credenciais em uso: nenhum valor secreto sai do servidor. */
export function readCredentials(rt: MpRuntime, siteUrl: string, database: boolean): Credentials {
  const pub = rt.publicKey;
  return {
    mode: rt.mode,
    source: rt.source,
    environment: rt.environment,
    accessToken: { set: Boolean(rt.accessToken), kind: kindOf(rt.accessToken) },
    publicKey: { set: Boolean(pub), kind: kindOf(pub), hint: pub ? `${pub.slice(0, 12)}…` : "" },
    webhookSecret: { set: Boolean(rt.webhookSecret) },
    siteUrl: { value: siteUrl, https: siteUrl.startsWith("https://") },
    database,
  };
}

export type BrandInfo = { id: string; name: string; type: "credit_card" | "debit_card" | "pix"; thumbnail: string | null };
export type Connection = {
  state: "connected" | "missing" | "invalid" | "unreachable";
  message: string;
  checkedAt: string;
  account?: { id: string; nickname: string; siteId: string };
  brands: BrandInfo[];
  /** true quando a lista veio de um padrão de referência, não da conta. */
  brandsFromReference: boolean;
  /** Conferência da Public Key (null = não havia chave para conferir). */
  publicKey?: { ok: boolean; message: string } | null;
  /** Avisos que não derrubam a conexão (ex.: credencial com cara de teste no ambiente de produção). */
  warnings?: string[];
};

const REFERENCE_BRANDS: BrandInfo[] = [
  { id: "visa", name: "Visa", type: "credit_card", thumbnail: null },
  { id: "master", name: "Mastercard", type: "credit_card", thumbnail: null },
  { id: "elo", name: "Elo", type: "credit_card", thumbnail: null },
  { id: "amex", name: "American Express", type: "credit_card", thumbnail: null },
  { id: "hipercard", name: "Hipercard", type: "credit_card", thumbnail: null },
  { id: "debvisa", name: "Visa Débito", type: "debit_card", thumbnail: null },
  { id: "debmaster", name: "Mastercard Débito", type: "debit_card", thumbnail: null },
  { id: "debelo", name: "Elo Débito", type: "debit_card", thumbnail: null },
  { id: "pix", name: "Pix", type: "pix", thumbnail: null },
];

async function mpGet<T>(rt: MpRuntime, path: string, auth = true): Promise<{ status: number; data: T | null }> {
  const res = await fetch(`${rt.apiBase}${path}`, {
    headers: auth ? { Authorization: `Bearer ${rt.accessToken}` } : {},
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const data = (await res.json().catch(() => null)) as T | null;
  return { status: res.status, data };
}

/** Confere a conta e as bandeiras aceitas com chamadas de LEITURA à API (nada é cobrado nem alterado no Mercado Pago). */
export async function checkConnection(rt: MpRuntime): Promise<Connection> {
  const checkedAt = new Date().toISOString();
  const base = { checkedAt, brands: REFERENCE_BRANDS, brandsFromReference: true };
  if (!rt.accessToken) {
    return { ...base, state: "missing", message: rt.source === "panel" ? "Salve o Access Token deste ambiente." : "Nenhum Access Token: salve as credenciais no painel ou defina MP_ACCESS_TOKEN." };
  }
  try {
    const me = await mpGet<{ id?: number; nickname?: string; site_id?: string; message?: string }>(rt, "/users/me");
    if (me.status === 401 || me.status === 403) return { ...base, state: "invalid", message: "O Mercado Pago recusou o Access Token. Gere um novo em Suas integrações → Credenciais." };
    if (me.status >= 400 || !me.data?.id) return { ...base, state: "unreachable", message: `O Mercado Pago respondeu ${me.status}. Tente de novo em instantes.` };
    const account = { id: String(me.data.id), nickname: me.data.nickname ?? "—", siteId: me.data.site_id ?? "—" };

    let brands = REFERENCE_BRANDS;
    let fromReference = true;
    const pm = await mpGet<{ id: string; name: string; payment_type_id: string; status?: string; thumbnail?: string; secure_thumbnail?: string }[]>(rt, "/v1/payment_methods").catch(() => null);
    if (pm && pm.status === 200 && Array.isArray(pm.data)) {
      const wanted = new Set(["credit_card", "debit_card"]);
      const fromApi = pm.data
        .filter((m) => m.status !== "deactive" && (wanted.has(m.payment_type_id) || m.id === "pix"))
        .map<BrandInfo>((m) => ({ id: m.id, name: m.name, type: m.id === "pix" ? "pix" : (m.payment_type_id as "credit_card" | "debit_card"), thumbnail: m.secure_thumbnail ?? m.thumbnail ?? null }));
      if (fromApi.length > 0) {
        brands = fromApi;
        fromReference = false;
      }
    }
    const publicKey = await checkPublicKey(rt);
    const warnings: string[] = [];
    if (rt.environment === "production" && kindOf(rt.accessToken) === "test") {
      warnings.push("O Access Token tem o prefixo de credencial de teste, mas o ambiente escolhido é Produção: nenhum pagamento seria real.");
    }
    return { checkedAt, state: "connected", message: "Conta conectada.", account, brands, brandsFromReference: fromReference, publicKey, warnings };
  } catch {
    return { ...base, state: "unreachable", message: "Não foi possível falar com o Mercado Pago (sem resposta). Confira a conexão do servidor." };
  }
}

/**
 * A Public Key é usada no navegador pelo Brick; uma chave errada só apareceria no checkout. Conferimos com a mesma
 * chamada pública que o SDK faz (tipos de documento com ?public_key=), sem Access Token. Não prova que a chave é do
 * mesmo par do Access Token: isso a API não expõe.
 */
async function checkPublicKey(rt: MpRuntime): Promise<Connection["publicKey"]> {
  if (!rt.publicKey) return null;
  try {
    const r = await mpGet<unknown>(rt, `/v1/identification_types?public_key=${encodeURIComponent(rt.publicKey)}`, false);
    if (r.status === 200) return { ok: true, message: "Public Key aceita pelo Mercado Pago." };
    if (r.status >= 400 && r.status < 500) return { ok: false, message: "O Mercado Pago não reconheceu a Public Key. Copie de novo em Suas integrações → Credenciais (mesmo ambiente do Access Token)." };
    return { ok: false, message: `Não foi possível conferir a Public Key (resposta ${r.status}).` };
  } catch {
    return { ok: false, message: "Não foi possível conferir a Public Key (sem resposta)." };
  }
}

/** Guarda o resultado na tabela de integrações (status que aparece no painel). */
export async function recordConnection(connection: Connection, rt: MpRuntime) {
  try {
    const sql = await getSql();
    const real = rt.mode === "live" && rt.environment !== "test";
    const status = connection.state === "connected" ? (real ? "active" : "sandbox") : connection.state === "missing" ? "not_configured" : "failing";
    const where = rt.source === "panel" ? `painel, ${rt.environment === "production" ? "produção" : "teste"}` : `variáveis, modo ${rt.mode}`;
    const notes = connection.state === "connected" ? `Conta ${connection.account?.id} (${connection.account?.nickname}). Credenciais: ${where}.` : connection.message;
    await sql.query(
      `insert into integrations (domain, provider, status, owner_name, last_checked_at, notes)
       values ('payments', 'mercadopago', $1::integration_status, 'Mercado Pago', now(), $2)
       on conflict (domain) do update set provider = 'mercadopago', status = excluded.status, last_checked_at = now(), notes = excluded.notes`,
      [status, notes],
    );
  } catch {
    // sem banco: o painel só não guarda o histórico
  }
}

export type Dashboard = {
  stats: { method: string; status: string; n: number; total: number }[];
  events: { id: string; eventType: string; status: string; error: string | null; receivedAt: string; order: string | null }[];
  lastReceivedAt: string | null;
  pendingAlerts: number;
  integration: { status: string; lastCheckedAt: string | null; notes: string | null } | null;
};

/** Números dos últimos 30 dias e as últimas notificações recebidas. Sem banco, devolve null. */
export async function loadDashboard(): Promise<Dashboard | null> {
  try {
    const sql = await getSql();
    const stats = await sql.query<{ method: string; status: string; n: number; total: number }>(
      `select case when method = 'credit_card' and coalesce(provider_data ->> 'methodId', '') like 'deb%' then 'debit_card' else method::text end as method,
              status::text as status, count(*)::int as n, coalesce(sum(amount), 0)::float8 as total
       from payments where provider = 'mercadopago' and created_at > now() - interval '30 days' group by 1, 2`,
    );
    const events = await sql.query<{ id: string; event_type: string; status: string; error: string | null; received_at: string | Date; payload: { order?: string } | null }>(
      "select id, event_type, status, error, received_at, payload from integration_events where provider = 'mercadopago' order by received_at desc limit 12",
    );
    const [alerts] = await sql.query<{ n: number }>(
      "select count(*)::int as n from admin_notifications where kind in ('pagamento_divergente', 'pagamento_pedido_cancelado', 'pagamento_estornado') and coalesce(is_read, false) = false",
    ).catch(() => [{ n: 0 }]);
    const [integration] = await sql.query<{ status: string; last_checked_at: string | Date | null; notes: string | null }>(
      "select status::text as status, last_checked_at, notes from integrations where domain = 'payments' limit 1",
    ).catch(() => []);
    return {
      stats,
      events: events.map((e) => ({ id: e.id, eventType: e.event_type, status: e.status, error: e.error, receivedAt: new Date(e.received_at).toISOString(), order: e.payload?.order ?? null })),
      lastReceivedAt: events[0] ? new Date(events[0].received_at).toISOString() : null,
      pendingAlerts: alerts?.n ?? 0,
      integration: integration ? { status: integration.status, lastCheckedAt: integration.last_checked_at ? new Date(integration.last_checked_at).toISOString() : null, notes: integration.notes } : null,
    };
  } catch {
    return null;
  }
}

/** Envia ao nosso próprio webhook uma notificação assinada com o segredo configurado, para provar que a assinatura e a rota funcionam. */
export async function testWebhook(origin: string, rt: MpRuntime): Promise<{ ok: boolean; status: number; message: string }> {
  const dataId = "100000001";
  const requestId = `teste-${randomUUID()}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = { "Content-Type": "application/json", "x-request-id": requestId };
  if (rt.webhookSecret) {
    const v1 = createHmac("sha256", rt.webhookSecret).update(signatureManifest(dataId, requestId, ts)).digest("hex");
    headers["x-signature"] = `ts=${ts},v1=${v1}`;
  }
  try {
    // Como o Mercado Pago faz: data.id e type também na query string.
    const res = await fetch(`${origin}/api/webhooks/mercadopago?data.id=${dataId}&type=payment`, {
      method: "POST",
      headers,
      body: JSON.stringify({ type: "payment", data: { id: dataId } }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return { ok: true, status: res.status, message: "A rota respondeu 200 e aceitou a assinatura. (Notificação de teste: nenhum pedido foi alterado.)" };
    if (res.status === 401) {
      return { ok: false, status: 401, message: !rt.webhookSecret ? "Sem segredo do webhook (painel ou MP_WEBHOOK_SECRET), as notificações reais são recusadas." : "A assinatura foi recusada. Confira se o segredo salvo é a chave secreta mostrada no painel do Mercado Pago." };
    }
    if (res.status === 500) {
      // 500 só sai depois de a assinatura passar: o que falhou foi consultar o pagamento no Mercado Pago.
      return { ok: false, status: 500, message: "A assinatura foi aceita, mas a consulta ao Mercado Pago falhou. Confira o Access Token com “Testar conexão”." };
    }
    return { ok: false, status: res.status, message: `A rota respondeu ${res.status}. Veja o log do servidor.` };
  } catch {
    return { ok: false, status: 0, message: "Não foi possível chamar a rota do webhook a partir do servidor." };
  }
}
