import { BULK_MAX, idsLiteral } from "@/lib/bulk-products";
import { json, readJson, requireAdminSession, handleCatalogWrite } from "@/lib/server/api";
import { getSql } from "@/lib/server/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Por que um produto não pode sair de vez: já vendido (o pedido guarda a linha) ou peça de um kit. */
const CHECK_SQL = `
  select p.id, p.name,
    exists (select 1 from order_items oi where oi.product_id = p.id
            or oi.variant_id in (select v.id from product_variants v where v.product_id = p.id)) as sold,
    exists (select 1 from kit_components kc where kc.product_id = p.id) as in_kit
  from products p where p.id = any($1::uuid[])`;

/**
 * Exclusão definitiva. Só para quem nunca foi vendido e não é peça de kit: esses saem com as variações,
 * fotos, estoque e o que está em carrinhos. Os demais vão para Arquivados (o histórico dos pedidos depende deles).
 * Tudo numa instrução só: ou sai tudo, ou nada. Com `dryRun: true`, só conta.
 */
export const POST = (req: Request) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const body = (await readJson(req)) as { ids?: unknown; dryRun?: unknown };
  if (!Array.isArray(body.ids) || body.ids.length === 0) return json({ error: "Selecione pelo menos um produto." }, 400);
  if (body.ids.length > BULK_MAX) return json({ error: `Selecione no máximo ${BULK_MAX} produtos por vez.` }, 400);
  const ids = [...new Set(body.ids.map(String))];
  if (!ids.every((id) => UUID.test(id))) return json({ error: "Há produtos inválidos na seleção." }, 400);

  const sql = await getSql();
  const rows = await sql.query<{ id: string; name: string; sold: boolean; in_kit: boolean }>(CHECK_SQL, [idsLiteral(ids)]);
  if (rows.length === 0) return json({ error: "Nenhum dos produtos escolhidos existe mais." }, 404);
  const removable = rows.filter((r) => !r.sold && !r.in_kit);
  const kept = rows.filter((r) => r.sold || r.in_kit).map((r) => ({ id: r.id, name: r.name, reason: r.sold ? "sold" : "kit" }));

  if (body.dryRun === true) return json({ found: rows.length, deletable: removable.length, archived: kept });

  let deleted = 0;
  if (removable.length) {
    // As linhas que apontam para as variações sem "on delete cascade" (carrinho, estoque e avisos de "chegou")
    // saem na mesma instrução; as chaves são NO ACTION, conferidas só no fim dela.
    // O sold/in_kit é conferido de novo aqui, para não apagar algo vendido entre a contagem e a exclusão.
    const [res] = await sql.query<{ n: number }>(`
      with target as (
        select p.id from products p
        where p.id = any($1::uuid[])
          and not exists (select 1 from order_items oi where oi.product_id = p.id
                          or oi.variant_id in (select v.id from product_variants v where v.product_id = p.id))
          and not exists (select 1 from kit_components kc where kc.product_id = p.id)
      ),
      vars as (select v.id from product_variants v where v.product_id in (select id from target)),
      cart as (delete from cart_items where variant_id in (select id from vars) returning 1),
      moves as (delete from inventory_movements where variant_id in (select id from vars) returning 1),
      units as (delete from inventory_units where product_id in (select id from target) or variant_id in (select id from vars) returning 1),
      alerts as (delete from back_in_stock_alerts where variant_id in (select id from vars) returning 1),
      gone as (delete from products where id in (select id from target) returning id)
      select (select count(*) from gone)::int as n, (select count(*) from cart)::int + (select count(*) from moves)::int + (select count(*) from units)::int + (select count(*) from alerts)::int as extra`,
      [idsLiteral(removable.map((r) => r.id))]);
    deleted = res?.n ?? 0;
  }
  if (kept.length) {
    await sql.query("update products set status = 'archived'::publish_status where id = any($1::uuid[])", [idsLiteral(kept.map((k) => k.id))]);
  }
  try {
    await sql.query(
      "insert into audit_log (actor_id, action, entity, entity_id, changes) values (null, 'products_delete', 'products', 'bulk', $1::jsonb)",
      [JSON.stringify({ deleted: removable.map((r) => ({ id: r.id, name: r.name })), archived: kept })],
    );
  } catch {
    // a auditoria nunca impede a exclusão
  }
  return json({ ok: true, deleted, archived: kept.length });
});
