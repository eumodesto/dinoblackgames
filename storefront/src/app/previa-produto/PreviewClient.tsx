"use client";

import { useEffect, useState } from "react";
import { ProductView } from "@/components/product/ProductView";
import { PREVIEW_MESSAGE, PREVIEW_READY } from "@/lib/product-preview";
import type { ProductDetail } from "@/lib/server/catalog";

/**
 * Recebe o produto do painel (postMessage da mesma origem) e desenha a página como o cliente vê.
 * Avisa o painel quando está pronta; cada alteração no formulário chega como nova mensagem.
 */
export function PreviewClient() {
  const [product, setProduct] = useState<ProductDetail | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; product?: ProductDetail } | null;
      if (data?.type === PREVIEW_MESSAGE && data.product) setProduct(data.product);
    };
    window.addEventListener("message", onMessage);
    if (window.parent !== window) window.parent.postMessage({ type: PREVIEW_READY }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (!product) {
    return (
      <div className="container mx-auto grid min-h-[50vh] place-items-center px-4 py-20 text-center text-sm text-gray-500 dark:text-zinc-400">
        Abra a prévia pelo botão “Ver prévia” na edição do produto, no painel.
      </div>
    );
  }

  // Trocar opções ou variações recria o quadro de compra, para a seleção inicial refletir o formulário.
  const shape = JSON.stringify([product.options.map((o) => [o.id, o.display, o.values.map((v) => v.label)]), product.variants.length]);
  return <ProductView key={shape} product={product} draft />;
}
