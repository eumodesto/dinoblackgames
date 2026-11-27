"use client";

import { Eye, Monitor, Smartphone, Tablet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PREVIEW_MESSAGE, PREVIEW_READY } from "@/lib/product-preview";
import type { ProductDetail } from "@/lib/server/catalog";

const DEVICES = [
  { id: "desktop", label: "Computador", width: "100%", icon: Monitor },
  { id: "tablet", label: "Tablet", width: "820px", icon: Tablet },
  { id: "mobile", label: "Celular", width: "390px", icon: Smartphone },
] as const;
type Device = (typeof DEVICES)[number]["id"];

/**
 * Botão "Ver prévia" (na barra lateral do painel; no celular, flutuante sobre o dock) e o modal com a página do
 * produto como o cliente vê, usando o que está no formulário agora, mesmo sem salvar.
 */
export function ProductPreview({ open, onOpenChange, product }: { open: boolean; onOpenChange: (open: boolean) => void; product: ProductDetail | null }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById("admin-dock-slot")); setBody(document.body); }, []);

  const button = (className: string) => (
    <button type="button" className={className} onClick={() => onOpenChange(true)} aria-haspopup="dialog" aria-label="Ver prévia do produto">
      <Eye aria-hidden="true" />
      <span className="gd-preview-label">Prévia</span>
      <span className="gd-dock-tip" aria-hidden="true">Ver prévia (mesmo sem salvar)</span>
    </button>
  );

  return (
    <>
      {slot && createPortal(button("gd-preview-btn"), slot)}
      {/* No body: o painel usa backdrop-filter, que prenderia o position: fixed dentro dele. */}
      {body && createPortal(button("gd-preview-fab"), body)}
      {open && product && <PreviewModal product={product} onClose={() => onOpenChange(false)} />}
    </>
  );
}

function PreviewModal({ product, onClose }: { product: ProductDetail; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState<Device>("desktop");
  const latest = useRef(product);
  latest.current = product;

  const send = (p: ProductDetail) => frame.current?.contentWindow?.postMessage({ type: PREVIEW_MESSAGE, product: p }, window.location.origin);

  // A página da prévia avisa quando carregou; a partir daí recebe cada alteração do formulário.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if ((event.data as { type?: string } | null)?.type === PREVIEW_READY) { setReady(true); send(latest.current); }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => send(product), 150);
    return () => window.clearTimeout(t);
  }, [product, ready]);

  // Esc fecha, a página de trás não rola e o foco volta ao botão que abriu.
  const closeFn = useRef(onClose);
  closeFn.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeFn.current(); };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; previous?.focus?.(); };
  }, []);

  const width = DEVICES.find((d) => d.id === device)?.width ?? "100%";

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Prévia do produto" className="fixed inset-0 z-[200] flex flex-col bg-black/75 p-2 backdrop-blur-sm sm:p-4">
      <div className="flex flex-wrap items-center gap-2 rounded-t-2xl border border-b-0 border-white/10 bg-zinc-900 px-3 py-2 text-white sm:gap-3 sm:px-4">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-dino-red"><Eye className="h-4 w-4" aria-hidden="true" /></span>
        <div className="mr-auto min-w-0">
          <p className="text-sm font-black leading-tight">Prévia do produto</p>
          <p className="truncate text-[11px] text-zinc-400">Mostra o que está no formulário agora, mesmo sem salvar. O carrinho não é alterado.</p>
        </div>
        <div role="group" aria-label="Tamanho da tela" className="flex rounded-full border border-white/10 bg-black/30 p-0.5">
          {DEVICES.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={device === id} title={label} onClick={() => setDevice(id)}
              className={`flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition ${device === id ? "bg-white text-zinc-900" : "text-zinc-300 hover:text-white"} ${id === "desktop" ? "max-sm:hidden" : ""}`}>
              <Icon className="h-4 w-4" aria-hidden="true" /><span className="max-md:sr-only">{label}</span>
            </button>
          ))}
        </div>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar prévia" className="grid h-9 w-9 place-items-center rounded-full border border-white/10 text-zinc-300 transition hover:border-dino-red hover:text-white">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 justify-center overflow-hidden rounded-b-2xl border border-white/10 bg-zinc-800/60">
        {!ready && <p className="absolute inset-0 grid place-items-center text-sm text-zinc-300">Carregando a prévia...</p>}
        <iframe
          ref={frame}
          src="/previa-produto"
          title="Prévia da página do produto"
          className={`h-full bg-white transition-[width] duration-300 ${device === "desktop" ? "" : "my-0 shadow-2xl ring-1 ring-black/20"}`}
          style={{ width, maxWidth: "100%" }}
        />
      </div>
    </div>,
    document.body,
  );
}
