import { handle, json, readJson } from "@/lib/server/api";
import { currentAdmin } from "@/lib/server/admin-users";
import { CustomerError, sendCustomerRecovery, setCustomerPassword } from "@/lib/server/customers";

export const dynamic = "force-dynamic";

/** `{ mode: "link" }` envia o link de recuperação; `{ mode: "set", password }` define a nova senha na hora. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const admin = await currentAdmin();
    if (!admin) return json({ error: "Não autorizado." }, 401);
    const { id } = await params;
    const body = await readJson(req);
    try {
      if (body.mode === "set") {
        await setCustomerPassword(id, typeof body.password === "string" ? body.password : "", admin.name);
        return json({ ok: true });
      }
      const via = await sendCustomerRecovery(id, admin.name);
      return json({ ok: true, via });
    } catch (error) {
      if (error instanceof CustomerError) return json({ error: error.message }, error.status);
      throw error;
    }
  });
}
