import { handle, json, requireAdminSession } from "@/lib/server/api";
import { isMediaOrigin, listMedia, syncMedia } from "@/lib/server/media";

export const dynamic = "force-dynamic";

/** Lista a Galeria: busca por nome, filtro por origem e por uso, paginada. */
export const GET = (req: Request) => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const url = new URL(req.url);
  const origin = url.searchParams.get("origem");
  const usage = url.searchParams.get("uso");
  // Abrir a galeria já traz as imagens que o site passou a usar por outros caminhos (importação, links colados).
  if ((Number(url.searchParams.get("pagina")) || 1) === 1) await syncMedia(url.searchParams.get("sincronizar") === "1");
  const result = await listMedia({
    q: url.searchParams.get("q") ?? "",
    origin: isMediaOrigin(origin) ? origin : null,
    usage: usage === "used" || usage === "unused" ? usage : "all",
    page: Number(url.searchParams.get("pagina")) || 1,
  });
  return json(result);
});
