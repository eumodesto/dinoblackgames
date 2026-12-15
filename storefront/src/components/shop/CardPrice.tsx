import { formatBRL, installmentValue, type ProductCard } from "@/lib/types";

type CardPricing = Pick<ProductCard, "price" | "cashPrice" | "compareAt" | "maxInstallments" | "freeInstallments" | "freeAmount" | "installmentAmount" | "interestFree">;

/**
 * Hierarquia comercial compartilhada: Pix, preço no cartão e parcelas.
 * Os tamanhos acompanham a largura do card (unidade cqi do container): no celular, com dois cards por linha, o preço
 * diminui na mesma proporção em vez de vazar para fora; no desktop chega ao tamanho cheio (26px).
 */
export function CardPrice({ product, dark = false, centered = false }: { product: CardPricing; dark?: boolean; centered?: boolean }) {
  const pix = product.cashPrice != null && product.cashPrice > 0 && product.cashPrice < product.price
    ? product.cashPrice : product.price;
  const free = product.freeInstallments ?? 0;
  const count = free >= 2 ? free : product.maxInstallments ?? 0;
  const amount = free >= 2
    ? product.freeAmount ?? installmentValue(product.price, free)
    : product.installmentAmount ?? installmentValue(product.price, count);
  const muted = dark ? "text-white/65" : "text-dino-graphite/75";
  const accent = dark ? "text-emerald-400" : "text-dino-green";

  return (
    <div className="@container">
    <div className={`space-y-1.5 ${centered ? "text-center" : ""}`}>
      {product.compareAt != null && product.compareAt > product.price && (
        <p className={`text-[clamp(0.625rem,7cqi,0.6875rem)] line-through ${muted}`}>{formatBRL(product.compareAt)}</p>
      )}
      <div className={accent}>
        <span className="block whitespace-nowrap font-mono text-[clamp(1rem,12.5cqi,1.625rem)] font-black leading-tight tracking-tight">{formatBRL(pix)}</span>
        <span className="block text-[clamp(0.6875rem,8cqi,0.75rem)] font-bold">à vista no Pix</span>
      </div>
      {pix < product.price && (
        <p className={`text-[clamp(0.625rem,7.5cqi,0.75rem)] ${muted}`}>ou <span className="font-semibold">{formatBRL(product.price)}</span> no cartão</p>
      )}
      {count >= 2 && (
        <p className={`text-[clamp(0.625rem,7cqi,0.6875rem)] leading-snug ${muted}`}>
          {pix < product.price ? "em até" : "ou até"} <span className="font-semibold">{count}x de {formatBRL(amount)}</span>
          {(free >= 2 || product.interestFree) && <span> sem juros</span>}
        </p>
      )}
    </div>
    </div>
  );
}
