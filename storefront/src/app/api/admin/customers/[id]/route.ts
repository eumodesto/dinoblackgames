import { handle, json, readJson } from "@/lib/server/api";
import { currentAdmin } from "@/lib/server/admin-users";
import { CustomerError, getCustomerDetail, setCustomerBlocked, updateCustomer } from "@/lib/server/customers";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    if (!(await currentAdmin())) return json({ error: "Não autorizado." }, 401);
    const detail = await getCustomerDetail((await params).id);
    return detail ? json(detail) : json({ error: "Cliente não encontrado." }, 404);
  });
}

/** Edita nome, telefone e e-mail, ou bloqueia/desbloqueia a conta (`{ blocked: true|false }`). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const admin = await currentAdmin();
    if (!admin) return json({ error: "Não autorizado." }, 401);
    const { id } = await params;
    const body = await readJson(req);
    try {
      if (typeof body.blocked === "boolean") {
        await setCustomerBlocked(id, body.blocked, admin.name);
      } else {
        await updateCustomer(id, {
          name: typeof body.name === "string" ? body.name : undefined,
          phone: typeof body.phone === "string" || body.phone === null ? (body.phone as string | null) : undefined,
          email: typeof body.email === "string" ? body.email : undefined,
        }, admin.name);
      }
    } catch (error) {
      if (error instanceof CustomerError) return json({ error: error.message }, error.status);
      throw error;
    }
    return json({ ok: true });
  });
}
