import { handle, json, readJson, requireAdminSession } from "@/lib/server/api";
import { CheckoutError } from "@/lib/server/checkout";
import { env } from "@/lib/server/env";
import { getMeStored, meAccount, meRuntime, publicView, saveMeStored, seal, type MeStored } from "@/lib/server/melhor-envio";
import { canSealSecrets } from "@/lib/server/secret-box";
import { quoteMelhorEnvio } from "@/lib/server/shipping-providers";
import { sfRuntime } from "@/lib/server/superfrete";
import { onlyDigits } from "@/lib/shipping";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Situação para o painel: configuração sem segredos, e se há chaves nas variáveis de ambiente. */
async function view() {
  const s = await getMeStored();
  return {
    settings: publicView(s),
    canSeal: canSealSecrets(),
    envToken: Boolean(env.melhorEnvioToken),
    superfrete: Boolean(await sfRuntime()),
  };
}

export const GET = () => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  return json(await view());
});

/** Salva a configuração. Segredos só são trocados quando vêm preenchidos; vazio mantém o salvo. */
export function PUT(req: Request) {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const body = await readJson(req);
    const s = await getMeStored();

    const environment = body.environment === "production" ? "production" : "sandbox";
    const authMode = body.authMode === "oauth" ? "oauth" : "token";
    const originCep = onlyDigits(str(body.originCep, 12));
    if (originCep && originCep.length !== 8) throw new CheckoutError("CEP de origem precisa ter 8 números.");
    const contactEmail = str(body.contactEmail, 160);
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw new CheckoutError("E-mail de contato técnico inválido.");
    const services = str(body.services, 120).replace(/\s+/g, "");
    if (services && !/^\d+(,\d+)*$/.test(services)) throw new CheckoutError("Serviços: use números separados por vírgula (ex.: 1,2,3,4,17).");
    const extraDays = Math.trunc(Number(body.extraDays) || 0);
    if (extraDays < 0 || extraDays > 30) throw new CheckoutError("Dias de preparo devem ficar entre 0 e 30.");
    const clientId = str(body.clientId, 120);

    const token = str(body.token, 4000);
    const clientSecret = str(body.clientSecret, 400);
    if ((token || clientSecret) && !canSealSecrets()) {
      throw new CheckoutError("O servidor não tem chave de cifra (SETTINGS_ENCRYPTION_KEY) para guardar segredos.", 503);
    }

    // Credenciais de sandbox não valem em produção (e vice-versa): trocar de ambiente ou de app desconecta o OAuth.
    const resetOauth = environment !== s.environment || clientId !== (s.clientId ?? "") || body.disconnectOauth === true;
    const next: MeStored = {
      ...s,
      enabled: body.enabled === true,
      environment,
      authMode,
      role: body.role === "fallback" || body.role === "combined" ? body.role : "primary",
      originCep,
      contactEmail,
      services,
      receipt: body.receipt === true,
      ownHand: body.ownHand === true,
      extraDays,
      clientId,
      token: body.clearToken === true ? null : token ? seal(token) : s.token ?? null,
      clientSecret: clientSecret ? seal(clientSecret) : s.clientSecret ?? null,
      oauth: resetOauth ? null : s.oauth ?? null,
      lastTest: environment !== s.environment || token || resetOauth ? null : s.lastTest ?? null,
    };
    if (next.enabled && !originCep && env.shippingOriginCep.length !== 8) {
      throw new CheckoutError("Informe o CEP de origem (de onde os pacotes saem) antes de ativar.");
    }
    await saveMeStored(next);
    return json(await view());
  });
}

/** Testa a conexão com o que está salvo: cota um pacote de exemplo (não compra nem gera etiqueta). */
export function POST() {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const s = await getMeStored();
    const at = new Date().toISOString();
    const rt = await meRuntime({ ignoreEnabled: true });
    let result: { ok: boolean; message: string; options?: { name: string; price: number; time: string }[]; account?: string | null };

    if (!rt) {
      result = { ok: false, message: s.authMode === "oauth" ? "Conecte a conta pelo botão “Conectar com o Melhor Envio”." : "Salve um token antes de testar." };
    } else {
      const origin = s.originCep || env.shippingOriginCep;
      if (origin.length !== 8) {
        result = { ok: false, message: "Informe o CEP de origem para testar a cotação." };
      } else {
        try {
          // Pacote de exemplo: 1 kg, 20 × 15 × 10 cm, até a Av. Paulista (SP).
          const options = await quoteMelhorEnvio(rt, origin, "01310100", [{ id: "teste", quantity: 1, weight: 1, width: 15, height: 10, length: 20, insuranceValue: 100 }]);
          const account = await meAccount(rt);
          const via = rt.source === "env" ? " usando a variável MELHOR_ENVIO_TOKEN do servidor (nenhum token salvo no painel)" : ` (${rt.environment === "sandbox" ? "sandbox" : "produção"})`;
          result = options.length
            ? { ok: true, message: `Conexão ok${via}${account ? `, conta ${account}` : ""}: ${options.length} opção(ões) de frete no teste.`, options: options.slice(0, 6), account }
            : { ok: false, message: "Conectou, mas nenhuma transportadora respondeu para o pacote de teste. Confira os serviços ativos na sua conta." };
        } catch (e) {
          result = { ok: false, message: e instanceof Error ? e.message : "Falha ao falar com o Melhor Envio." };
        }
      }
    }

    const fresh = await getMeStored();
    await saveMeStored({ ...fresh, lastTest: { ok: result.ok, at, message: result.message } });
    return json({ ...result, ...(await view()) });
  });
}
