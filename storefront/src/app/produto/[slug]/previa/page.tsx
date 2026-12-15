import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { ProductView } from "@/components/product/ProductView";
import { canAccess } from "@/lib/admin-permissions";
import { toRelatedCards } from "@/lib/related-cards";
import { currentAdmin } from "@/lib/server/admin-users";
import { currentProductSlug, getProductBySlug, getRelatedProducts } from "@/lib/server/catalog";

type PageProps = { params: Promise<{ slug: string }> };

// Prévia do painel (olho da lista de produtos): mostra também rascunhos, sem cache, só com sessão de admin.
// Para o público, este endereço não existe.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

async function isAdmin() {
  try {
    const admin = await currentAdmin();
    return Boolean(admin && !admin.mustChangePassword && canAccess(admin.access, "/admin/produtos"));
  } catch {
    return false;
  }
}

export default async function ProductPreviewPage({ params }: PageProps) {
  if (!(await isAdmin())) notFound();
  const { slug } = await params;
  const product = await getProductBySlug(slug, { preview: true });
  if (!product) {
    const moved = await currentProductSlug(slug);
    if (moved && moved !== slug) permanentRedirect(`/produto/${encodeURIComponent(moved)}/previa`);
    notFound();
  }
  const related = await getRelatedProducts(product.id, product.categorySlug);
  return <ProductView product={product} relatedCards={toRelatedCards(related)} preview />;
}
