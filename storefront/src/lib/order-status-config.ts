/**
 * Gestão de status do pedido (Configurações → Status do pedido).
 *
 * Dois tipos de status:
 *  - Do sistema (os 10 de `order-status.ts`): controlam pagamento, estoque e remessa. Não podem ser apagados nem ter a etapa
 *    trocada; o admin edita nome, cor e o texto que o cliente vê. O e-mail de cada um é o template próprio (Configurações → E-mails).
 *  - Personalizados (ex.: "Aguardando retirada", "Em análise técnica"): cada um pertence a uma etapa do sistema (`base`), que
 *    define o comportamento. O pedido fica com `status` = etapa e `custom_status` = código do personalizado. O e-mail usa o template
 *    padrão "Atualização do pedido" (order_status_update), preenchido com o título e a descrição do status.
 *
 * Este arquivo é compartilhado (painel, loja e servidor): só tipos, padrões e regras puras.
 */
import { EXTENDED_STATUSES, ORDER_STATUSES, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, ORDER_TRANSITIONS, isOrderStatus, type OrderStatus, type StatusTone } from "./order-status";

export type StatusDef = {
  /** Sistema: o valor do enum. Personalizado: "c_" + identificador. */
  code: string;
  system: boolean;
  /** Etapa do sistema que define o comportamento (pagamento, estoque, remessa). No status do sistema, é ele mesmo. */
  base: OrderStatus;
  /** Nome no painel (lista, filtros, histórico). */
  label: string;
  tone: StatusTone;
  /** Personalizado desativado some das opções; pedidos que já estão nele continuam mostrando o nome. */
  active: boolean;
  /** Título que o cliente vê na página do pedido e que vai no e-mail ({{status_title}}). */
  customerTitle: string;
  /** Descrição para o cliente: próximos passos, prazos ({{status_description}}). */
  customerText: string;
  /** Personalizado: se desligado, o cliente continua vendo o título e a descrição da etapa. */
  visibleToCustomer: boolean;
  /** Personalizado: envia o e-mail "Atualização do pedido" ao entrar neste status. */
  notifyEmail: boolean;
  /** Personalizado: assunto próprio do e-mail (vazio = assunto do template). Aceita variáveis. */
  emailSubject: string;
  position: number;
};

export type StatusConfig = { statuses: StatusDef[] };

/** Etapas que aceitam status personalizados: depois do pagamento, quando a operação da loja varia. */
export const CUSTOM_BASES: readonly OrderStatus[] = ["paid", "preparing", "shipped", "delivered", "exchange_requested", "returned"];

export const TONES: { value: StatusTone; label: string }[] = [
  { value: "wait", label: "Âmbar (aguardando)" },
  { value: "info", label: "Azul (em andamento)" },
  { value: "ok", label: "Verde (concluído)" },
  { value: "bad", label: "Vermelho (problema)" },
];

/** Texto padrão que o cliente vê em cada status do sistema (o mesmo que a página do pedido mostrava). */
export const DEFAULT_CUSTOMER_COPY: Record<OrderStatus, { title: string; text: string }> = {
  pending_payment: { title: "Pagamento pendente", text: "Assim que o pagamento for confirmado, começamos a separar o seu pedido." },
  payment_failed: { title: "Pagamento recusado", text: "Não conseguimos aprovar o pagamento. Seus itens continuam reservados por pouco tempo: tente outro cartão ou pague por Pix." },
  paid: { title: "Pagamento aprovado!", text: "Recebemos o seu pagamento. Vamos separar e enviar o pedido e avisar você por e-mail." },
  preparing: { title: "Em preparação", text: "Estamos separando, testando e embalando os seus itens." },
  shipped: { title: "Saiu para entrega", text: "O seu pedido está a caminho." },
  delivered: { title: "Pedido entregue", text: "Esperamos que você curta! Qualquer problema, fale com a gente." },
  exchange_requested: { title: "Pedido de troca em análise", text: "Recebemos a sua solicitação de troca. Nossa equipe responde com os próximos passos em até 2 dias úteis." },
  returned: { title: "Pedido devolvido", text: "Este pedido foi devolvido." },
  refunded: { title: "Pedido estornado", text: "O valor deste pedido foi devolvido. O prazo para aparecer depende do banco ou da operadora do cartão." },
  cancelled: { title: "Pedido cancelado", text: "O pedido foi cancelado e os itens voltaram ao estoque. Você pode fazer um novo pedido quando quiser." },
};

/** Template de e-mail de cada status do sistema (fica em Configurações → E-mails). */
export const SYSTEM_EMAIL_TEMPLATE: Partial<Record<OrderStatus, string>> = {
  paid: "order_paid",
  payment_failed: "payment_failed",
  preparing: "order_preparing",
  shipped: "order_shipped",
  delivered: "order_delivered",
  cancelled: "order_cancelled",
  exchange_requested: "exchange_requested",
  refunded: "order_refunded",
};

/** Template padrão dos status personalizados. */
export const CUSTOM_STATUS_TEMPLATE = "order_status_update";

export function systemDef(code: OrderStatus, position: number): StatusDef {
  const copy = DEFAULT_CUSTOMER_COPY[code];
  return {
    code, system: true, base: code, label: ORDER_STATUS_LABEL[code], tone: ORDER_STATUS_TONE[code], active: true,
    customerTitle: copy.title, customerText: copy.text, visibleToCustomer: true, notifyEmail: true, emailSubject: "", position,
  };
}

export const defaultStatusConfig = (): StatusConfig => ({ statuses: ORDER_STATUSES.map((s, i) => systemDef(s, i)) });

