export type ProductCard = {
  id: string;
  slug: string;
  name: string;
  price: number;
  compareAt?: number | null;
  badge?: string | null;
  discount?: number | null;
  image: string;
  category?: string;
  rating?: number | null;
  sold?: number;
  available?: number;
  /** Preço no Pix, quando cadastrado e menor que o preço. */
  cashPrice?: number | null;
  /** Parcela máxima (o card mostra quando for mais de 1). */
  maxInstallments?: number;
  /** Valor da parcela máxima com os juros reais do Mercado Pago. */
  installmentAmount?: number | null;
  /** A parcela máxima sai sem juros. */
  interestFree?: boolean;
  /** Maior parcela sem juros (loja assume os juros) e o valor dela. */
  freeInstallments?: number;
  freeAmount?: number | null;
};

export type CategoryCard = {
  id: string;
  slug: string;
  name: string;
  image: string | null;
  /** Foto de um produto da categoria, usada quando a categoria não tem imagem própria no painel. */
  productImage?: string | null;
  href: string;
};

export type HeroSlide = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  cta: string;
  href: string;
  image: string;
};

/** Cartão do Flash Drop (lado direito do banner da home). */
export type FlashDeal = ProductCard & {
  /** Selo sobre a imagem (padrão: "Oferta exclusiva"). */
  flashBadge: string;
  /** Fim da oferta (ISO) para a contagem regressiva; null = sem contagem. */
  endsAt: string | null;
  /** Barra de estoque: % já vendido do total (vendidos + disponíveis). */
  soldPercent: number;
};

export function formatBRL(value: number) {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/** Valor de cada parcela sem juros (arredondado para cima no centavo, como no checkout). */
export function installmentValue(price: number, installments: number) {
  const n = Math.max(1, Math.floor(installments) || 1);
  return Math.ceil((price / n) * 100) / 100;
}
