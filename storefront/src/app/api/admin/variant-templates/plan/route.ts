import { handle, json, requireAdminSession } from "@/lib/server/api";
import { getInstallmentPlan } from "@/lib/server/installments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tabela de juros e máximo de parcelas do Mercado Pago, para a prévia das parcelas no modelo de variação. */
export const GET = () => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  return json({ plan: await getInstallmentPlan() });
});