const text = (v: unknown, fallback: string, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback);
const isTone = (v: unknown): v is StatusTone => v === "wait" || v === "ok" || v === "bad" || v === "info";
const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

/** Código de um status personalizado novo a partir do nome (único na lista). */
export function customCode(label: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const root = `c_${slug(label) || "status"}`;
  let code = root;
  for (let i = 2; used.has(code); i++) code = `${root}_${i}`;
  return code;
}

/**
 * Lê a configuração salva (ou enviada pelo painel) e completa o que faltar: os 10 status do sistema sempre existem,
 * na posição salva; personalizados inválidos são descartados.
 */
export function normalizeStatusConfig(raw: unknown): StatusConfig {
  const list = raw && typeof raw === "object" && Array.isArray((raw as StatusConfig).statuses) ? (raw as StatusConfig).statuses : [];
  const out: StatusDef[] = [];
  const seen = new Set<string>();
  list.forEach((item, i) => {
    if (!item || typeof item !== "object") return;
    const r = item as Partial<StatusDef>;
    const code = typeof r.code === "string" ? r.code.trim() : "";
    if (!code || seen.has(code)) return;
    if (isOrderStatus(code)) {
      const d = systemDef(code, i);
      out.push({
        ...d,
        label: text(r.label, d.label, 60), tone: isTone(r.tone) ? r.tone : d.tone,
        customerTitle: text(r.customerTitle, d.customerTitle, 120), customerText: text(r.customerText, d.customerText, 600), position: i,
      });
      seen.add(code);
      return;
    }
    if (!/^c_[a-z0-9_]{1,48}$/.test(code) || !isOrderStatus(r.base) || !CUSTOM_BASES.includes(r.base)) return;
    const label = text(r.label, "", 60);
    if (!label) return;
    out.push({
      code, system: false, base: r.base, label, tone: isTone(r.tone) ? r.tone : "info", active: r.active !== false,
      customerTitle: text(r.customerTitle, label, 120), customerText: text(r.customerText, "", 600),
      visibleToCustomer: r.visibleToCustomer !== false, notifyEmail: r.notifyEmail === true, emailSubject: text(r.emailSubject, "", 200), position: i,
    });
    seen.add(code);
  });
  // Status do sistema que não vieram (configuração antiga ou corrompida) entram no fim, com o padrão.
  for (const s of ORDER_STATUSES) if (!seen.has(s)) out.push(systemDef(s, out.length));
  return { statuses: out.map((d, i) => ({ ...d, position: i })) };
}

/**
 * E-mail que o cliente recebe quando o pedido entra neste status (toda mudança feita pela equipe avisa o cliente).
 * Sistema: o template da etapa; sem template próprio, o "Atualização do pedido". Personalizado: "Atualização do pedido".
 */
export function statusChangeEmail(def: StatusDef): { template: string; subject?: string } {
  if (def.system) return { template: SYSTEM_EMAIL_TEMPLATE[def.base] ?? CUSTOM_STATUS_TEMPLATE };
  return { template: CUSTOM_STATUS_TEMPLATE, subject: def.emailSubject || undefined };
}

/**
 * Template do e-mail do status atual (reenvio manual pelo painel). Personalizado: "Atualização do pedido" com o título, a
 * descrição e o assunto próprio do status. Sistema: o template da etapa; aguardando pagamento = "Pedido recebido".
 */
export function statusEmailTemplate(config: StatusConfig, status: string, custom?: string | null): { template: string; subject?: string; label: string } | null {
  const def = resolveStatus(config, status, custom);
  if (!def.system) return { template: CUSTOM_STATUS_TEMPLATE, subject: def.emailSubject || undefined, label: def.label };
  const template = def.base === "pending_payment" ? "order_created" : SYSTEM_EMAIL_TEMPLATE[def.base];
  return template ? { template, label: def.label } : null;
}

/** Status efetivo de um pedido: o personalizado (se existir e for da mesma etapa) ou o do sistema. */
export function resolveStatus(config: StatusConfig, status: string, custom?: string | null): StatusDef {
  const base = isOrderStatus(status) ? status : "pending_payment";
  const c = custom ? config.statuses.find((d) => d.code === custom && !d.system && d.base === base) : undefined;
  return c ?? config.statuses.find((d) => d.code === base) ?? systemDef(base, 0);
}

/** O que o cliente vê: personalizado oculto ao cliente mostra o texto da etapa. */
export function customerView(config: StatusConfig, status: string, custom?: string | null): { code: string; label: string; title: string; text: string; tone: StatusTone } {
  const def = resolveStatus(config, status, custom);
  const shown = def.system || def.visibleToCustomer ? def : resolveStatus(config, status, null);
  return { code: shown.code, label: shown.label, title: shown.customerTitle, text: shown.customerText, tone: shown.tone };
}

/**
 * Para onde o pedido pode ir: as etapas permitidas pelo sistema (e os personalizados delas), os outros personalizados da
 * etapa atual e, se o pedido está num personalizado, a própria etapa.
 */
export function statusChoices(config: StatusConfig, status: string, custom: string | null | undefined, opts: { extended: boolean; customSupported: boolean }): StatusDef[] {
  if (!isOrderStatus(status)) return [];
  const current = resolveStatus(config, status, custom);
  const bases = ORDER_TRANSITIONS[status].filter((s) => opts.extended || !EXTENDED_STATUSES.includes(s));
  return config.statuses.filter((d) => {
    if (d.code === current.code) return false;
    if (d.system) return bases.includes(d.base) || (d.base === status && !current.system);
    if (!opts.customSupported || !d.active) return false;
    return d.base === status || bases.includes(d.base);
  });
}
