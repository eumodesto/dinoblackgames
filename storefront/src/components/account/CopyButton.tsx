"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Copia um texto (código de rastreio, Pix copia e cola) e confirma por 2 segundos. */
export function CopyButton({ value, label = "Copiar", className = "" }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      window.setTimeout(() => setDone(false), 2000);
    } catch {
      window.prompt("Copie o texto:", value);
    }
  }
  return (
    <button type="button" onClick={copy} className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 text-sm font-bold text-zinc-300 transition hover:border-zinc-500 hover:text-white ${className}`}>
      {done ? <Check className="h-4 w-4 text-emerald-400" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      <span aria-live="polite">{done ? "Copiado" : label}</span>
    </button>
  );
}
