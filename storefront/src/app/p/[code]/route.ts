import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/lib/server/sql";
import { isShortCode } from "@/lib/short-link";

/**
 * Link curto do produto (/p/<código>): acha o produto pelo começo do id e redireciona para a página dele.
 * Código desconhecido (ou repetido, o que não deve acontecer) vai para a loja.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = raw.toLowerCase();
  const fallback = new URL("/loja", req.nextUrl.origin);
  if (!isShortCode(code)) return NextResponse.redirect(fallback, 302);

  let slug: string | null = null;
  try {
    const sql = await getSql();
    const rows = await sql.query<{ slug: string }>(
      "select slug from products where replace(id::text, '-', '') like $1 || '%' limit 2",
      [code],
    );
    if (rows.length === 1) slug = rows[0].slug;
  } catch {
    // banco fora do ar: manda para a loja em vez de mostrar erro
  }
  if (!slug) return NextResponse.redirect(fallback, 302);

  const res = NextResponse.redirect(new URL(`/produto/${encodeURIComponent(slug)}`, req.nextUrl.origin), 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}
