import { handle, json, requireAdminSession } from "@/lib/server/api";
import { getSql } from "@/lib/server/sql";

/**
 * Busca rápida do "Ir para" do painel: até 8 produtos cujo nome ou SKU contém todas as palavras digitadas
 * (sem diferenciar maiúsculas). Devolve o mínimo para listar e abrir a edição.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
    const terms = q.split(/\s+/).filter((t) => t.length > 0).slice(0, 6);
    if (!terms.length || q.length < 2) return json({ products: [] });
    const params = terms.map((t) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const where = params.map((_, i) => `(p.name ilike $${i + 1} or p.sku ilike $${i + 1})`).join(" and ");
    const sql = await getSql();
    const products = await sql.query<{ id: string; name: string; sku: string; status: string; image: string | null }>(
      `select p.id, p.name, p.sku, p.status::text as status,
              (select m.url from product_media m where m.product_id = p.id and m.kind = 'image' order by m.position limit 1) as image
         from products p
        where ${where}
        order by (p.status = 'published') desc, p.updated_at desc nulls last
        limit 8`,
      params,
    );
    return json({ products });
  });
}
