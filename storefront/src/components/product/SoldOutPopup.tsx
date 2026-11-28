"use client";

import { BellRing, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

const DISMISS_DAYS = 3;
const storageKey = (productId: string) => `dino_soldout_popup_${productId}`;

/** Fechado ou já inscrito neste produto há menos de DISMISS_DAYS: não abre de novo sozinho. */
function recentlyHandled(productId: string) {
  try {
    const at = Number(localStorage.getItem(storageKey(productId)) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

function remember(productId: string) {
  try { localStorage.setItem(storageKey(productId), String(Date.now())); } catch { /* modo privado */ }
}

/**
 * Popup "Produto indisponível" da página de um produto esgotado: pede nome e e-mail para o aviso de volta ao estoque.
 * Abre uma vez ao entrar na página; o cliente fecha no X, no fundo ou com Esc. Inscrição e fechamento valem por 3 dias.
 */
export function SoldOutPopup({ productId, productName, image }: { productId: string; productName: string; image?: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (recentlyHandled(productId)) return;
    const timer = window.setTimeout(() => setOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [productId]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    firstField.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      // Mantém o Tab dentro do popup.
      if (e.key === "Tab" && dialog.current) {
        const items = dialog.current.querySelectorAll<HTMLElement>("button, input, a[href]");
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close() {
    remember(productId);
    setOpen(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (state === "sending") return;
    setState("sending");
    try {
      const response = await fetch("/api/stock-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, name, email, source: "popup" }),
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível cadastrar agora.");
      remember(productId);
      setMessage(data.message || "Pronto! Avisamos por e-mail quando voltar ao estoque.");
      setState("done");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Não foi possível cadastrar agora.");
      setState("error");
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button type="button" aria-label="Fechar aviso" tabIndex={-1} onClick={close} className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-[2px] animate-[fadeIn_.2s_ease-out]" />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="soldout-popup-title"
        className="relative w-full max-w-2xl overflow-hidden rounded-3xl border border-amber-300 bg-white shadow-2xl shadow-black/40 animate-[popIn_.25s_ease-out] dark:border-amber-400/40 dark:bg-zinc-950"
      >
        {/* Faixa escura do topo, como no aviso do site antigo. */}
        <div className="flex items-center justify-between gap-3 bg-zinc-950 px-5 py-4 dark:bg-black">
          <h2 id="soldout-popup-title" className="font-display text-base font-black text-white sm:text-lg">
            Ahh não! Produto indisponível. <span aria-hidden>😩</span>
          </h2>
          <button type="button" onClick={close} aria-label="Fechar" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-zinc-300 transition hover:bg-white/10 hover:text-white">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="grid gap-5 p-5 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] sm:gap-6 sm:p-6">
          <div className="space-y-3 text-sm leading-relaxed text-gray-700 dark:text-zinc-300">
            {image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt="" className="hidden h-20 w-20 rounded-2xl border border-gray-200 bg-white object-contain p-1.5 opacity-60 grayscale sm:block dark:border-zinc-800" />
            )}
            <p className="font-bold text-gray-900 dark:text-white">{productName}</p>
            <p>Normalmente temos apenas uma unidade de cada item em estoque, então a dica é visitar nosso site diariamente!</p>
            <p>Curtiu algum produto? Compre antes que outra pessoa o faça.</p>
          </div>

          <div className="rounded-2xl bg-amber-300 p-5 text-zinc-950 dark:bg-amber-400">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-950 text-amber-300" aria-hidden>
                <BellRing className="h-6 w-6" />
              </span>
              <p className="font-display text-base font-black leading-tight">Quer ser avisado da chegada desse produto?</p>
            </div>

            {state === "done" ? (
              <div role="status" className="mt-5 space-y-3">
                <p className="rounded-xl bg-white/70 px-4 py-3 text-sm font-bold">{message}</p>
                <button type="button" onClick={close} className="h-12 w-full rounded-xl bg-zinc-950 text-sm font-black text-white transition hover:bg-black">
                  Continuar navegando
                </button>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-5 space-y-3">
                <label className="sr-only" htmlFor="soldout-name">Seu nome</label>
                <input ref={firstField} id="soldout-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Digite seu nome" autoComplete="name" maxLength={120}
                  className="h-12 w-full rounded-xl border border-white/60 bg-white px-4 text-sm text-zinc-900 outline-none placeholder:text-zinc-500 focus:border-zinc-950" />
                <label className="sr-only" htmlFor="soldout-email">Seu e-mail</label>
                <input id="soldout-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Digite seu e-mail" autoComplete="email" maxLength={200}
                  className="h-12 w-full rounded-xl border border-white/60 bg-white px-4 text-sm text-zinc-900 outline-none placeholder:text-zinc-500 focus:border-zinc-950" />
                {state === "error" && <p role="alert" className="text-xs font-bold text-red-800">{message}</p>}
                <button type="submit" disabled={state === "sending"} className="h-12 w-full rounded-xl bg-zinc-950 text-sm font-black text-white transition hover:bg-black disabled:opacity-60">
                  {state === "sending" ? "Enviando…" : "Avise-me quando disponível"}
                </button>
                <p className="text-[11px] leading-snug text-zinc-800">Só usamos seu e-mail para avisar sobre este produto.</p>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Página de produto aberta por um lead (cookie dino_lead_on): avisa o servidor para contar a visita de volta. */
export function LeadVisitPing({ productId }: { productId: string }) {
  useEffect(() => {
    if (!document.cookie.split("; ").some((c) => c === "dino_lead_on=1")) return;
    fetch("/api/leads/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId }), keepalive: true }).catch(() => undefined);
  }, [productId]);
  return null;
}
