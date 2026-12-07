"use client";

import { useState } from "react";
import { Toggle } from "@/components/ui/liquid-toggle";

const BADGE: Record<string, { label: string; cls: string }> = {
  published: { label: "Publicado", cls: "text-emerald-400" },
  draft: { label: "Rascunho", cls: "text-zinc-400" },
  archived: { label: "Arquivado", cls: "text-amber-400" },
  scheduled: { label: "Agendado", cls: "text-blue-400" },
};

/** Status do produto com o botão que liga/desliga a exibição na loja (publicado ⇄ rascunho). */
export function ProductStatusCell({ id, name, status: initial }: { id: string; name: string; status: string }) {
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const badge = BADGE[status] ?? BADGE.draft;

  async function change(published: boolean) {
    const previous = status;
    setStatus(published ? "published" : "draft"); // responde na hora; volta atrás se o servidor recusar
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/products/${id}/status`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ published }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Não foi possível alterar.");
      setStatus(data.status);
    } catch (e) {
      setStatus(previous);
      setError(e instanceof Error ? e.message : "Não foi possível alterar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <Toggle size="sm" checked={status === "published"} onCheckedChange={change} disabled={busy} variant="success" label={`${status === "published" ? "Ocultar da loja" : "Exibir na loja"}: ${name}`} />
        {/* Texto curto ao lado do botão; em telas pequenas, publicado/rascunho já se lê pelo botão e só os outros estados aparecem. */}
        <span className={`text-[11px] font-bold ${badge.cls} ${status === "published" || status === "draft" ? "max-sm:sr-only" : ""}`}>{badge.label}</span>
      </div>
      {error && <p role="alert" className="mt-1 max-w-[160px] text-[11px] font-semibold leading-4 text-red-300">{error}</p>}
    </div>
  );
}
