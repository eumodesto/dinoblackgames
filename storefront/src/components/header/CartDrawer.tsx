"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useRef } from "react";
import ShippingEstimator from "@/components/shipping/ShippingEstimator";
import {
  ShoppingCartIcon,
  type ShoppingCartIconHandle,
} from "@/components/icons/shopping-cart-icon";
import { useCart } from "@/components/cart-provider";
import { formatBRL } from "@/lib/types";

export function CartButton() {
  const { count, setOpen } = useCart();
  const cartIconRef = useRef<ShoppingCartIconHandle>(null);

  return (
    <button
      type="button"
      aria-label="Carrinho de compras"
      onClick={() => setOpen(true)}
      onMouseEnter={() => cartIconRef.current?.startAnimation()}
      onMouseLeave={() => cartIconRef.current?.stopAnimation()}
      className="relative grid h-10 w-10 place-items-center rounded-full border border-gray-200 bg-white text-gray-800 transition hover:border-dino-red/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <ShoppingCartIcon ref={cartIconRef} size={18} aria-hidden />
      {count > 0 && (
        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-dino-red px-1 text-[10px] font-black text-white">
          {count}
        </span>
      )}
    </button>
  );
}

export function CartDrawer() {
  const { open, setOpen, items, subtotal, removeItem, updateQty } = useCart();
  const shippingItems = useMemo(
    () => items.map((l) => ({ slug: l.product.slug, color: l.color, storage: l.storage, condition: l.condition, options: l.options, addons: l.addons, qty: l.qty })),
    [items],
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80]">
      <button
        type="button"
        aria-label="Fechar carrinho"
        className="absolute inset-0 bg-black/45"
        onClick={() => setOpen(false)}
      />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl dark:bg-zinc-950">
        <div className="flex items-center justify-between bg-[#0f172a] px-5 py-4 text-white">
          <div className="flex items-center gap-2 font-bold">
            <ShoppingCartIcon size={18} aria-hidden />
            Carrinho
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-dino-red px-1.5 text-[11px]">
              {items.reduce((n, i) => n + i.qty, 0)}
            </span>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setOpen(false)}
            className="grid h-10 w-10 place-items-center rounded-full bg-white/10"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {items.length === 0 && (
            <div className="grid h-full place-items-center text-center">
              <div>
                <p className="font-display text-lg font-black text-gray-900 dark:text-white">Seu carrinho está vazio</p>
                <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">Escolha um produto para começar.</p>
                <Link
                  href="/loja"
                  onClick={() => setOpen(false)}
                  className="mt-4 inline-flex h-11 items-center rounded-2xl bg-dino-red px-5 text-sm font-black text-white hover:bg-dino-red-hover"
                >
                  Ver a loja
                </Link>
              </div>
            </div>
          )}
          {items.map((line) => (
            <div
              key={line.key}
              className="rounded-2xl bg-gray-50 p-3 dark:bg-zinc-900"
            >
              <div className="flex gap-3">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-200">
                  {line.product.image && (
                    <Image
                      src={line.product.image}
                      alt={line.product.name}
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <div className="line-clamp-2 min-w-0 flex-1 text-sm font-bold leading-snug text-gray-900 dark:text-white">
                      {line.product.name}
                    </div>
                    {/* Remover o item do carrinho (qualquer quantidade) */}
                    <button
                      type="button"
                      aria-label={`Remover ${line.product.name} do carrinho`}
                      title="Remover do carrinho"
                      onClick={() => removeItem(line.key)}
                      className="-mr-1 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-gray-400 transition hover:bg-dino-red/10 hover:text-dino-red dark:text-zinc-500"
                    >
                      <TrashIcon />
                    </button>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {line.color && (
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {line.color}
                      </span>
                    )}
                    {line.storage && (
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {line.storage}
                      </span>
                    )}
                    {Object.values(line.options ?? {}).map((value) => (
                      <span key={value} className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {value}
                      </span>
                    ))}
                    {line.condition && (
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {line.condition}
                      </span>
                    )}
                    {(line.addonLines ?? []).map((a) => (
                      <span key={`${a.code}:${a.label}`} className="rounded-full bg-dino-red/10 px-2 py-0.5 text-[10px] font-semibold text-dino-red">
                        + {a.label}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center overflow-hidden rounded-lg border border-gray-200 dark:border-zinc-700">
                      <button
                        type="button"
                        className={`grid h-10 w-10 place-items-center text-base ${line.qty <= 1 ? "text-gray-400 hover:text-dino-red dark:text-zinc-500" : ""}`}
                        aria-label={line.qty <= 1 ? `Remover ${line.product.name} do carrinho` : "Diminuir quantidade"}
                        title={line.qty <= 1 ? "Remover do carrinho" : undefined}
                        // Na quantidade 1, o "−" vira lixeira e tira o item.
                        onClick={() => (line.qty <= 1 ? removeItem(line.key) : updateQty(line.key, line.qty - 1))}
                      >
                        {line.qty <= 1 ? <TrashIcon small /> : "−"}
                      </button>
                      <span className="min-w-7 text-center text-xs font-bold">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        className="h-10 w-10 text-base"
                        aria-label="Aumentar quantidade"
                        onClick={() =>
                          updateQty(line.key, line.qty + 1)
                        }
                      >
                        +
                      </button>
                    </div>
                    <div className="text-sm font-black text-gray-900 dark:text-white">
                      {formatBRL(line.product.price)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-gray-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-zinc-800">
          {items.length > 0 && (
            <details className="mb-3 rounded-xl border border-gray-200 px-3 py-2 dark:border-zinc-800">
              <summary className="cursor-pointer text-sm font-bold text-gray-900 dark:text-white">Calcular frete</summary>
              <div className="pt-2">
                <ShippingEstimator items={shippingItems} title="CEP de entrega" compact />
              </div>
            </details>
          )}
          <div className="mb-3 flex items-center justify-between">
            <span className="font-bold text-gray-500">Subtotal:</span>
            <span className="text-lg font-black text-dino-red">
              {formatBRL(subtotal)}
            </span>
          </div>
          <Link
            href="/checkout"
            onClick={() => setOpen(false)}
            aria-disabled={items.length === 0}
            className={`flex h-12 items-center justify-center rounded-2xl text-sm font-black uppercase tracking-wide text-white transition ${
              items.length === 0 ? "pointer-events-none bg-zinc-400 dark:bg-zinc-700" : "bg-dino-red hover:bg-dino-red-hover"
            }`}
          >
            Finalizar compra
          </Link>
        </div>
      </aside>
    </div>
  );
}

function TrashIcon({ small = false }: { small?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={small ? "h-4 w-4" : "h-[18px] w-[18px]"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M10 11v6M14 11v6" />
    </svg>
  );
}
