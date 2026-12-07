"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Barra que gruda colada ao cabeçalho do painel (design system: .gd-dockbar). No fluxo da página fica
 * separada; quando prende no topo, ela e o cabeçalho viram um bloco só (data-docked nos dois): a barra se
 * alarga até as bordas do cabeçalho e entra um pouco por baixo dele, sem costura.
 * Usada nas abas de Pedidos e Produtos e no formulário do produto.
 */
export function HeaderDock({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = document.querySelector<HTMLElement>(".gd-top");
    if (!top) return;
    const root = document.documentElement;
    let stickyTop = 0;
    let frame = 0;
    const dockState = () => {
      frame = 0;
      // Lido na hora: no modo estrito o efeito pode rodar antes de o ref ser religado.
      const bar = ref.current;
      if (!bar) return;
      const docked = bar.getBoundingClientRect().top <= stickyTop + 0.5;
      // Medidas a partir da coluna do conteúdo (que não muda), para alargar até as bordas do cabeçalho.
      const column = bar.parentElement?.getBoundingClientRect();
      const head = top.getBoundingClientRect();
      if (column) {
        bar.style.setProperty("--gd-dock-start", `${Math.max(0, column.left - head.left)}px`);
        bar.style.setProperty("--gd-dock-end", `${Math.max(0, head.right - column.right)}px`);
      }
      bar.toggleAttribute("data-docked", docked);
      top.toggleAttribute("data-docked", docked);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(dockState); };
    const place = () => {
      // 1px de sobreposição: a borda de cima da barra some sob a borda de baixo do cabeçalho.
      stickyTop = (parseFloat(getComputedStyle(top).top) || 0) + top.offsetHeight - 1;
      root.style.setProperty("--gd-sticky-top", `${stickyTop}px`);
      dockState();
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(top);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, { capture: true });
      if (frame) cancelAnimationFrame(frame);
      top.removeAttribute("data-docked");
      root.style.removeProperty("--gd-sticky-top");
    };
  }, []);
  return <div ref={ref} className={`gd-dockbar ${className}`.trim()}>{children}</div>;
}
