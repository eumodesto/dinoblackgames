/**
 * Política de cancelamento, devolução e troca vista pelo cliente na área do cliente.
 * O servidor confere a mesma regra antes de registrar qualquer pedido (ver /api/account/orders/[number]/request).
 *
 * - Pagamento pendente ou recusado: cancela na hora (nada foi cobrado; o estoque volta).
 * - Pago ou em preparação: pede o cancelamento; a loja estorna antes de despachar.
 * - Enviado: não dá para cancelar; recusar a entrega ou devolver depois de receber.
 * - Entregue há até 7 dias: direito de arrependimento (art. 49 do CDC) — pede a devolução com estorno.
 * - Entregue: troca por defeito dentro da garantia.
 */
export const WITHDRAWAL_DAYS = 7;
export const WARRANTY_DAYS = 90;

export type CustomerAction = "cancel_now" | "cancel_request" | "return" | "exchange";

export type PolicyInput = {
  status: string;
  deliveredAt: string | null;
  /** Pedidos de troca/estorno ainda em análise. */
  openRequests: { kind: "exchange" | "refund" }[];
};

export type PolicyResult = {
  actions: CustomerAction[];
  /** Explica ao cliente por que não há ação, ou até quando ela vale. */
  note: string | null;
  /** Último dia do direito de arrependimento, quando entregue. */
  withdrawalUntil: string | null;
};

const DAY = 86_400_000;

export function orderPolicy(input: PolicyInput, now = Date.now()): PolicyResult {
  const refundOpen = input.openRequests.some((r) => r.kind === "refund");
  const exchangeOpen = input.openRequests.some((r) => r.kind === "exchange");
  const delivered = input.deliveredAt ? new Date(input.deliveredAt).getTime() : null;
  const withdrawalUntil = delivered ? new Date(delivered + WITHDRAWAL_DAYS * DAY).toISOString() : null;

  switch (input.status) {
    case "pending_payment":
    case "payment_failed":
      return { actions: ["cancel_now"], note: null, withdrawalUntil: null };
    case "paid":
    case "preparing":
      return refundOpen
        ? { actions: [], note: "Seu pedido de cancelamento está em análise. A loja confirma o estorno pelo e-mail.", withdrawalUntil: null }
        : { actions: ["cancel_request"], note: "Pode ser cancelado enquanto não sai para entrega. O valor é estornado na mesma forma de pagamento.", withdrawalUntil: null };
    case "shipped":
      return { actions: [], note: `O pedido já saiu para entrega e não pode mais ser cancelado. Você pode recusar o recebimento ou pedir a devolução em até ${WITHDRAWAL_DAYS} dias depois de receber.`, withdrawalUntil: null };
    case "delivered": {
      const actions: CustomerAction[] = [];
      const inWithdrawal = delivered !== null && now <= delivered + WITHDRAWAL_DAYS * DAY;
      const inWarranty = delivered === null || now <= delivered + WARRANTY_DAYS * DAY;
      if (inWithdrawal && !refundOpen) actions.push("return");
      if (inWarranty && !exchangeOpen) actions.push("exchange");
      let note: string | null = null;
      if (refundOpen || exchangeOpen) note = "Há uma solicitação em análise. A loja responde pelo e-mail ou WhatsApp.";
      else if (inWithdrawal) note = `Devolução por arrependimento até ${new Date(delivered! + WITHDRAWAL_DAYS * DAY).toLocaleDateString("pt-BR")}. Troca por defeito dentro da garantia.`;
      else if (inWarranty) note = "O prazo de arrependimento terminou. Troca por defeito segue disponível dentro da garantia.";
      else note = "Os prazos de devolução e troca deste pedido terminaram. Fale com o suporte se precisar de ajuda.";
      return { actions, note, withdrawalUntil };
    }
    case "exchange_requested":
      return { actions: [], note: "Sua troca está em andamento. Acompanhe as atualizações aqui e pelo e-mail.", withdrawalUntil };
    default:
      return { actions: [], note: null, withdrawalUntil };
  }
}

export const ACTION_COPY: Record<CustomerAction, { label: string; title: string; text: string; confirm: string; needsReason: boolean }> = {
  cancel_now: {
    label: "Cancelar pedido",
    title: "Cancelar este pedido?",
    text: "O pagamento ainda não foi aprovado, então nada será cobrado. Os itens voltam para o estoque e o Pix deixa de valer.",
    confirm: "Sim, cancelar",
    needsReason: false,
  },
  cancel_request: {
    label: "Solicitar cancelamento",
    title: "Solicitar o cancelamento",
    text: "A loja interrompe a separação e estorna o valor na mesma forma de pagamento. Você recebe a confirmação por e-mail.",
    confirm: "Enviar solicitação",
    needsReason: true,
  },
  return: {
    label: "Devolver (arrependimento)",
    title: "Solicitar devolução",
    text: "Pelo direito de arrependimento, você pode devolver em até 7 dias após receber. A loja envia as instruções de postagem e estorna o valor quando o produto chegar.",
    confirm: "Enviar solicitação",
    needsReason: true,
  },
  exchange: {
    label: "Solicitar troca",
    title: "Solicitar troca",
    text: "Conte o que aconteceu com o produto. A loja analisa e responde com os próximos passos da troca.",
    confirm: "Enviar solicitação",
    needsReason: true,
  },
};
