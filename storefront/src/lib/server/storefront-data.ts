import "server-only";
import {
  currentProductSlug,
  getBanners,
  getCategories,
  getProductBySlug,
  getProductListings,
  getRelatedProducts,
} from "./catalog";
import { getHomeHighlights } from "./highlights";
import { cachedCatalog } from "./catalog-cache";
import { getShop as loadShop, type ShopState } from "@/lib/shop";

/**
 * Leituras da vitrine com cache (ver catalog-cache.ts). Só dados públicos: a prévia do painel (rascunhos) e o admin
 * leem direto de catalog.ts, sem cache.
 */

/** Tudo o que a home mostra, numa leitura só. */
export const getHomeData = cachedCatalog(async () => {
  const [legacyBanners, highlights, categories, featured, onSale] = await Promise.all([
    getBanners("home_hero"),
    getHomeHighlights(),
    getCategories(),
    getProductListings({ limit: 12 }),
    getProductListings({ promocao: true, limit: 12 }),
  ]);
  return { legacyBanners, highlights, categories, featured, onSale };
}, "home-v1");

/** Categorias ativas (cabeçalho, menus e /api/categories). */
export const getStoreCategories = cachedCatalog(() => getCategories(), "categories-v1");

/** Produto publicado (nunca rascunho: a prévia usa getProductBySlug com preview). */
export const getPublicProduct = cachedCatalog((slug: string) => getProductBySlug(slug), "product-v1");

export const getPublicRelated = cachedCatalog(
  (productId: string, categorySlug: string) => getRelatedProducts(productId, categorySlug),
  "related-v1",
);

export const getMovedProductSlug = cachedCatalog((slug: string) => currentProductSlug(slug), "moved-slug-v1");

/** Produtos do banner do topo da /loja (colagem de fotos). */
export const getShopBannerProducts = cachedCatalog(() => getProductListings({ limit: 50 }), "shop-banner-v1");

/** Página da /loja para uma combinação de filtros, ordem e página. */
export const getShopData = cachedCatalog((state: ShopState) => loadShop(state), "shop-v1");
