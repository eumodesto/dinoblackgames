import Link from "next/link";
import { BackLink } from "@/components/admin/BackLink";
import { IntegrationIcon } from "@/components/admin/IntegrationIcon";
import { PAYMENT_METHOD_LABEL } from "@/lib/payment-gateways";
import { listPaymentGateways } from "@/lib/server/payment-providers";

export const dynamic = "force-dynamic";

const TONE = { ready: "teal", attention: "ochre", off: "coral" } as const;

/** Integrações → Pagamento: os gateways disponíveis e qual processa o checkout. */
export default async function PaymentIntegrationsPage() {
  const gateways = await listPaymentGateways();
  return (
    <div className="max-w-4xl space-y-6">
      <BackLink href="/admin/configuracoes">Voltar para configurações</BackLink>
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-dino-red">Configurações · Integrações</p>
        <h1 className="mt-2 font-display text-3xl font-black text-white">Pagamento</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-500">
          Gateways que recebem os pagamentos do checkout. Cada um tem credenciais de teste e de produção, guardadas cifradas no servidor.
        </p>
      </div>

      <ul className="space-y-3">
        {gateways.map((g) => (
          <li key={g.id}>
            <Link href={g.href} className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 transition hover:border-dino-red">
              <div className="flex min-w-0 items-start gap-4">
                <IntegrationIcon slug={g.icon} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-white">{g.name}</h2>
                    {g.active && <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-zinc-300">Gateway do checkout</span>}
                  </div>
                  <p className="mt-1 text-sm text-zinc-500">{g.description}</p>
                  <p className="mt-2 text-xs text-zinc-400">Meios: {g.methods.map((m) => PAYMENT_METHOD_LABEL[m]).join(" · ")}</p>
                  <ul className="mt-2 space-y-0.5 text-xs text-zinc-500">
                    {g.details.map((d) => <li key={d}>{d}</li>)}
                  </ul>
                </div>
              </div>
              <span className="gd-status" data-state={TONE[g.state]}><i aria-hidden="true" />{g.stateLabel}</span>
            </Link>
          </li>
        ))}
      </ul>

      <p className="rounded-xl border border-dashed border-zinc-700 p-4 text-xs leading-5 text-zinc-500">
        Novos gateways entram nesta lista quando forem integrados. Por enquanto o checkout usa um gateway por vez.
      </p>
    </div>
  );
}
