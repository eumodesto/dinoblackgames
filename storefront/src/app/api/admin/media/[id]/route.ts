import { json, readJson, requireAdminSession, handleCatalogWrite } from "@/lib/server/api";
import { deleteMedia, updateMediaAlt } from "@/lib/server/media";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

/** Atualiza o texto alternativo (descrição da imagem). */
export const PATCH = (req: Request, { params }: { params: Promise<{ id: string }> }) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: "Imagem inválida." }, 400);
  const body = await readJson(req);
  if (typeof body.alt !== "string") return json({ error: "Informe a descrição." }, 400);
  if (!(await updateMediaAlt(id, body.alt.trim()))) return json({ error: "Imagem não encontrada." }, 404);
  return json({ ok: true });
});

/** Exclui a imagem da galeria e do armazenamento, se ela não estiver em uso. */
export const DELETE = (_req: Request, { params }: { params: Promise<{ id: string }> }) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: "Imagem inválida." }, 400);
  const result = await deleteMedia(id);
  if (result === "not_found") return json({ error: "Imagem não encontrada." }, 404);
  if (result === "in_use") return json({ error: "Esta imagem está em uso no site. Troque-a onde ela aparece antes de excluir." }, 409);
  if (result === "storage_error") return json({ error: "Não foi possível apagar o arquivo do armazenamento." }, 502);
  return json({ ok: true });
});
