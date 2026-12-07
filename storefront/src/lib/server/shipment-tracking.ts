import "server-only";
import { updateOrderStatus } from "./catalog";
import { meRuntime, meRuntimeAfter401, type MeRuntime } from "./melhor-envio";
import { getSql } from "./sql";

/**
 * Rastreio automático pelo Melhor Envio.
 *
 * As etiquetas são compradas no site do Melhor Envio, fora da loja. Por isso não chega webhook (o Melhor Envio só
 * avisa etiquetas geradas pelo próprio aplicativo) e a loja consulta:
 *   1. acha a etiqueta pelo código de rastreio salvo na remessa: GET /api/v2/me/orders/search?q=<código>;
 *   2. nas consultas seguintes, lê o status em lote: POST /api/v2/me/shipment/tracking {"orders": [ids]}.
 * A API devolve só o status atual e as datas (postado, entregue), não o histórico detalhado da transportadora.
 *
 * Quem chama: a rotina de 5 minutos (/api/cron/expire-orders), a página do pedido do cliente (se a última consulta
 * for antiga) e o painel ao salvar a remessa. Cada remessa é "reservada" no banco antes da consulta, então
 * chamadas simultâneas não consultam a mesma remessa duas vezes.
 */

type ShipmentStatus = "pending" | "ready" | "shipped" | "delivered" | "failed";

const RANK: Record<ShipmentStatus, number> = { pending: 0, ready: 1, shipped: 2, failed: 2, delivered: 3 };

type MeOrder = {
  id?: string;
  status?: string | null;
  tracking?: string | null;
  self_tracking?: string | null;
  melhorenvio_tracking?: string | null;
  generated_at?: string | null;
  posted_at?: string | null;
  delivered_at?: string | null;
  canceled_at?: string | null;
};

type Claimed = {
  id: string;
  order_id: string;
  order_number: string;
  order_status: string;
  status: ShipmentStatus;
  tracking_code: string;
  provider_order_id: string | null;
  provider_ref_code: string | null;
  events: unknown;
};

type StoredEvent = { at: string | null; status: string; place: string | null; key?: string; source?: string };

export type TrackingSyncResult = { checked: number; updated: number; errors: number; skipped?: "not_configured" };

const FETCH_TIMEOUT_MS = 8000;

// ---------------------------------------------------------------- API

