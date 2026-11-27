import "server-only";
import { PAYMENT_GATEWAYS, PAYMENT_GATEWAY_IDS, type PaymentGatewayId, type PaymentGatewayInfo } from "@/lib/payment-gateways";
import { checkoutReadiness, getMpGateway, getMpRuntime } from "./mp-settings";

/**
 * Registro dos gateways de pagamento no servidor: cada um informa a própria situação para a tela Integrações → Pagamento.
 * Hoje o checkout usa sempre o Mercado Pago; quando houver um segundo gateway, a escolha do ativo entra aqui
 * (activePaymentGateway) e o checkout passa a chamar o provedor por esta interface.
 */
export type PaymentGatewayStatus = PaymentGatewayInfo & {
  active: boolean;
  /** Tone do selo: pronto, atenção ou desligado. */
  state: "ready" | "attention" | "off";
  stateLabel: string;
  details: string[];
};

type StatusFn = () => Promise<Omit<PaymentGatewayStatus, keyof PaymentGatewayInfo | "active">>;

const STATUS: Record<PaymentGatewayId, StatusFn> = {
  mercadopago: async () => {
    const [rt, gateway] = await Promise.all([getMpRuntime(), getMpGateway()]);
    const ready = await checkoutReadiness(rt);
    const where =
      rt.source === "panel"
        ? `Credenciais do painel · ambiente de ${rt.environment === "production" ? "produção" : "teste"}`
        : rt.mode === "simulated"
          ? "Modo simulado (variáveis do servidor): ninguém é cobrado"
          : "Credenciais das variáveis do servidor (MP_MODE=live)";
    const details = [where];
    if (gateway.lastTest) details.push(`Último teste: ${gateway.lastTest.ok ? "ok" : "falhou"} (${new Date(gateway.lastTest.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })})`);
    if (!ready.payments) details.push("Faltam credenciais para receber pagamentos neste ambiente.");
    const real = rt.mode === "live" && rt.environment !== "test";
    return {
      state: !ready.payments ? "attention" : real ? "ready" : "attention",
      stateLabel: !ready.payments ? "Falta configurar" : real ? "Recebendo (produção)" : rt.mode === "simulated" ? "Simulado" : "Teste",
      details,
    };
  },
};

/** Gateway que processa os pagamentos do checkout. */
export function activePaymentGateway(): PaymentGatewayId {
  return "mercadopago";
}

export async function listPaymentGateways(): Promise<PaymentGatewayStatus[]> {
  const active = activePaymentGateway();
  return Promise.all(
    PAYMENT_GATEWAY_IDS.map(async (id) => ({ ...PAYMENT_GATEWAYS[id], active: id === active, ...(await STATUS[id]()) })),
  );
}
