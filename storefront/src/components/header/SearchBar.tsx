"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useStoreCategories } from "./useStoreCategories";
import { CategoryAccordion } from "./CategoryAccordion";
const TRENDING_SEARCHES = [
  "PlayStation 5",
  "Switch OLED",
  "Notebook Gamer",
  "DualSense",
  "PC Gamer",
  "Retro",
];

import {
  AlignRightIcon,
  type AlignRightIconHandle,
} from "@/components/icons/align-right-icon";
import { formatBRL } from "@/lib/types";

type SearchSuggestion = { id: string; slug: string; name: string; image: string; price: number; compareAt: number | null };

type SearchBarProps = {
  /** Inclui o seletor de categorias dentro da barra (mobile). */
  withCategories?: boolean;
};

export function SearchBar({ withCategories = false }: SearchBarProps) {
  const { categories: CATEGORIES, tree, ready: categoriesReady } = useStoreCategories();
  const [open, setOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const router = useRouter();
  const menuIconRef = useRef<AlignRightIconHandle>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setCatsOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      fetch(`/api/products/search?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((response) => response.ok ? response.json() : { products: [] })
        .then((data: { products?: SearchSuggestion[] }) => setSuggestions(data.products ?? []))
        .catch(() => { if (!controller.signal.aborted) setSuggestions([]); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 160);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function submit(term: string = query) {
    const q = term.trim();
    setOpen(false);
    setCatsOpen(false);
    router.push(q ? `/loja?q=${encodeURIComponent(q)}` : "/loja");
  }

  return (
    <div
      ref={rootRef}
      className={`relative w-full flex-1 ${withCategories ? "" : "max-w-xl"}`}
    >
      <div
        className={`flex h-11 items-stretch overflow-hidden rounded-full border bg-white shadow-sm transition dark:bg-zinc-900 ${
          open || catsOpen
            ? "border-dino-red ring-2 ring-dino-red/20"
            : "border-gray-200 dark:border-zinc-700"
        }`}
      >
        {withCategories && (
          <>
            <button
              type="button"
              aria-label="Todas as categorias"
              aria-expanded={catsOpen}
              onClick={() => {
                setCatsOpen((v) => !v);
                setOpen(false);
              }}
              onMouseEnter={() => menuIconRef.current?.startAnimation()}
              onMouseLeave={() => menuIconRef.current?.stopAnimation()}
              className="inline-flex shrink-0 items-center gap-1.5 bg-dino-red px-3 text-xs font-bold text-white transition hover:bg-dino-red-hover sm:px-3.5 sm:text-sm"
            >
              <AlignRightIcon ref={menuIconRef} size={14} aria-hidden />
              <span className="max-w-[4.5rem] truncate sm:max-w-none">
                Categorias
              </span>
              <svg
                viewBox="0 0 24 24"
                className={`h-3 w-3 transition ${catsOpen ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <span
              className="w-px shrink-0 self-stretch bg-dino-red/30 dark:bg-zinc-700"
              aria-hidden
            />
          </>
        )}

        <div className="flex min-w-0 flex-1 items-center gap-2 px-3">
          {!withCategories && (
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 shrink-0 text-gray-400"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          )}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
            onFocus={() => {
              setOpen(true);
              setCatsOpen(false);
            }}
            placeholder={
              withCategories
                ? "Buscar na DinoBlack..."
                : "Buscar produtos, marcas, categorias..."
            }
            className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-400 dark:text-white"
            aria-label="Buscar produtos"
          />
          <button
            type="button"
            aria-label="Enviar busca"
            onClick={() => submit()}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-dino-red text-white transition hover:bg-dino-red-hover"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>

      {withCategories && catsOpen && (
        <div className="absolute left-0 right-0 top-[calc(100%+10px)] z-50 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
          <div className="px-4 pb-2 pt-3 text-[10px] font-bold uppercase tracking-wider text-gray-400">
            Categorias de produtos
          </div>
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {categoriesReady && CATEGORIES.length === 0 && (
              <p className="px-4 py-3 text-sm text-gray-500 dark:text-zinc-400">Nenhuma categoria disponível.</p>
            )}
            {CATEGORIES.length > 0 && <CategoryAccordion tree={tree} onNavigate={() => setCatsOpen(false)} />}
          </div>
        </div>
      )}

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+10px)] z-50 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
          {query.trim().length >= 2 ? (
            <div>
              <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-zinc-800">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Produtos encontrados</span>
                {searching && <span className="text-xs text-gray-400">Buscando…</span>}
              </div>
              <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                {suggestions.map((product) => (
                  <Link
                    key={product.id}
                    href={`/produto/${product.slug}`}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-gray-50 dark:hover:bg-zinc-900"
                  >
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-gray-100 dark:bg-zinc-800">
                      {product.image && <Image src={product.image} alt="" fill sizes="48px" className="object-contain p-1" />}
                    </div>
                    <span className="min-w-0 flex-1">
                      <span className="block line-clamp-2 text-sm font-bold leading-tight text-gray-900 dark:text-white">{product.name}</span>
                      <span className="mt-1 block font-mono text-xs font-bold text-dino-red">{formatBRL(product.price)}</span>
                    </span>
                    <span aria-hidden className="text-gray-400">→</span>
                  </Link>
                ))}
                {!searching && suggestions.length === 0 && <p className="px-4 py-5 text-sm text-gray-500 dark:text-zinc-400">Nenhum produto encontrado.</p>}
              </div>
              <Link
                href={`/loja?q=${encodeURIComponent(query.trim())}`}
                onClick={() => setOpen(false)}
                className="block border-t border-gray-100 px-4 py-3 text-center text-xs font-black text-dino-red hover:bg-dino-red/5 dark:border-zinc-800"
              >
                Ver todos os resultados
              </Link>
            </div>
          ) : (
          <>
          <div className="border-b border-gray-100 p-4 dark:border-zinc-800">
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span className="text-dino-red">↗</span>
              Buscas em alta
            </div>
            <div className="flex flex-wrap gap-2">
              {TRENDING_SEARCHES.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setQuery(term);
                    submit(term);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-dino-red/10 px-3 py-1.5 text-xs font-semibold text-gray-800 transition hover:bg-dino-red/15 dark:text-zinc-100"
                >
                  <span className="text-dino-red">✦</span>
                  {term}
                </button>
              ))}
            </div>
          </div>
          <div className="p-4">
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span className="grid h-3.5 w-3.5 place-items-center text-[9px]">
                ▦
              </span>
              Categorias populares
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              {CATEGORIES.slice(0, 6).map((cat) => (
                <a
                  key={cat.id}
                  href={cat.href}
                  className="flex items-center gap-2 text-sm font-medium text-gray-800 transition hover:text-dino-red dark:text-zinc-200"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-dino-red" />
                  {cat.name}
                </a>
              ))}
            </div>
          </div>
          </>
          )}
        </div>
      )}
    </div>
  );
}
