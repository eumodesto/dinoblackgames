"use client";

import { useCallback, useEffect, useState } from "react";

type Service = { id: number; name: string; company: string };

/**
 * Caixas de marcar com os serviços de uma transportadora (lista vinda da conta, via /api/admin/shipping/services).
 * O valor é a lista de IDs separados por vírgula; nenhum marcado = todos os serviços.
 */
export function CarrierServicePicker({ provider, value, onChange, reloadKey, emptyLabel }: {
  provider: "me" | "sf";
  value: string;
  onChange: (value: string) => void;
  /** Muda quando a credencial muda, para buscar a lista de novo. */
  reloadKey?: string;
  emptyLabel: string;
}) {
  const [services, setServices] = useState<Service[] | null>(null);
  const [error, setError] = useState("");
  const selected = new Set(value.split(",").map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0));

  const load = useCallback(() => {
    setServices(null);
    setError("");
    fetch(`/api/admin/shipping/services?provider=${provider}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { services?: Service[]; error?: string }) => { setServices(d.services ?? []); if (d.error) setError(d.error); })
      .catch(() => { setServices([]); setError("Não foi possível carregar os serviços."); });
  }, [provider]);
  useEffect(() => { load(); }, [load, reloadKey]);

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange([...next].sort((a, b) => a - b).join(","));
  };

  // Serviços salvos que não vieram na lista (desativados na conta) continuam visíveis para poder desmarcar.
  const known = new Set((services ?? []).map((s) => s.id));
  const orphans = [...selected].filter((id) => services && !known.has(id));
  const groups = new Map<string, Service[]>();
  for (const s of services ?? []) groups.set(s.company || "Outros", [...(groups.get(s.company || "Outros") ?? []), s]);

  return (
    <div className="mt-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={selected.size ? "text-zinc-300" : "font-semibold text-emerald-400"}>
          {selected.size ? `${selected.size} serviço(s) escolhido(s)` : emptyLabel}
        </span>
        <span className="flex gap-3">
          {selected.size > 0 && <button type="button" className="font-bold text-zinc-400 hover:text-white" onClick={() => onChange("")}>Limpar (usar todos)</button>}
          <button type="button" className="font-bold text-zinc-400 hover:text-white" onClick={load}>Atualizar lista</button>
        </span>
      </div>
      {services === null ? (
        <p className="mt-3 text-xs text-zinc-500">Carregando serviços…</p>
      ) : services.length === 0 ? (
        <p className="mt-3 text-xs text-amber-400">{error || "Nenhum serviço encontrado."}</p>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {[...groups.entries()].map(([company, list]) => (
            <fieldset key={company} className="rounded-lg border border-zinc-800 p-2.5">
              <legend className="px-1 text-[11px] font-bold uppercase tracking-wide text-zinc-500">{company}</legend>
              {list.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-center gap-2 py-1 text-sm text-zinc-200">
                  <input type="checkbox" className="accent-[#da2230]" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                  <span>{s.name}</span>
                  <span className="ml-auto font-mono text-[10px] text-zinc-600">#{s.id}</span>
                </label>
              ))}
            </fieldset>
          ))}
          {orphans.length > 0 && (
            <fieldset className="rounded-lg border border-amber-500/30 p-2.5">
              <legend className="px-1 text-[11px] font-bold uppercase tracking-wide text-amber-400">Fora da lista atual</legend>
              {orphans.map((id) => (
                <label key={id} className="flex cursor-pointer items-center gap-2 py-1 text-sm text-zinc-300">
                  <input type="checkbox" className="accent-[#da2230]" checked onChange={() => toggle(id)} />
                  <span>Serviço #{id}</span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
      )}
      {services && services.length > 0 && error && <p className="mt-2 text-xs text-amber-400">{error}</p>}
    </div>
  );
}
