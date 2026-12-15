import { NextResponse } from "next/server";
import { getProductSearchSuggestions } from "@/lib/server/catalog";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ products: [] });

  try {
    const products = await getProductSearchSuggestions(q, 8);
    return NextResponse.json({
      products: products.map((product) => ({
        id: product.id,
        slug: product.slug,
        name: product.name,
        image: product.image,
        price: product.price,
        compareAt: product.compareAt,
      })),
    }, {
      // Sugestões são públicas: a borda da Vercel guarda cada termo por 1 minuto (e serve o antigo enquanto renova).
      headers: { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch {
    return NextResponse.json({ products: [] }, { status: 503 });
  }
}
