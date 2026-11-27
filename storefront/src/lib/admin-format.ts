/** Formatação usada nas telas do painel (servidor e navegador). */

export const brl = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function when(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Sao_Paulo" });
}

export function day(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR", { dateStyle: "medium", timeZone: "America/Sao_Paulo" });
}

/** "agora", "há 5 min", "há 3 dias"… e, passado um ano, a data. */
export function ago(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `há ${d} ${d === 1 ? "dia" : "dias"}`;
  const m = Math.round(d / 30);
  if (m < 12) return `há ${m} ${m === 1 ? "mês" : "meses"}`;
  return day(iso);
}

export function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export const PAYMENT_LABEL: Record<string, string> = { pix: "Pix", credit_card: "Cartão de crédito", debit_card: "Cartão de débito", boleto: "Boleto" };

/** Forma de pagamento; o débito chega como cartão com meio "deb…" no Mercado Pago. */
export function paymentLabel(method: unknown, methodId: unknown) {
  const m = String(method ?? "");
  if (m === "credit_card" && String(methodId ?? "").startsWith("deb")) return PAYMENT_LABEL.debit_card;
  return PAYMENT_LABEL[m] ?? (m || "—");
}

/** Link de WhatsApp a partir do telefone (assume Brasil quando vem sem DDI). */
export function whatsappUrl(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}`;
}
