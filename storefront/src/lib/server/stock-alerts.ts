import "server-only";
import { env } from "./env";
import { resendConfigured, sendTransactionalEmail } from "./email";
import { getSql } from "./sql";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * "Avise-me quando chegar": guarda o pedido de aviso de um produto esgotado.
 * Um e-mail só tem um aviso pendente por produto (pedir de novo não duplica).
 */
export async function createStockAlert(input: { productId: string; email: string }): Promise<"created" | "exists" | "invalid_email" | "not_found" | "in_stock"> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) return "invalid_email";
  const sql = await getSql();
  const [product] = await sql.query<{ available: number | string }>("select available from v_product_listing where id = $1::uuid", [input.productId]);
  if (!product) return "not_found";
  if (Number(product.available) > 0) return "in_stock";
  const existing = await sql.query<{ id: string }>(
    "select id from back_in_stock_alerts where product_id = $1::uuid and lower(email) = $2 and notified_at is null limit 1",
    [input.productId, email],
  );
  if (existing.length) return "exists";
  await sql.query("insert into back_in_stock_alerts (product_id, email) values ($1::uuid, $2)", [input.productId, email]);
  return "created";
}

/**
 * Rotina do agendador: produtos com aviso pendente que voltaram a ter estoque recebem o e-mail "Produto disponível novamente".
 * A marca (notified_at) vem antes do envio: duas execuções cruzadas não mandam o mesmo aviso duas vezes.
 */
export async function scanBackInStock(): Promise<{ checked: number; sent: number }> {
  if (!(await resendConfigured())) return { checked: 0, sent: 0 };
  const sql = await getSql();
  const due = await sql.query<{ id: string; email: string; name: string; slug: string }>(
    `select a.id, a.email, p.name, p.slug
     from back_in_stock_alerts a
     join v_product_listing p on p.id = a.product_id
     where a.notified_at is null and a.email is not null and p.available > 0
     order by a.created_at limit 100`,
  );
  let sent = 0;
  for (const row of due) {
    const marked = await sql.query<{ id: string }>("update back_in_stock_alerts set notified_at = now() where id = $1::uuid and notified_at is null returning id", [row.id]);
    if (marked.length === 0) continue;
    try {
      const result = await sendTransactionalEmail({
        to: row.email,
        template: "back_in_stock",
        variables: { product_name: row.name, product_url: `${env.siteUrl}/produto/${encodeURIComponent(row.slug)}` },
      });
      if (result.sent) sent += 1;
      // Template desligado: o aviso fica marcado como tratado (religar o template não reenvia avisos antigos).
    } catch (e) {
      // Falha no envio: devolve o aviso para a próxima rodada.
      await sql.query("update back_in_stock_alerts set notified_at = null where id = $1::uuid", [row.id]).catch(() => undefined);
      console.error("[stock-alerts]", row.id, e instanceof Error ? e.message : e);
    }
  }
  return { checked: due.length, sent };
}
