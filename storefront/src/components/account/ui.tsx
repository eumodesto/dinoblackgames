import Link from "next/link";
import { Mail, MapPin, MessageCircle, Clock, Package } from "lucide-react";
import { TONE_CLASS, type StatusTone } from "@/lib/order-status";
import { formatWhatsapp, supportWhatsappLink, type SupportSettings } from "@/lib/support";

/** Peças visuais da área do cliente, no mesmo padrão das telas do painel. */
export const card = "rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5";
export const eyebrow = "text-xs font-bold uppercase tracking-[0.18em] text-zinc-500";
export const primaryBtn = "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-dino-red px-5 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-60";
export const ghostBtn = "inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 text-sm font-bold text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:opacity-60";

export function StatusBadge({ label, tone }: { label: string; tone: StatusTone }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-bold ${TONE_CLASS[tone]}`}>{label}</span>;
}

export function Thumb({ src, alt, size = 56 }: { src: string | null | undefined; alt: string; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- miniatura do pedido (URL já otimizada do catálogo)
    <img src={src} alt={alt} width={size} height={size} loading="lazy" className="shrink-0 rounded-xl border border-zinc-800 bg-white object-contain" style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-500" style={{ width: size, height: size }}><Package className="h-5 w-5" /></span>
  );
}

export function PageHead({ kicker, title, text, children }: { kicker?: string; title: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && <p className="text-xs font-bold uppercase tracking-[0.2em] text-dino-red">{kicker}</p>}
        <h1 className="mt-2 font-display text-3xl font-black text-white">{title}</h1>
        {text && <p className="mt-2 max-w-2xl text-sm text-zinc-500">{text}</p>}
      </div>
      {children}
    </div>
  );
}

/** Canais de atendimento configurados em Configurações → Suporte. */
export function SupportCard({ support, order, compact }: { support: SupportSettings; order?: string; compact?: boolean }) {
  const wa = supportWhatsappLink(support, order);
  return (
    <section className={card}>
      <p className={eyebrow}>Atendimento</p>
      <h2 className="mt-2 font-bold text-white">{order ? `Ajuda com o pedido ${order}` : "Fale com a loja"}</h2>
      {!compact && <p className="mt-1 text-sm text-zinc-500">Dúvidas sobre entrega, pagamento, troca ou garantia: responda direto com a equipe.</p>}
      <div className="mt-4 grid gap-2">
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-bold text-white transition hover:brightness-105">
            <MessageCircle className="h-4 w-4" aria-hidden /> Chamar no WhatsApp
          </a>
        )}
        {support.email && (
          <a href={`mailto:${support.email}${order ? `?subject=${encodeURIComponent(`Pedido ${order}`)}` : ""}`} className={ghostBtn}>
            <Mail className="h-4 w-4" aria-hidden /> {support.email}
          </a>
        )}
      </div>
      {(support.whatsapp || support.hours || support.address) && !compact && (
        <ul className="mt-4 space-y-2 text-sm text-zinc-400">
          {support.whatsapp && <li className="flex gap-2"><MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" aria-hidden />{formatWhatsapp(support.whatsapp)}</li>}
          {support.hours && <li className="flex gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" aria-hidden />{support.hours}</li>}
          {support.address && <li className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" aria-hidden /><span className="whitespace-pre-line">{support.address}</span></li>}
        </ul>
      )}
      {compact && <Link href="/conta/suporte" className="mt-3 inline-block text-xs font-bold text-zinc-500 hover:text-white">Todos os canais →</Link>}
    </section>
  );
}

/** Pedido aguardando ação do cliente ou acompanhamento. */
export const ACTIVE_STATUSES = ["pending_payment", "payment_failed", "paid", "preparing", "shipped", "exchange_requested"];
export const DONE_STATUSES = ["delivered"];
export const CLOSED_STATUSES = ["cancelled", "returned", "refunded"];
export const PAID_STATUSES = ["paid", "preparing", "shipped", "delivered", "exchange_requested"];
