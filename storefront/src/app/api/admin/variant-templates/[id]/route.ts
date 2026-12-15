import { handle, json, readJson, requireAdminSession, handleCatalogWrite } from "@/lib/server/api";
import { BULK_MAX } from "@/lib/bulk-products";
import { applyTemplate, deleteTemplate, getTemplate, templateProducts, updateTemplate, UUID } from "@/lib/server/variant-templates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** O modelo e os produtos que o usam (com quantas variações têm preço personalizado). */
export const GET = (_req: Request, { params }: Ctx) => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const { id } = await params;
  const template = await getTemplate(id);
  if (!template) return json({ error: "Modelo não encontrado." }, 404);
  return json({ template, products: await templateProducts(id) });
});

/**
 * Salva o modelo e, se pedido, leva a mudança aos produtos escolhidos.
 * Corpo: { name, options, variants, applyTo?: string[], renames?: { codigo: { "nome antigo": "nome novo" } } }.
 */
export const PATCH = (req: Request, { params }: Ctx) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: "Modelo não encontrado." }, 404);
  const body = await readJson(req);
  const applyTo = Array.isArray(body.applyTo) ? [...new Set(body.applyTo.map(String))].filter((p) => UUID.test(p)) : [];
  if (applyTo.length > BULK_MAX) return json({ error: `Escolha no máximo ${BULK_MAX} produtos por vez.` }, 400);
  const template = await updateTemplate(id, body);
  if (!template) return json({ error: "Modelo não encontrado." }, 404);
  const renames: Record<string, Record<string, string>> = {};
  if (body.renames && typeof body.renames === "object") {
    for (const [code, map] of Object.entries(body.renames as Record<string, unknown>)) {
      if (!map || typeof map !== "object") continue;
      const pairs = Object.entries(map as Record<string, unknown>).filter(([from, to]) => from && typeof to === "string" && to.trim() && from !== to.trim());
      if (pairs.length) renames[code] = Object.fromEntries(pairs.map(([from, to]) => [from, String(to).trim()]));
    }
  }
  const applied = applyTo.length ? await applyTemplate(id, applyTo, renames) : [];
  return json({ template, applied });
});

/** Apaga o modelo; os produtos ficam com as opções e os preços que já têm. */
export const DELETE = (_req: Request, { params }: Ctx) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const { id } = await params;
  if (!UUID.test(id) || !(await deleteTemplate(id))) return json({ error: "Modelo não encontrado." }, 404);
  return json({ ok: true });
});
