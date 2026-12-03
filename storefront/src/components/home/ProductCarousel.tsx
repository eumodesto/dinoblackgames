"use client";

import Image from "next/image";
import { useRef } from "react";
import { Heart } from "lucide-react";
import { ChevronButton } from "@/components/ui/ChevronButton";
import { formatBRL, installmentValue, type ProductCard } from "@/lib/types";

type ProductCarouselProps = {
  title: string;
  products: ProductCard[];
  viewAllHref?: string;
  /**
   * "split" (padrão): foto inteira e sem escurecer em cima, nome e preço compactos numa faixa escura embaixo.
   * "overlay": versão antiga, com o texto sobre a foto escurecida.
   */
  variant?: "split" | "overlay";
};

/** Pix e parcelas cadastrados no produto, em uma linha cada (só o que existir). */
function PaymentLines({ product }: { product: ProductCard }) {
  const installments = product.maxInstallments ?? 0;
  const freeInstallments = product.freeInstallments ?? 0;
  const featuredInstallments = freeInstallments >= 2 ? freeInstallments : installments;
  const featuredAmount = freeInstallments >= 2
    ? product.freeAmount ?? product.installmentAmount ?? installmentValue(product.price, freeInstallments)
    : product.installmentAmount ?? (installments >= 2 ? installmentValue(product.price, installments) : null);
  if (!product.cashPrice && featuredInstallments < 2) return null;
  return (
    <div className="-mt-1 space-y-0.5 text-[11px] leading-tight">
      {product.cashPrice != null && product.cashPrice > 0 && (
        <p className="truncate font-bold text-dino-green">
          <span className="font-mono">{formatBRL(product.cashPrice)}</span> <span className="text-dino-red">no Pix</span>
        </p>
      )}
      {featuredInstallments >= 2 && featuredAmount != null && (
        <p className="truncate text-dino-graphite/80">
          {freeInstallments >= 2 ? "até" : "ou"} {featuredInstallments}x de <span className="font-mono font-bold text-dino-green">{formatBRL(featuredAmount)}</span>
          <span className="font-bold text-dino-red">{freeInstallments >= 2 || product.interestFree ? " s/ juros" : " c/ juros"}</span>
        </p>
      )}
    </div>
  );
}

/** Card com a foto inteira em cima (fundo claro, sem cortes) e nome + preço numa faixa sombreada embaixo. */
function SplitCard({ product }: { product: ProductCard }) {
  return (
    <a
      href={`/produto/${product.slug}`}
      className="flex w-[200px] shrink-0 snap-start flex-col overflow-hidden rounded-[6px] border border-dino-silver bg-white p-2.5 text-dino-graphite shadow-[0_2px_10px_rgba(42,47,53,0.1)] sm:w-[230px] sm:p-3 md:w-[245px]"
    >
      <div className="relative aspect-[1.08] w-full bg-white">
        {product.image && (
          <Image
            src={product.image}
            alt={product.name}
            fill
            sizes="(min-width: 768px) 245px, (min-width: 640px) 230px, 200px"
            className="object-contain p-2"
          />
        )}
        <div className="pointer-events-none absolute left-3 right-3 top-3 flex items-start justify-between gap-2">
          {product.badge ? (
            <span className="inline-flex items-center gap-1 rounded-[3px] bg-dino-graphite px-2 py-1 text-[10px] font-black uppercase leading-none text-white">
              {product.badge}
            </span>
          ) : <span />}
          {product.discount != null && product.discount > 0 && (
            <span className="rounded-full bg-dino-red px-2.5 py-1 text-[10px] font-black uppercase leading-none text-white">
              {product.discount}% desconto
            </span>
          )}
          <span className="absolute right-0 top-0 grid h-9 w-9 place-items-center rounded-full bg-dino-silver/70 text-dino-graphite" aria-hidden="true">
            <Heart className="h-4 w-4" strokeWidth={2.5} />
          </span>
        </div>
      </div>

      <div className="relative flex flex-1 flex-col gap-2 px-0.5 pb-0.5 pt-3">
        <h3 className="line-clamp-2 min-h-[2.5em] text-[13px] font-extrabold leading-[1.25] text-dino-black">
          {product.name}
        </h3>
        <div className="mt-auto flex items-end justify-between gap-2">
          <div className="min-w-0 leading-none">
            {product.compareAt != null && (
              <span className="mb-0.5 block font-mono text-[11px] text-dino-graphite/60 line-through">{formatBRL(product.compareAt)}</span>
            )}
            <span className="font-mono text-base font-black tracking-tight text-dino-green">{formatBRL(product.price)}</span>
          </div>
        </div>
        <PaymentLines product={product} />
        <span className="mt-1 inline-flex min-h-9 items-center justify-center rounded-[3px] bg-dino-red px-3 text-sm font-black text-white">
          Comprar
        </span>
      </div>
    </a>
  );
}

