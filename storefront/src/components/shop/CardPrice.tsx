import { formatBRL, installmentValue, type ProductCard } from "@/lib/types";

type CardPricing = Pick<ProductCard, "price" | "cashPrice" | "compareAt" | "maxInstallments" | "freeInstallments" | "freeAmount" | "installmentAmount" | "interestFree">;

/** Hierarquia comercial compartilhada: Pix, preço no cartão e parcelas. */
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
    <div className={`space-y-1.5 ${centered ? "text-center" : ""}`}>
      {product.compareAt != null && product.compareAt > product.price && (
        <p className={`text-[11px] line-through ${muted}`}>{formatBRL(product.compareAt)}</p>
      )}
      <div className={accent}>
        <span className="block font-mono text-[26px] font-black leading-tight tracking-tight">{formatBRL(pix)}</span>
        <span className="block text-xs font-bold">à vista no Pix</span>
      </div>
      {pix < product.price && (
        <p className={`text-xs ${muted}`}>ou <span className="font-semibold">{formatBRL(product.price)}</span> no cartão</p>
      )}
      {count >= 2 && (
        <p className={`text-[11px] leading-snug ${muted}`}>
          {pix < product.price ? "em até" : "ou até"} <span className="font-semibold">{count}x de {formatBRL(amount)}</span>
          {(free >= 2 || product.interestFree) && <span> sem juros</span>}
        </p>
      )}
    </div>
  );
}
