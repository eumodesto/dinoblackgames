import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { ProductView } from "@/components/product/ProductView";
import { toRelatedCards } from "@/lib/related-cards";
import { getMovedProductSlug, getPublicProduct, getPublicRelated } from "@/lib/server/storefront-data";

type PageProps = { params: Promise<{ slug: string }> };

// Cada produto é gerado na primeira visita e depois servido pronto pela Vercel (ISR), sem nada no build.
// Renova a cada 2 minutos e na hora em que o catálogo muda (etiqueta "catalog", ver catalog-cache.ts).
// A prévia do painel (rascunhos) fica em /produto/[slug]/previa, que é dinâmica e exige login de admin.
export const revalidate = 120;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getPublicProduct(slug);
  if (!product) return { title: "Produto não encontrado · DinoBlack Games" };
  return {
    title: `${product.name} · DinoBlack Games`,
    description: product.tagline,
    openGraph: {
      title: product.name,
      description: product.tagline,
      images: product.gallery[0] ? [product.gallery[0].src] : [],
    },
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await getPublicProduct(slug);
  if (!product) {
    // Endereço antigo (o slug mudou): redireciona de vez para o atual.
    const moved = await getMovedProductSlug(slug);
    if (moved && moved !== slug) permanentRedirect(`/produto/${encodeURIComponent(moved)}`);
    notFound();
  }
  const related = await getPublicRelated(product.id, product.categorySlug);
  return <ProductView product={product} relatedCards={toRelatedCards(related)} preview={false} />;
}
