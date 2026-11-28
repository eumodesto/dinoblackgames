"use client";

import Image from "next/image";
import { useRef } from "react";
import type { CategoryCard } from "@/lib/types";
import { ChevronButton } from "@/components/ui/ChevronButton";
import { TagsIcon, type TagsIconHandle } from "@/components/icons/tags-icon";
import { Cpu, Gamepad2, Joystick, Laptop, Shapes, type LucideIcon } from "lucide-react";

const GLYPHS: [RegExp, LucideIcon][] = [[/note|laptop/, Laptop], [/pc|computador|hardware/, Cpu], [/retro|classic/, Joystick], [/game|console|video/, Gamepad2]];

/** Categoria sem imagem e sem produto com foto: um ícone grande no lugar da foto. */
function CategoryGlyph({ slug }: { slug: string }) {
  const Icon = GLYPHS.find(([re]) => re.test(slug))?.[1] ?? Shapes;
  return <Icon aria-hidden strokeWidth={1.25} className="absolute right-3 top-3 h-20 w-20 text-white/25 transition duration-500 group-hover:scale-110 group-hover:text-dino-red/60" />;
}

type Props = {
  categories: CategoryCard[];
};

export function CategorySection({ categories }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const tagsIconRef = useRef<TagsIconHandle>(null);

  function scrollBy(dir: number) {
    scrollerRef.current?.scrollBy({ left: dir * 280, behavior: "smooth" });
  }

  return (
    <section className="mb-8 w-full border-y border-gray-100 bg-white py-8 dark:border-zinc-800/80 dark:bg-[#050507] md:py-12">
      <div className="container mx-auto mb-6 flex items-center justify-between px-4 md:mb-8">
        <div className="flex items-center gap-3">
          <span
            onMouseEnter={() => tagsIconRef.current?.startAnimation()}
            onMouseLeave={() => tagsIconRef.current?.stopAnimation()}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-dino-red text-white shadow-md shadow-dino-red/30"
          >
            <TagsIcon ref={tagsIconRef} size={20} aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-xl font-black tracking-tight text-gray-900 dark:text-white md:text-2xl">
              Comprar por categoria
            </h2>
            <p className="hidden text-xs font-medium text-gray-400 dark:text-zinc-400 sm:block">
              {categories.length > 0 ? `${categories.map((cat) => cat.name).join(", ")} selecionados pela DinoBlack` : "Produtos selecionados pela DinoBlack"}
            </p>
          </div>
        </div>
        <div className="hidden items-center gap-2 lg:flex">
          <ChevronButton
            direction="left"
            label="Anterior"
            variant="surface"
            onClick={() => scrollBy(-1)}
          />
          <ChevronButton
            direction="right"
            label="Próximo"
            variant="surface"
            onClick={() => scrollBy(1)}
          />
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="scrollbar-none container mx-auto -mb-8 -mt-3 flex snap-x scroll-pl-4 gap-3 overflow-x-auto px-4 pb-10 pt-3 sm:gap-4"
      >
        {categories.map((cat) => (
          <a
            key={cat.id}
            href={cat.href}
            className="group relative block aspect-[4/3] w-[44vw] min-w-40 max-w-48 shrink-0 sm:max-w-none snap-start overflow-hidden rounded-2xl border border-zinc-200/80 bg-zinc-900 shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-dino-red hover:shadow-2xl hover:z-10 sm:w-52 md:w-56 dark:border-zinc-800"
          >
            {cat.image ? (
              <>
                {/* Imagem enviada no painel (foto de ambiente): ocupa o card inteiro. */}
                <Image src={cat.image} alt={cat.name} fill sizes="224px" className="object-cover opacity-90 transition duration-700 group-hover:scale-110 group-hover:opacity-100" />
                <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent" />
              </>
            ) : cat.productImage ? (
              <>
                {/* Foto de produto (fundo claro): aparece inteira em cima, o nome fica na faixa escura embaixo. */}
                <div className="absolute inset-x-0 top-0 bottom-[52px] bg-white">
                  <Image src={cat.productImage} alt="" fill sizes="224px" className="object-contain p-3 transition duration-500 group-hover:scale-105" />
                </div>
                <div className="absolute inset-x-0 bottom-0 h-[52px] bg-gradient-to-b from-zinc-900 to-zinc-950" />
              </>
            ) : (
              <>
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_25%,rgba(218,34,48,0.35),transparent_60%)]" />
                <CategoryGlyph slug={cat.slug} />
                <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent" />
              </>
            )}
            <div className={`absolute inset-x-0 bottom-0 ${!cat.image && cat.productImage ? "px-4 py-2" : "p-4"}`}>
              <div className="truncate text-base font-black leading-tight text-white">{cat.name}</div>
              <div className="mt-0.5 text-xs font-semibold text-white/80 transition group-hover:text-dino-red">
                Explorar coleção →
              </div>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
