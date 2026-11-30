import { handle, json, readJson, requireAdminSession } from "@/lib/server/api";
import { CheckoutError } from "@/lib/server/checkout";
import { getMeStored } from "@/lib/server/melhor-envio";
import { canSealSecrets } from "@/lib/server/secret-box";
import { quoteSuperFrete } from "@/lib/server/shipping-providers";
import { originCep } from "@/lib/server/shipping-quote";
import { getSfStored, saveSfStored, sealSf, sfPublicView, sfRuntime, type SfStored } from "@/lib/server/superfrete";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function view() {
  return { settings: sfPublicView(await getSfStored()), canSeal: canSealSecrets() };
}

export const GET = () => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  return json(await view());
});

/** Salva o SuperFrete. A chave só é trocada quando vem preenchida; vazio mantém a salva. */
export function PUT(req: Request) {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const body = await readJson(req);
    const s = await getSfStored();
    const services = str(body.services, 120).replace(/\s+/g, "");
    if (services && !/^\d+(,\d+)*$/.test(services)) throw new CheckoutError("Serviços inválidos.");
    const token = str(body.token, 4000);
    if (token && !canSealSecrets()) throw new CheckoutError("O servidor não tem chave de cifra (SETTINGS_ENCRYPTION_KEY) para guardar segredos.", 503);
    const next: SfStored = {
      ...s,
      enabled: body.enabled === true,
      services,
      token: body.clearToken === true ? null : token ? sealSf(token) : s.token ?? null,
      lastTest: token || body.clearToken === true ? null : s.lastTest ?? null,
    };
    await saveSfStored(next);
    return json(await view());
  });
}

/** Testa com o que está salvo: cota um pacote de 1 kg (20 × 15 × 10 cm) até São Paulo. Não gera custo. */
export function POST() {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const at = new Date().toISOString();
    const sf = await sfRuntime({ ignoreEnabled: true });
    let result: { ok: boolean; message: string; options?: { name: string; price: number; time: string }[] };
    if (!sf) {
      result = { ok: false, message: "Salve a chave do SuperFrete antes de testar." };
    } else {
      try {
        const from = await originCep((await getMeStored()).originCep);
        const options = await quoteSuperFrete(sf, from, "01310100", [{ quantity: 1, weight: 1, width: 15, height: 10, length: 20, insuranceValue: 100 }], 100);
        const via = sf.source === "env" ? " usando a variável SUPERFRETE_TOKEN do servidor" : "";
        result = options.length
          ? { ok: true, message: `Conexão ok${via}: ${options.length} opção(ões) de frete no teste.`, options: options.slice(0, 8) }
          : { ok: false, message: "Conectou, mas nenhum serviço escolhido respondeu para o pacote de teste." };
      } catch (e) {
        result = { ok: false, message: e instanceof Error ? e.message : "Falha ao falar com o SuperFrete." };
      }
    }
    const fresh = await getSfStored();
    await saveSfStored({ ...fresh, lastTest: { ok: result.ok, at, message: result.message } });
    return json({ ...result, ...(await view()) });
  });
}
