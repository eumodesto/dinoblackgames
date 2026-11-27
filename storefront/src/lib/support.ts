import { WHATSAPP_NUMBER } from "@/lib/whatsapp";

/** Canais de atendimento da loja (Configurações → Suporte). Mostrados na área do cliente e nos pedidos. */
export type SupportSettings = {
  /** Só dígitos, com DDI (ex.: 5561992926551). */
  whatsapp: string;
  email: string;
  address: string;
  hours: string;
  /** Mensagem inicial da conversa; {pedido} vira o número do pedido quando existir. */
  message: string;
};

export const DEFAULT_SUPPORT: SupportSettings = {
  whatsapp: WHATSAPP_NUMBER,
  email: "",
  address: "",
  hours: "",
  message: "Olá! Preciso de ajuda com o pedido {pedido}.",
};

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Normaliza o número: só dígitos; número nacional (10 ou 11 dígitos) ganha o 55 do Brasil. */
export function normalizeWhatsapp(raw: unknown): string {
  const digits = typeof raw === "string" ? raw.replace(/\D/g, "") : "";
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits.slice(0, 15);
}

export function normalizeSupport(raw: unknown): SupportSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    whatsapp: normalizeWhatsapp(r.whatsapp),
    email: clip(r.email, 160).toLowerCase(),
    address: clip(r.address, 400),
    hours: clip(r.hours, 160),
    message: clip(r.message, 400) || DEFAULT_SUPPORT.message,
  };
}

/** (61) 99292-6551 a partir de 5561992926551. */
export function formatWhatsapp(digits: string): string {
  const d = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return digits ? `+${digits}` : "";
}

/** Link wa.me com a mensagem configurada; sem pedido, tira a referência ao número. */
export function supportWhatsappLink(s: SupportSettings, order?: string): string | null {
  if (!s.whatsapp) return null;
  const text = order
    ? s.message.replaceAll("{pedido}", order)
    : s.message.replace(/\s*(com\s+o\s+)?pedido\s*\{pedido\}/gi, "").replaceAll("{pedido}", "").trim() || "Olá! Preciso de ajuda.";
  return `https://wa.me/${s.whatsapp}?text=${encodeURIComponent(text)}`;
}
