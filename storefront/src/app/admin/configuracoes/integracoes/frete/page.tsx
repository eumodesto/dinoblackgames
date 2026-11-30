import { headers } from "next/headers";
import { BackLink } from "@/components/admin/BackLink";
import MelhorEnvioIntegrationForm from "@/components/admin/MelhorEnvioIntegrationForm";
import SuperFreteIntegrationForm from "@/components/admin/SuperFreteIntegrationForm";
import { env } from "@/lib/server/env";
import { getMeStored } from "@/lib/server/melhor-envio";
import { getSfStored, sfRuntime } from "@/lib/server/superfrete";

export const dynamic = "force-dynamic";

function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span className="gd-status" data-state={ok ? "teal" : "ochre"}><i aria-hidden="true" />{children}</span>;
}

/** Frete: Melhor Envio e SuperFrete configurados pelo painel (com as variáveis de ambiente como reserva) e a situação. */
export default async function ShippingIntegrationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const callbackUrl = `${proto}://${host}/api/admin/shipping/melhor-envio/callback`;
  const meMessage = typeof params.me === "string" ? params.me.slice(0, 200) : null;
  const flash = meMessage ? { message: meMessage, ok: params.ok === "1" } : null;

  const me = await getMeStored();
  const mePanel = me.enabled && Boolean(me.authMode === "oauth" ? me.oauth : me.token);
  const [sfStored, sf] = await Promise.all([getSfStored(), sfRuntime()]);
  const superfrete = Boolean(sf);
  const sfText = sf ? (sf.source === "panel" ? "Ativo com a chave do painel." : "Ativo com a variável do servidor.") : !sfStored.enabled ? "Desligado no painel." : "Sem chave (opcional).";
  const origin = me.originCep || env.shippingOriginCep;
  const rows: { name: string; text: string; ok: boolean; variable?: string }[] = [
    { name: "Melhor Envio", text: mePanel ? `Conectado pelo painel (${me.environment === "sandbox" ? "sandbox" : "produção"}).` : env.melhorEnvioToken ? "Usando a variável do servidor." : "Não conectado.", ok: mePanel || Boolean(env.melhorEnvioToken), variable: mePanel ? undefined : "MELHOR_ENVIO_TOKEN" },
    { name: "SuperFrete", text: sfText, ok: superfrete, variable: sf?.source === "panel" ? undefined : "SUPERFRETE_TOKEN" },
    { name: "CEP de origem", text: origin.length === 8 ? `${origin.slice(0, 5)}-${origin.slice(5)}` : "Não definido: usa o CEP salvo nas configurações da loja ou o padrão.", ok: origin.length === 8 },
  ];
  const ready = mePanel || superfrete || Boolean(env.melhorEnvioToken);

  return (
    <div className="max-w-4xl space-y-6">
      <BackLink href="/admin/configuracoes">Voltar para configurações</BackLink>
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-dino-red">Configurações · Integrações</p>
        <h1 className="mt-2 font-display text-3xl font-black text-white">Frete</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-500">Cálculo de frete pelo CEP, com o peso e as medidas de cada produto, na página do produto, no carrinho e no checkout.</p>
      </div>

      <MelhorEnvioIntegrationForm callbackUrl={callbackUrl} flash={flash} />

      <SuperFreteIntegrationForm />

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-white">Situação</h2>
          <Status ok={ready}>{ready ? "Pronto para calcular" : "Falta configurar"}</Status>
        </div>
        <ul className="mt-4 divide-y divide-zinc-800 rounded-xl border border-zinc-800">
          {rows.map((r) => (
            <li key={r.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <div className="font-semibold text-white">{r.name}</div>
                <div className="text-xs text-zinc-500">{r.text}</div>
              </div>
              <div className="flex items-center gap-3">
                {r.variable && <code className="rounded bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400">{r.variable}</code>}
                <Status ok={r.ok}>{r.ok ? "Ok" : "Pendente"}</Status>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs leading-5 text-zinc-500">
          Sem nenhuma transportadora ativa, o cliente vê um aviso para combinar a entrega pelo WhatsApp (a retirada na loja continua para CEPs do DF).
          Produtos sem peso e medidas são cotados com um pacote padrão de 800 g e 30 × 12 × 40 cm: preencha em Produtos → Dimensões para entrega.
        </p>
      </section>
    </div>
  );
}
