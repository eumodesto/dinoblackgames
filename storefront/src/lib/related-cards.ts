import type { ProductListing } from "@/lib/server/catalog";

/** Cards de "Relacionados" da página de produto (só os campos que o card usa). */
export function toRelatedCards(related: ProductListing[]) {
  return related.map((p) => ({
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
}
