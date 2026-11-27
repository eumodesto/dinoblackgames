import { EMAIL_TEMPLATES } from "@/lib/email-templates";
import { statusEmailTemplate } from "@/lib/order-status-config";
import { handle, json, readJson, requireAdminSession } from "@/lib/server/api";
import { resendCustomerEmail } from "@/lib/server/notify";
import { getStatusConfig } from "@/lib/server/order-status-config";
import { getSql } from "@/lib/server/sql";
import { customStatusSupported } from "@/lib/server/status-support";

export const dynamic = "force-dynamic";

const customerTemplates = new Set(EMAIL_TEMPLATES.filter((t) => (t.audience === "customer" && t.key.startsWith("order_")) || t.key === "payment_failed" || t.key === "payment_pending_reminder" || t.key === "exchange_requested").map((t) => t.key));

/**
 * Reenvia ao cliente um e-mail do pedido, com o visual da marca. `template: "status_current"` escolhe sozinho o e-mail do
 * status em que o pedido está (inclusive o personalizado, com título, descrição e assunto próprios).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const { id } = await params;
    const body = await readJson(req);
    let template = typeof body.template === "string" ? body.template : "order_shipped";
    const sql = await getSql();
    const customOk = await customStatusSupported();
    const [order] = await sql.query<{ number: string; status: string; custom_status: string | null }>(
      `select number, status::text as status, ${customOk ? "custom_status" : "null::text as custom_status"} from orders where id = $1::uuid`, [id]);
    if (!order) return json({ error: "Pedido não encontrado." }, 404);
    let subject: string | undefined;
    if (template === "status_current" || template === "order_status_update") {
      const pick = statusEmailTemplate(await getStatusConfig(), order.status, order.custom_status);
      if (!pick || (template === "order_status_update" && pick.template !== "order_status_update")) return json({ error: "O status atual do pedido não tem e-mail para o cliente." }, 422);
      template = pick.template;
      subject = pick.subject;
    } else if (!customerTemplates.has(template)) {
      return json({ error: "Template de notificação inválido." }, 422);
    }
    const result = await resendCustomerEmail(order.number, template, { subject });
    if (result === "no_email") return json({ error: "O pedido não possui e-mail para notificação." }, 422);
    if (result === "disabled") return json({ error: "Este template está desativado em Configurações → E-mails." }, 409);
    if (result !== "sent") return json({ error: "O Resend não está configurado para esta operação." }, 503);
    const label = EMAIL_TEMPLATES.find((t) => t.key === template)?.label ?? template;
    return json({ ok: true, template, label });
  });
}
