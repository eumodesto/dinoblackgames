import { cookies } from "next/headers";
import { handle, json, readJson } from "@/lib/server/api";
import { LEAD_COOKIE, recordLeadVisit } from "@/lib/server/stock-alerts";

export const dynamic = "force-dynamic";

/** A página do produto avisa que abriu; se o navegador é de um lead que pediu aviso deste produto, conta a visita de volta. */
export const POST = (req: Request) => handle(async () => {
  const token = (await cookies()).get(LEAD_COOKIE)?.value;
  if (!token) return json({ ok: true });
  const body = await readJson(req);
  const productId = typeof body.productId === "string" ? body.productId : "";
  await recordLeadVisit(token, productId);
  return json({ ok: true });
});
