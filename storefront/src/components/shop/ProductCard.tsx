import Image from "next/image";
import Link from "next/link";
import { Heart } from "lucide-react";
import { formatBRL, installmentValue } from "@/lib/types";
import type { ShopItem } from "@/lib/shop";

/** Cartão de catálogo limpo: informação comercial visível sem depender de hover. */
export function ShopProductCard({ product, priority = false }: { product: ShopItem; priority?: boolean }) {
  const isUnique = product.condition === "seminovo" || product.condition === "raridade";
  const installments = product.maxInstallments ?? 0;
  const installment = product.installmentAmount ?? (installments >= 2 ? installmentValue(product.price, installments) : null);
  const freeInstallments = product.freeInstallments ?? 0;
  const featuredInstallments = freeInstallments >= 2 ? freeInstallments : installments;
  const featuredInstallment = freeInstallments >= 2
    ? product.freeAmount ?? installment ?? installmentValue(product.price, freeInstallments)
    : installment;

  return (
    <Link
      href={`/produto/${product.slug}`}
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-[6px] border border-dino-silver bg-white p-2.5 text-dino-graphite shadow-[0_2px_10px_rgba(42,47,53,0.1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dino-red sm:p-3"
    >
      <div className="relative aspect-[1.08] w-full rounded-[3px] bg-white">
        {product.image && (
          <Image
            src={product.image}
            alt={product.name}
            fill
            priority={priority}
            sizes="(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 50vw"
            className="object-contain p-2"
          />
        )}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2">
          {product.discount != null && product.discount > 0 ? (
            <span className="rounded-full bg-dino-red px-2.5 py-1 text-[10px] font-black uppercase leading-none text-white sm:text-[11px]">
              {product.discount}% desconto
            </span>
          ) : <span />}
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-dino-silver/70 text-dino-graphite" aria-hidden="true">
            <Heart className="h-4 w-4" strokeWidth={2.5} />
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col px-0.5 pt-3">
        <div className="flex min-h-6 items-center gap-1.5">
          <span className={`rounded-[3px] px-2 py-1 text-[10px] font-black uppercase leading-none ${isUnique ? "bg-dino-cyan text-dino-black" : "bg-dino-graphite text-white"}`}>
            {isUnique ? "Seminovo" : "Novo"}
          </span>
          {product.stockLeft != null && (
            <span className="text-[10px] font-bold text-dino-red">{product.stockLeft} restante{product.stockLeft === 1 ? "" : "s"}</span>
          )}
        </div>

        <h3 className="mt-3 line-clamp-2 min-h-[2.75rem] text-sm font-extrabold leading-snug text-dino-black sm:text-[15px]">
          {product.name}
        </h3>

        <div className="mt-3">
          {product.compareAt != null && (
            <p className="font-mono text-[11px] text-dino-graphite/60 line-through">{formatBRL(product.compareAt)}</p>
          )}
          <div className="flex items-baseline gap-1.5 leading-none">
            <span className="font-mono text-xl font-black tracking-tight text-dino-green sm:text-[22px]">{formatBRL(product.price)}</span>
            <span className="text-[10px] font-semibold text-dino-red">no Pix</span>
          </div>
          {product.cashPrice != null && product.cashPrice < product.price && (
            <p className="mt-1 text-[11px] font-bold text-dino-green">{formatBRL(product.cashPrice)} <span className="text-dino-red">no Pix</span></p>
          )}
          {featuredInstallments >= 2 && featuredInstallment != null && (
            <p className="mt-1 text-[11px] leading-tight text-dino-graphite/80">
              {freeInstallments >= 2 ? "até" : "ou"} <strong className="text-dino-green">{featuredInstallments}x de {formatBRL(featuredInstallment)}</strong>{" "}
              <span className="font-bold text-dino-red">
                {freeInstallments >= 2 || product.interestFree ? "sem juros" : "com juros"}
              </span>
            </p>
          )}
        </div>

        <span className="mt-3 inline-flex min-h-9 items-center justify-center rounded-[3px] bg-dino-red px-3 text-sm font-black text-white">
          Comprar
        </span>
      </div>
    </Link>
  );
}