export function ProductCarousel({
  title,
  products,
  viewAllHref = "/loja",
  variant = "split",
}: ProductCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  function scrollBy(dir: number) {
    scrollerRef.current?.scrollBy({ left: dir * 300, behavior: "smooth" });
  }

  if (products.length === 0) return null;

  return (
    <section className="group/section relative mb-4 select-none px-0 py-6 sm:py-8">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-black tracking-tight text-gray-900 dark:text-white md:text-2xl">
          {title} <span className="text-dino-red" />
        </h2>
        <div className="flex items-center gap-2">
          <a
            href={viewAllHref}
            className="text-xs font-bold text-gray-500 transition hover:text-dino-red dark:text-zinc-400"
          >
            Ver todos
          </a>
          <div className="hidden items-center gap-2 sm:flex">
            <ChevronButton
              direction="left"
              label="Rolar para a esquerda"
              variant="surface"
              onClick={() => scrollBy(-1)}
            />
            <ChevronButton
              direction="right"
              label="Rolar para a direita"
              variant="surface"
              onClick={() => scrollBy(1)}
            />
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="scrollbar-none -mx-4 -mb-12 -mt-4 flex snap-x scroll-pl-4 gap-4 overflow-x-auto px-4 pb-14 pt-4"
      >
        {products.map((product) => variant === "split" ? <SplitCard key={product.id} product={product} /> : (
          <a
            key={product.id}
            href={`/produto/${product.slug}`}
            className="group relative flex h-[375px] w-[240px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-[28px] border border-zinc-800/80 bg-zinc-950 p-4 shadow-[0_8px_30px_rgb(0,0,0,0.14)] transition-all duration-300 hover:z-10 hover:-translate-y-2 hover:border-dino-red/80 hover:shadow-[0_24px_50px_rgba(218,34,48,0.22)] sm:h-[395px] sm:w-[260px] sm:p-5 md:w-[275px]"
          >
            <div className="absolute inset-0 z-0">
              {product.image && (
                <Image
                  src={product.image}
                  alt={product.name}
                  fill
                  className="object-cover opacity-75 transition duration-700 group-hover:scale-110 group-hover:opacity-90"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-black/25 transition-colors duration-500 group-hover:via-black/50" />
              <div className="absolute right-0 top-0 h-32 w-32 rounded-full bg-dino-red/10 blur-2xl transition-all duration-500 group-hover:bg-dino-red/20" />
            </div>

            <div className="relative z-10 flex items-center justify-between pointer-events-none">
              {product.badge && (
                <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-dino-red to-rose-600 px-3 py-1 text-[10px] font-black text-white shadow-lg shadow-dino-red/40 backdrop-blur-md sm:text-[11px]">
                  ★ {product.badge}
                </span>
              )}
              {product.discount != null && product.discount > 0 && (
                <span className="rounded-full bg-gradient-to-r from-rose-600 to-red-600 px-2.5 py-0.5 text-[10px] font-black text-white shadow-md sm:text-[11px]">
                  −{product.discount}%
                </span>
              )}
            </div>

            <div className="relative z-10 mt-auto flex flex-col pt-20 text-left pointer-events-none">
              <h3 className="mb-2 line-clamp-2 text-sm font-bold leading-snug text-white drop-shadow-md transition-colors group-hover:text-dino-red sm:text-base">
                {product.name}
              </h3>
              <div className="mb-3 flex items-baseline gap-2">
                <span className="font-mono text-lg font-black tracking-tight text-white drop-shadow-md sm:text-xl">
                  {formatBRL(product.price)}
                </span>
                {product.compareAt != null && (
                  <span className="font-mono text-xs text-zinc-400 line-through">
                    {formatBRL(product.compareAt)}
                  </span>
                )}
              </div>
              <div className="flex h-10 w-full items-center justify-center gap-1.5 rounded-2xl bg-white text-xs font-black text-zinc-950 shadow-md transition-all duration-300 group-hover:bg-gradient-to-r group-hover:from-dino-red group-hover:to-rose-500 group-hover:text-white group-hover:shadow-lg group-hover:shadow-dino-red/40">
                <span>Explorar produto</span>
                <span className="transition-transform duration-300 group-hover:translate-x-0.5">
                  →
                </span>
              </div>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
