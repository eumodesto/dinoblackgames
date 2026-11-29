import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { ProductView } from "@/components/product/ProductView";
import {
  currentProductSlug,
  getProductBySlug,
  getRelatedProducts,
} from "@/lib/server/catalog";
import { canAccess } from "@/lib/admin-permissions";
import { currentAdmin } from "@/lib/server/admin-users";

type PageProps = { params: Promise<{ slug: string }>; searchParams: Promise<{ preview?: string }> };

/** Pré-visualização do painel (olho da lista de produtos): só vale com sessão do admin; para o público, rascunho continua 404. */
async function wantsPreview(searchParams: PageProps["searchParams"]) {
  const { preview } = await searchParams;
  if (preview !== "1") return false;
  try {
    const admin = await currentAdmin();
    return Boolean(admin && !admin.mustChangePassword && canAccess(admin.access, "/admin/produtos"));
  } catch {
    return false;
  }
}

// Product data is served from the runtime database. Keeping this route dynamic
// prevents a production build from requiring DATABASE_URL just to enumerate
// every SKU during `next build`.
export const dynamic = "force-dynamic";

export const dynamicParams = true;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const preview = await wantsPreview(searchParams);
  const product = await getProductBySlug(slug, { preview });
  if (!product) return { title: "Produto não encontrado · DinoBlack Games" };
  return {
    ...(preview ? { robots: { index: false, follow: false } } : {}),
    title: `${product.name} · DinoBlack Games`,
    description: product.tagline,
    openGraph: {
      title: product.name,
      description: product.tagline,
      images: product.gallery[0] ? [product.gallery[0].src] : [],
    },
  };
}

export default async function ProductPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const preview = await wantsPreview(searchParams);
  const product = await getProductBySlug(slug, { preview });
  if (!product) {
    // Endereço antigo (o slug mudou): redireciona de vez para o atual, mantendo a prévia do painel.
    const moved = await currentProductSlug(slug);
    if (moved && moved !== slug) permanentRedirect(`/produto/${encodeURIComponent(moved)}${preview ? "?preview=1" : ""}`);
    notFound();
  }

  const related = await getRelatedProducts(product.id, product.categorySlug);
  const relatedCards = related.map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    price: p.price,
    compareAt: p.compareAt,
    badge: p.badge,
    discount: p.discount,
    image: p.image,
    cashPrice: p.cashPrice,
    maxInstallments: p.maxInstallments,
    installmentAmount: p.installmentAmount,
    interestFree: p.interestFree,
    freeInstallments: p.freeInstallments,
    freeAmount: p.freeAmount,
  }));

  return <ProductView product={product} relatedCards={relatedCards} preview={preview} />;
}
