import { handle, json, requireAdminSession } from "@/lib/server/api";
import { getMeStored, meRuntime } from "@/lib/server/melhor-envio";
import { listMelhorEnvioServices, listSuperFreteServices } from "@/lib/server/shipping-providers";
import { originCep } from "@/lib/server/shipping-quote";
import { SF_CATALOG_SERVICES, sfRuntime } from "@/lib/server/superfrete";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Serviços de cada transportadora, para as caixas de marcar do painel (?provider=me ou ?provider=sf). Só lê. */
export function GET(req: Request) {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const provider = new URL(req.url).searchParams.get("provider");
    try {
      if (provider === "sf") {
        const sf = await sfRuntime({ ignoreEnabled: true });
        if (!sf) return json({ services: [], error: "Salve a chave do SuperFrete para listar os serviços." });
        const from = await originCep((await getMeStored()).originCep);
        return json({ services: await listSuperFreteServices(sf, from, SF_CATALOG_SERVICES) });
      }
      const rt = await meRuntime({ ignoreEnabled: true });
      if (!rt) return json({ services: [], error: "Conecte o Melhor Envio para listar os serviços." });
      return json({ services: await listMelhorEnvioServices(rt) });
    } catch (e) {
      return json({ services: [], error: e instanceof Error ? e.message : "Não foi possível listar os serviços." });
    }
  });
}