class MeHttpError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`);
  }
}

async function meCall<T>(rt: MeRuntime, path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<{ data: T; rt: MeRuntime }> {
  const send = (r: MeRuntime) =>
    fetch(`${r.base}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${r.token}`,
        "User-Agent": r.userAgent,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  let current = rt;
  let res = await send(current);
  if (res.status === 401) {
    const renewed = await meRuntimeAfter401(current);
    if (renewed) {
      current = renewed;
      res = await send(current);
    }
  }
  if (!res.ok) throw new MeHttpError(res.status);
  return { data: (await res.json()) as T, rt: current };
}

const clean = (v: unknown) => (typeof v === "string" ? v.trim().toUpperCase() : "");

/** Procura a etiqueta pelo código. A busca do Melhor Envio olha vários campos, então confere se o código bate mesmo. */
async function findByCode(rt: MeRuntime, code: string): Promise<{ order: MeOrder | null; rt: MeRuntime }> {
  const { data, rt: next } = await meCall<unknown>(rt, `/api/v2/me/orders/search?q=${encodeURIComponent(code)}`);
  const list: MeOrder[] = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { data?: unknown }).data)
      ? (data as { data: MeOrder[] }).data
      : [];
  const want = clean(code);
  const matches = list.filter((o) => o?.id && [o.tracking, o.self_tracking, o.melhorenvio_tracking].some((t) => clean(t) === want));
  // Etiqueta cancelada e recomprada com o mesmo código: fica a que não foi cancelada.
  const order = matches.find((o) => o.status !== "canceled" && o.status !== "cancelled") ?? matches[0] ?? null;
  return { order, rt: next };
}

async function trackBatch(rt: MeRuntime, ids: string[]): Promise<{ byId: Record<string, MeOrder>; rt: MeRuntime }> {
  if (ids.length === 0) return { byId: {}, rt };
  const { data, rt: next } = await meCall<Record<string, MeOrder>>(rt, "/api/v2/me/shipment/tracking", { method: "POST", body: { orders: ids } });
  return { byId: data && typeof data === "object" && !Array.isArray(data) ? data : {}, rt: next };
}

// ---------------------------------------------------------------- Regras

/** Datas do Melhor Envio vêm como "2026-12-01 10:15:00", no horário de Brasília. */
function meDate(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const s = v.trim();
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s.replace(" ", "T") : `${s.replace(" ", "T")}-03:00`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function mapStatus(me: MeOrder): ShipmentStatus | null {
  if (meDate(me.delivered_at) || me.status === "delivered") return "delivered";
  if (me.status === "undelivered") return "failed";
  if (meDate(me.posted_at) || me.status === "posted") return "shipped";
  if (me.status === "released" || me.status === "generated" || me.status === "received") return "ready";
  return null;
}

/** Eventos que o cliente vê na linha do tempo. A chave evita repetir o mesmo evento a cada consulta. */
function eventsFrom(me: MeOrder): StoredEvent[] {
  const out: StoredEvent[] = [];
  const generated = meDate(me.generated_at);
  const posted = meDate(me.posted_at);
  const delivered = meDate(me.delivered_at);
  if (generated) out.push({ key: "me:generated", at: generated, status: "Etiqueta gerada", place: null, source: "melhorenvio" });
  if (posted) out.push({ key: "me:posted", at: posted, status: "Objeto postado na transportadora", place: null, source: "melhorenvio" });
  if (me.status === "undelivered") out.push({ key: "me:undelivered", at: new Date().toISOString(), status: "Não foi possível entregar", place: null, source: "melhorenvio" });
  if (delivered) out.push({ key: "me:delivered", at: delivered, status: "Entregue ao destinatário", place: null, source: "melhorenvio" });
  return out;
}

function mergeEvents(current: unknown, incoming: StoredEvent[]): { events: StoredEvent[]; added: number } {
  const list = (Array.isArray(current) ? current : []).filter((e): e is StoredEvent => Boolean(e) && typeof e === "object" && typeof (e as StoredEvent).status === "string");
  const keys = new Set(list.map((e) => e.key).filter(Boolean));
  const fresh = incoming.filter((e) => !keys.has(e.key));
  return { events: [...list, ...fresh], added: fresh.length };
}

const ORDER_CLOSED = ["cancelled", "refunded", "returned", "pending_payment", "payment_failed"];

/**
 * Leva o pedido junto com a remessa: em preparo → enviado → entregue. Usa a mesma rotina do painel, que manda os
 * e-mails ("Saiu para entrega", "Entregue") e os webhooks. Pedido ainda em "Pago" não pula a separação: fica para a equipe.
 */
async function advanceOrder(row: Claimed, status: ShipmentStatus) {
  const path: string[] = [];
  if (status === "shipped" && row.order_status === "preparing") path.push("shipped");
  if (status === "delivered") {
    if (row.order_status === "preparing") path.push("shipped", "delivered");
    else if (row.order_status === "shipped") path.push("delivered");
  }
  for (const target of path) {
    try {
      await updateOrderStatus(row.order_id, target, undefined, { reason: "Atualizado pelo rastreio do Melhor Envio" });
    } catch (e) {
      console.error(`[rastreio] pedido ${row.order_number}: não mudou para ${target}:`, e instanceof Error ? e.message : e);
      return;
    }
  }
}

const STATUS_TEXT: Record<ShipmentStatus, string> = { pending: "pendente", ready: "etiqueta gerada", shipped: "postado", delivered: "entregue", failed: "não entregue" };

async function apply(row: Claimed, me: MeOrder): Promise<boolean> {
  const sql = await getSql();
  const mapped = mapStatus(me);
  const advance = mapped !== null && (RANK[mapped] > RANK[row.status] || (mapped === "failed" && row.status === "shipped"));
  const status = advance && mapped ? mapped : row.status;
  const { events, added } = mergeEvents(row.events, eventsFrom(me));
  const cancelled = me.status === "canceled" || me.status === "cancelled";
  await sql.query(
    `update shipments set status = $2::shipment_status, events = $3::jsonb,
       shipped_at = coalesce(shipped_at, $4::timestamptz, case when $2::shipment_status in ('shipped', 'delivered') then now() end),
       delivered_at = coalesce(delivered_at, $5::timestamptz, case when $2::shipment_status = 'delivered' then now() end),
       provider = 'melhorenvio', provider_order_id = $6, provider_ref_code = $7, sync_error = $8, last_synced_at = now()
     where id = $1::uuid`,
    [row.id, status, JSON.stringify(events), meDate(me.posted_at), meDate(me.delivered_at), me.id ?? null, row.tracking_code,
      cancelled ? "A etiqueta deste código está cancelada no Melhor Envio." : null],
  );
  if (status !== row.status) {
    await sql.query(
      "insert into order_events (order_id, type, message) values ($1::uuid, 'shipment', $2)",
      [row.order_id, `Rastreio (Melhor Envio): ${STATUS_TEXT[status]} · ${row.tracking_code}`],
    );
    await advanceOrder(row, status);
  }
  return status !== row.status || added > 0;
}

async function fail(id: string, message: string) {
  const sql = await getSql();
  await sql.query("update shipments set sync_error = $2, last_synced_at = now() where id = $1::uuid", [id, message]);
}

function errorText(e: unknown): string {
  if (e instanceof MeHttpError) {
    if (e.status === 401) return "O Melhor Envio recusou o token. Reconecte a conta em Integrações → Frete.";
    if (e.status === 403) return "O token do Melhor Envio não tem permissão para ler pedidos (orders-read e shipping-tracking).";
    return `O Melhor Envio respondeu ${e.status}. A loja tenta de novo na próxima rotina.`;
  }
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "O Melhor Envio demorou para responder. A loja tenta de novo na próxima rotina.";
  return "Falha ao consultar o Melhor Envio. A loja tenta de novo na próxima rotina.";
}

// ---------------------------------------------------------------- Entrada

/**
 * Consulta as remessas com código de rastreio que ainda não foram entregues.
 * minAgeMinutes: intervalo mínimo desde a última consulta de cada remessa. orderId: só as remessas desse pedido.
 */
export async function syncTracking(opts: { orderId?: string; minAgeMinutes?: number; limit?: number } = {}): Promise<TrackingSyncResult> {
  let rt = await meRuntime({ ignoreEnabled: true });
  if (!rt) return { checked: 0, updated: 0, errors: 0, skipped: "not_configured" };
  const sql = await getSql();
  const rows = await sql.query<Claimed>(
    `with picked as (
       select s.id from shipments s join orders o on o.id = s.order_id
        where coalesce(btrim(s.tracking_code), '') <> ''
          and s.status <> 'delivered'
          and o.status::text <> all($4::text[])
          and s.created_at > now() - interval '90 days'
          and (s.last_synced_at is null or s.last_synced_at < now() - make_interval(mins => $1::int))
          and ($2::uuid is null or s.order_id = $2::uuid)
        order by s.last_synced_at nulls first
        limit $3::int
        for update of s skip locked
     )
     update shipments s set last_synced_at = now()
       from picked, orders o
      where s.id = picked.id and o.id = s.order_id
     returning s.id, s.order_id, o.number as order_number, o.status::text as order_status, s.status::text as status,
               btrim(s.tracking_code) as tracking_code, s.provider_order_id, s.provider_ref_code, s.events`,
    [Math.max(0, Math.trunc(opts.minAgeMinutes ?? 30)), opts.orderId ?? null, Math.max(1, Math.min(100, opts.limit ?? 40)), ORDER_CLOSED],
  );

  const result: TrackingSyncResult = { checked: rows.length, updated: 0, errors: 0 };
  const known: Claimed[] = [];

  // Remessas sem etiqueta vinculada (ou com o código trocado no painel): procura pelo código.
  for (const row of rows) {
    if (row.provider_order_id && clean(row.provider_ref_code) === clean(row.tracking_code)) {
      known.push(row);
      continue;
    }
    try {
      const found = await findByCode(rt, row.tracking_code);
      rt = found.rt;
      if (!found.order) {
        await fail(row.id, "Nenhuma etiqueta do Melhor Envio com este código. Confira o código ou se a etiqueta é desta conta.");
        result.errors++;
        continue;
      }
      if (await apply(row, found.order)) result.updated++;
    } catch (e) {
      await fail(row.id, errorText(e));
      result.errors++;
    }
  }

  // Etiquetas já vinculadas: status em lote.
  if (known.length > 0) {
    try {
      const { byId } = await trackBatch(rt, known.map((r) => r.provider_order_id as string));
      for (const row of known) {
        const me = byId[row.provider_order_id as string];
        if (!me) {
          await fail(row.id, "O Melhor Envio não devolveu esta etiqueta. A loja procura de novo pelo código.");
          await sql.query("update shipments set provider_order_id = null where id = $1::uuid", [row.id]);
          result.errors++;
          continue;
        }
        if (await apply(row, { ...me, id: row.provider_order_id as string })) result.updated++;
      }
    } catch (e) {
      const message = errorText(e);
      for (const row of known) await fail(row.id, message);
      result.errors += known.length;
    }
  }
  return result;
}

export type TrackingSyncInfo = { linked: boolean; lastSyncedAt: string | null; error: string | null };

/** Situação do rastreio automático da remessa mais recente, para o painel. Null se a migração não foi aplicada. */
export async function getTrackingSyncInfo(orderId: string): Promise<TrackingSyncInfo | null> {
  try {
    const sql = await getSql();
    const [row] = await sql.query<{ provider_order_id: string | null; last_synced_at: string | Date | null; sync_error: string | null }>(
      "select provider_order_id, last_synced_at, sync_error from shipments where order_id = $1::uuid order by created_at desc limit 1",
      [orderId],
    );
    if (!row) return null;
    return {
      linked: Boolean(row.provider_order_id),
      lastSyncedAt: row.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
      error: row.sync_error,
    };
  } catch {
    return null;
  }
}

/**
 * Atualiza o rastreio de um pedido antes de mostrar a página ao cliente, se a última consulta tiver mais de
 * 15 minutos. Espera no máximo `timeoutMs`: se o Melhor Envio demorar, a página abre com o que já tem. Nunca lança erro.
 */
export async function refreshOrderTracking(orderId: string, timeoutMs = 3500): Promise<void> {
  const run = syncTracking({ orderId, minAgeMinutes: 15, limit: 5 }).catch((e) => {
    // Banco sem a migração 20261207000036 ou Melhor Envio fora: a página segue sem atualizar.
    console.error("[rastreio] página do pedido:", e instanceof Error ? e.message : e);
  });
  await Promise.race([run, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}
