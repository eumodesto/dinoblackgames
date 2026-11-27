"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import type { CartItemInput } from "@/lib/checkout-types";
import type { ShippingOption } from "@/lib/shipping";
import { formatBRL } from "@/lib/types";

/** CEP digitado fica no navegador para a página do produto, o carrinho e o checkout já virem preenchidos. */
export const CEP_STORAGE_KEY = "dinoblack-cep";

const mask = (digits: string) => (digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits);

export function readSavedCep(): string {
  try {
    return (window.localStorage.getItem(CEP_STORAGE_KEY) ?? "").replace(/\D/g, "").slice(0, 8);
  } catch {
    return "";
  }
}

function saveCep(digits: string) {
  try {
    window.localStorage.setItem(CEP_STORAGE_KEY, digits);
  } catch {
    /* navegação privada */
  }
}

/**
 * Cálculo de frete por CEP (Melhor Envio / SuperFrete no servidor). Mostra transportadora, prazo e preço,
 * e o aviso do servidor quando a cotação automática não está ativa ou usou embalagem padrão.
 */
export default function ShippingEstimator({ items, title = "Calcule prazo e frete", compact = false }: {
  items: CartItemInput[];
  title?: string;
  compact?: boolean;
}) {
  const id = useId();
  const [cep, setCep] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [options, setOptions] = useState<ShippingOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  // Trocar variação ou quantidade invalida a cotação mostrada.
  const itemsKey = useMemo(() => JSON.stringify(items), [items]);
  const [quotedKey, setQuotedKey] = useState<string | null>(null);

  useEffect(() => {
    const saved = readSavedCep();
    if (saved) setCep(mask(saved));
  }, []);

  const stale = quotedKey !== null && quotedKey !== itemsKey;

  async function calculate(e?: FormEvent) {
    e?.preventDefault();
    const digits = cep.replace(/\D/g, "");
    if (digits.length !== 8) {
      setOptions(null);
      setNotice(null);
      setError("Digite um CEP com 8 números.");
      return;
    }
    if (!items.length) return;
    setError("");
    setNotice(null);
    setLoading(true);
    setOptions(null);
    try {
      const res = await fetch("/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cep: digits, items }),
      });
      const data = (await res.json()) as { shipping?: ShippingOption[]; notice?: string | null; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Não foi possível calcular o frete.");
        return;
      }
      saveCep(digits);
      setOptions(data.shipping ?? []);
      setNotice(data.notice ?? null);
      setQuotedKey(itemsKey);
    } catch {
      setError("Não foi possível calcular o frete. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={calculate} className={compact ? "" : "rounded-2xl border border-gray-200 p-4 dark:border-zinc-800"} noValidate>
      <label htmlFor={`${id}-cep`} className="text-sm font-bold text-gray-900 dark:text-white">{title}</label>
      <div className="mt-2 flex gap-2">
        <input
          id={`${id}-cep`}
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="00000-000"
          maxLength={9}
          value={cep}
          onChange={(e) => setCep(mask(e.target.value.replace(/\D/g, "").slice(0, 8)))}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${compact ? "h-10" : "h-12"} min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 font-mono text-sm text-gray-900 outline-none focus:border-dino-red focus:ring-2 focus:ring-dino-red/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white`}
        />
        <button
          type="submit"
          disabled={loading || !items.length}
          className={`${compact ? "h-10 px-4" : "h-12 px-5"} rounded-xl bg-gray-900 text-sm font-black text-white transition hover:bg-dino-red disabled:opacity-60 dark:bg-white dark:text-zinc-950 dark:hover:bg-dino-red dark:hover:text-white`}
        >
          {loading ? "Calculando…" : "Calcular"}
        </button>
      </div>
      <a
        href="https://buscacepinter.correios.com.br/app/endereco/index.php"
        target="_blank"
        rel="noreferrer"
        className="mt-1.5 inline-block text-[11px] text-gray-500 underline-offset-2 hover:underline dark:text-zinc-500"
      >
        Não sei meu CEP
      </a>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-xs font-semibold text-dino-red">{error}</p>
      )}
      {stale && !loading && (
        <p className="mt-2 text-xs text-gray-500 dark:text-zinc-400">
          A seleção mudou. <button type="button" className="font-bold text-dino-red underline-offset-2 hover:underline" onClick={() => calculate()}>Recalcular frete</button>
        </p>
      )}
      {options && !stale && (
        <ul className="mt-3 divide-y divide-gray-100 text-sm dark:divide-zinc-800" aria-live="polite">
          {options.map((opt) => (
            <li key={opt.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                <span className="block font-semibold text-gray-900 dark:text-white">{opt.name}</span>
                <span className="block text-xs text-gray-500 dark:text-zinc-400">{opt.time}</span>
              </span>
              <span className="font-mono font-bold text-gray-900 dark:text-white">{opt.price === 0 ? "Grátis" : formatBRL(opt.price)}</span>
            </li>
          ))}
        </ul>
      )}
      {notice && !stale && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-400/10 dark:text-amber-200" role="status">{notice}</p>
      )}
    </form>
  );
}
