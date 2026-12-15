import { handle, json, readJson, requireAdminSession, handleCatalogWrite } from "@/lib/server/api";
import { createTemplate, listTemplates, templatesSupported } from "@/lib/server/variant-templates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Modelos de variação (Play3, Xbox One…) para reaproveitar em vários produtos. */
export const GET = () => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  if (!(await templatesSupported())) return json({ templates: [], supported: false });
  return json({ templates: await listTemplates(), supported: true });
});

export const POST = (req: Request) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  if (!(await templatesSupported())) return json({ error: "Atualize o banco (migration 20261207000034) para usar modelos." }, 409);
  return json({ template: await createTemplate(await readJson(req)) }, 201);
});
