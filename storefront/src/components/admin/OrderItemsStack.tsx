/* eslint-disable @next/next/no-img-element -- miniaturas pequenas no painel, vindas do Supabase e de links externos */

/**
 * Fotos dos produtos do pedido, sobrepostas como avatares: até 3 aparecem e o resto vira “+N”.
 * Ao passar o mouse, as fotos se afastam para mostrar cada uma inteira.
 */
export function OrderItemsStack({ images, count }: { images: string[]; count: number }) {
  const max = 3;
  const shown = images.slice(0, count > max ? max - 1 : max);
  const rest = count - shown.length;
  if (count === 0) return <span className="text-xs text-zinc-500">—</span>;
  return (
    <div className="group/stack flex items-center" aria-label={`${count} ${count === 1 ? "item" : "itens"}`} title={`${count} ${count === 1 ? "item" : "itens"}`}>
      {shown.map((src, i) => (
        <span key={`${src}-${i}`} style={{ zIndex: 10 - i }}
          className={`relative block h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-white ring-2 ring-zinc-950 gd-stack-ring shadow-md shadow-black/25 transition-[margin,transform] duration-300 ease-out ${i > 0 ? "-ml-4 group-hover/stack:-ml-1" : ""} group-hover/stack:-translate-y-0.5`}>
          <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
        </span>
      ))}
      {shown.length === 0 && (
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-zinc-800 ring-2 ring-zinc-950 gd-stack-ring" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-zinc-500" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7l8-4 8 4-8 4-8-4zM4 7v10l8 4 8-4V7M12 11v10" /></svg>
        </span>
      )}
      {rest > 0 && (
        <span style={{ zIndex: 1 }}
          className="relative -ml-4 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-800/95 text-[11px] font-black text-white ring-2 ring-zinc-950 gd-stack-ring backdrop-blur transition-[margin] duration-300 ease-out group-hover/stack:-ml-1">
          +{rest}
        </span>
      )}
    </div>
  );
}
