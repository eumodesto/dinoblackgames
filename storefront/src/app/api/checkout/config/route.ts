import { json } from "@/lib/server/api";
import { checkoutReadiness, getMpRuntime, getMpSettings } from "@/lib/server/mp-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** O que o navegador precisa saber para montar o checkout. Nunca devolve segredos. */
export async function GET() {
  const rt = await getMpRuntime();
  const ready = await checkoutReadiness(rt);
  const settings = await getMpSettings();
  return json({
    ready: ready.ok,
    db: ready.db,
    payments: ready.payments,
    shipping: ready.shipping,
    mode: rt.mode,
    publicKey: rt.publicKey,
    maxInstallments: settings.maxInstallments,
    methods: settings.methods,
  });
}
