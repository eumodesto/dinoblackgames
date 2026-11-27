"use client";

/** Abre a impressão do navegador; lá dá para escolher "Salvar como PDF". */
export function PrintButton({ label = "Salvar PDF / Imprimir", className = "" }: { label?: string; className?: string }) {
  return <button type="button" onClick={() => window.print()} className={className}>{label}</button>;
}
