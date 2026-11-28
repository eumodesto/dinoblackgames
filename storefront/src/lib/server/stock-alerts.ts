import "server-only";
import { env } from "./env";
import { resendConfigured, sendTransactionalEmail } from "./email";
import { later } from "./later";
import { getSql } from "./sql";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TOKEN_RE = /^[0-9a-f]{32}$/;

/** Cookie que identifica o lead no navegador (token de um dos avisos dele). Serve só para contar visitas de volta. */
export const LEAD_COOKIE = "dino_lead";
/** Sinal sem o token, legível pela página: diz se vale avisar a visita. */
export const LEAD_FLAG_COOKIE = "dino_lead_on";
export const LEAD_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

export const isLeadToken = (value: unknown): value is string => typeof value === "string" && TOKEN_RE.test(value);

export type AlertSource = "popup" | "buybox";
export type CreateAlertResult =
  | { status: "created" | "exists"; token: string }
  | { status: "invalid_email" | "not_found" | "in_stock" };

/**
 * "Avise-me quando chegar": guarda o pedido de aviso de um produto esgotado (o lead).
 * Um e-mail só tem um aviso pendente por produto: pedir de novo não duplica (só completa o nome, se veio agora).
 */
export async function createStockAlert(input: { productId: string; email: string; name?: string; source?: AlertSource }): Promise<CreateAlertResult> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) return { status: "invalid_email" };
  const name = (input.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null;
  const source: AlertSource = input.source === "popup" ? "popup" : "buybox";
  const sql = await getSql();
  const [product] = await sql.query<{ available: number | string }>("select available from v_product_listing where id = $1::uuid", [input.productId]);
  if (!product) return { status: "not_found" };
  if (Number(product.available) > 0) return { status: "in_stock" };
  const [existing] = await sql.query<{ token: string }>(
    "update back_in_stock_alerts set name = coalesce($3, name) where product_id = $1::uuid and lower(email) = $2 and notified_at is null returning token",
    [input.productId, email, name],
  );
  if (existing) return { status: "exists", token: existing.token };
  const [created] = await sql.query<{ token: string }>(
    "insert into back_in_stock_alerts (product_id, email, name, source) values ($1::uuid, $2, $3, $4) returning token",
    [input.productId, email, name, source],
  );
  return { status: "created", token: created.token };
}

/** Link do botão do e-mail: passa por /api/e/lead, conta o clique e leva ao produto. O destino é montado no servidor. */
export const leadClickUrl = (token: string) => `${env.siteUrl}/api/e/lead?t=${token}`;

async function logEvent(alertId: string, type: "email_sent" | "email_failed" | "click" | "visit") {
  const sql = await getSql();
  await sql.query("insert into lead_events (alert_id, type) values ($1::uuid, $2)", [alertId, type]).catch((e: unknown) => console.error("[lead-event]", e instanceof Error ? e.message : e));
}

/**
 * Rotina do agendador: produtos com aviso pendente que voltaram a ter estoque recebem o e-mail "Produto disponível novamente".
 * A marca (notified_at) vem antes do envio: duas execuções cruzadas não mandam o mesmo aviso duas vezes.
 */
export async function scanBackInStock(): Promise<{ checked: number; sent: number }> {
  if (!(await resendConfigured())) return { checked: 0, sent: 0 };
  const sql = await getSql();
  const due = await sql.query<{ id: string; email: string; lead_name: string | null; token: string; name: string; slug: string; image_url: string | null; current_price: string | number }>(
    `select a.id, a.email, a.name as lead_name, a.token, p.name, p.slug, p.image_url, p.current_price
     from back_in_stock_alerts a
     join v_product_listing p on p.id = a.product_id
     where a.notified_at is null and a.email is not null and p.available > 0
     order by a.created_at limit 100`,
  );
  let sent = 0;
  for (const row of due) {
    const marked = await sql.query<{ id: string }>("update back_in_stock_alerts set notified_at = now() where id = $1::uuid and notified_at is null returning id", [row.id]);
    if (marked.length === 0) continue;
    const price = Number(row.current_price);
    try {
      const result = await sendTransactionalEmail({
        to: row.email,
        template: "back_in_stock",
        variables: {
          name: row.lead_name?.split(" ")[0] || "cliente",
          product_name: row.name,
          product_price: price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
          product_url: leadClickUrl(row.token),
        },
        items: [{ name: row.name, image: row.image_url, qty: 1, unitPrice: price }],
      });
      // Template desligado ou Resend sem chave: o aviso fica marcado como tratado (religar não reenvia avisos antigos).
      const status = result.sent ? "sent" : result.reason;
      await sql.query("update back_in_stock_alerts set email_status = $2, email_error = null where id = $1::uuid", [row.id, status]);
      if (result.sent) {
        sent += 1;
        await logEvent(row.id, "email_sent");
      }
    } catch (e) {
      // Falha no envio: devolve o aviso para a próxima rodada e registra o erro para o relatório.
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      await sql.query("update back_in_stock_alerts set notified_at = null, email_status = 'failed', email_error = $2 where id = $1::uuid", [row.id, message]).catch(() => undefined);
      await logEvent(row.id, "email_failed");
      console.error("[stock-alerts]", row.id, message);
    }
  }
  return { checked: due.length, sent };
}

/** Clique no botão do e-mail: registra (no máximo um por minuto, para o leitor de e-mail que abre o link duas vezes) e devolve o produto. */
export async function recordLeadClick(token: string): Promise<string | null> {
  if (!isLeadToken(token)) return null;
  const sql = await getSql();
  const [row] = await sql.query<{ id: string; slug: string; recent: boolean }>(
    `select a.id, p.slug,
            exists (select 1 from lead_events e where e.alert_id = a.id and e.type = 'click' and e.created_at > now() - interval '1 minute') as recent
     from back_in_stock_alerts a join products p on p.id = a.product_id
     where a.token = $1 limit 1`,
    [token],
  );
  if (!row) return null;
  if (!row.recent) await logEvent(row.id, "click");
  const q = new URLSearchParams({ utm_source: "email", utm_medium: "aviso-estoque", utm_campaign: "back_in_stock" });
  return `${env.siteUrl}/produto/${encodeURIComponent(row.slug)}?${q.toString()}`;
}

/**
 * Visita de volta: o navegador de um lead (cookie com o token) abriu a página de um produto que esse e-mail pediu aviso.
 * Conta no máximo uma visita a cada 30 minutos por aviso, para recarregar a página não inflar o número.
 */
export async function recordLeadVisit(token: string, productId: string): Promise<boolean> {
  if (!isLeadToken(token) || !/^[0-9a-f-]{36}$/i.test(productId)) return false;
  const sql = await getSql();
  const rows = await sql.query<{ id: string }>(
    `insert into lead_events (alert_id, type)
     select a.id, 'visit'
       from back_in_stock_alerts a
      where a.product_id = $2::uuid
        and lower(a.email) = (select lower(email) from back_in_stock_alerts where token = $1 limit 1)
        and not exists (select 1 from lead_events e where e.alert_id = a.id and e.type = 'visit' and e.created_at > now() - interval '30 minutes')
     returning alert_id as id`,
    [token, productId],
  );
  return rows.length > 0;
}

/**
 * Dispara os avisos logo depois de uma mudança que pode repor estoque (salvar produto, publicar, edição em lote,
 * importação, pedido cancelado). Roda depois da resposta, sem atrasar o painel. Sem aviso pendente, é uma consulta só.
 */
export function queueBackInStockScan() {
  later(() => scanBackInStock());
}
