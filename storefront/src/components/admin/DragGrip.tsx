"use client";

import { useRef, type RefObject } from "react";

type Props = {
  /** Posição do item na lista. */
  index: number;
  count: number;
  /** Nome lido pelo leitor de tela: "Mover <name>". */
  name: string;
  /** Atributo que marca cada item da lista com a sua posição (ex.: "data-oidx"). */
  attr: string;
  /** Lista onde o item pode ser solto. */
  scope: RefObject<HTMLElement | null>;
  onMove: (from: number, to: number) => void;
  onDragging?: (index: number | null) => void;
  className?: string;
};

/**
 * Alça de arrastar (⠿) para reordenar listas: arrastar com mouse ou dedo (só pela alça, para não brigar com a rolagem)
 * e setas do teclado com a alça em foco.
 */
export function DragGrip({ index, count, name, attr, scope, onMove, onDragging, className = "" }: Props) {
  const current = useRef<number | null>(null);
  const stop = () => { current.current = null; onDragging?.(null); };
  const focusAt = (i: number) => requestAnimationFrame(() => scope.current?.querySelector<HTMLElement>(`[${attr}="${i}"] [data-drag-grip]`)?.focus());
  return (
    <button
      type="button"
      data-drag-grip
      aria-label={`Mover ${name} (use as setas)`}
      title="Arraste para mudar a ordem"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        current.current = index;
        onDragging?.(index);
      }}
      onPointerMove={(e) => {
        const from = current.current;
        if (from === null) return;
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(`[${attr}]`);
        if (!el || !scope.current?.contains(el)) return;
        const to = Number(el.getAttribute(attr));
        if (Number.isInteger(to) && to !== from) { onMove(from, to); current.current = to; onDragging?.(to); }
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        const step = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : 0;
        if (!step) return;
        e.preventDefault();
        const to = index + step;
        if (to < 0 || to >= count) return;
        onMove(index, to);
        focusAt(to);
      }}
      className={`grid h-8 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-md text-zinc-500 transition hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-dino-red active:cursor-grabbing ${className}`}
    >
      <svg aria-hidden viewBox="0 0 10 16" className="h-4 w-2.5" fill="currentColor"><circle cx="3" cy="3" r="1.3" /><circle cx="7" cy="3" r="1.3" /><circle cx="3" cy="8" r="1.3" /><circle cx="7" cy="8" r="1.3" /><circle cx="3" cy="13" r="1.3" /><circle cx="7" cy="13" r="1.3" /></svg>
    </button>
  );
}
