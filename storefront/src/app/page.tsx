import { CategorySection } from "@/components/home/CategorySection";
import { HeroBanners } from "@/components/home/HeroBanners";
import { ProductCarousel } from "@/components/home/ProductCarousel";
import { InstagramBanner } from "@/components/home/InstagramBanner";
import { getHomeData } from "@/lib/server/storefront-data";

// Página gerada uma vez e servida pronta pela Vercel (ISR). Renova sozinha a cada 2 minutos e na hora em que o
// painel salva algo do catálogo ou entra um pedido (etiqueta "catalog", ver catalog-cache.ts).
// O build da Vercel tem DATABASE_URL (variável "sensitive" de produção), então a página já sai pronta do deploy.
export const revalidate = 120;

export default async function HomePage() {
  const { legacyBanners, highlights, categories, featured, onSale } = await getHomeData();

  // Slider e Flash Drop vêm dos destaques marcados no cadastro de cada produto. Se nenhum produto foi marcado
  // no slider, usa os banners antigos da tabela `banners` (se houver); o Flash Drop só mostra produtos marcados.
  const slides = highlights.slides.length > 0 ? highlights.slides : legacyBanners;
  const deals = highlights.deals;

  const toCard = (p: (typeof featured)[number]) => ({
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
  });

  return (
    <div className="flex min-h-screen flex-col bg-[#f1f3f6] transition-colors duration-300 dark:bg-[#050507]">
      <HeroBanners slides={slides} deals={deals} />
      <CategorySection categories={categories.filter((c) => !c.parentId)} />
      <section className="container mx-auto space-y-6 px-4 py-4">
        <div>
          <ProductCarousel
            title="Produtos em Destaques"
            products={featured.map(toCard)}
            viewAllHref="/loja"
          />
        </div>
        <div>
          <ProductCarousel
            title="Produtos em Promoção"
            products={onSale.map(toCard)}
            viewAllHref="/loja?promocao=1"
          />
        </div>
      </section>
      <InstagramBanner />
    </div>
  );
}
