"use client";

import { useEffect } from "react";

/**
 * O Safari do iPhone ignora user-scalable=no; este bloqueio dos gestos de pinça cobre esse caso (só em tela estreita).
 * Sem ouvir `touchmove`: um ouvinte não passivo nele faz cada rolagem esperar o JavaScript. A pinça já é barrada pelo
 * CSS (`touch-action: pan-x pan-y` em globals.css), e os eventos `gesture*` do Safari não atrasam a rolagem.
 */
export function MobileZoomLock() {
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 767px)");
    const block = (event: Event) => {
      if (narrow.matches) event.preventDefault();
    };
    const options = { passive: false } as const;
    document.addEventListener("gesturestart", block, options);
    document.addEventListener("gesturechange", block, options);
    return () => {
      document.removeEventListener("gesturestart", block);
      document.removeEventListener("gesturechange", block);
    };
  }, []);

  return null;
}
