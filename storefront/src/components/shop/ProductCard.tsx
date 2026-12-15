import Image from "next/image";
import Link from "next/link";
import { Heart } from "lucide-react";
import { CardPrice } from "@/components/shop/CardPrice";
import type { ShopItem } from "@/lib/shop";

/** Cartão de catálogo limpo: informação comercial visível sem depender de hover. */
export function ShopProductCard({ product, priority = false }: { product: ShopItem; priority?: boolean }) {
  const isUnique = product.condition === "seminovo" || product.condition === "raridade";

  return (
    <Link
      prefetch={false}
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

        <div className="mt-auto pt-3">
          <CardPrice product={product} centered />
        </div>

        <span className="mt-3 inline-flex min-h-9 items-center justify-center rounded-[3px] bg-dino-red px-3 text-sm font-black text-white">
          Comprar
        </span>
      </div>
    </Link>
  );
}
