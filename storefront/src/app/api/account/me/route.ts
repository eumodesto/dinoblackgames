import { rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { getCustomer } from "@/lib/server/customer-area";
import { CustomerError, updateCustomer } from "@/lib/server/customers";
import { currentUser } from "@/lib/server/supabase-auth";

export async function GET() {
  return handle(async () => {
    const user = await currentUser();
    return json({ user: user ? { id: user.id, email: user.email, name: user.user_metadata?.full_name ?? "" } : null });
  });
}

/** Área do cliente → Meus dados: o próprio cliente altera nome e celular (o e-mail é o login e fica como está). */
export async function PATCH(req: Request) {
  return handle(async () => {
    const customer = await getCustomer();
    if (!customer) return json({ error: "Entre na sua conta para continuar." }, 401);
    const limited = await rateLimit("accountUpdate", [customer.id]);
    if (limited) return limited;
    const body = await readJson(req);
    try {
      await updateCustomer(customer.id, { name: String(body.name ?? ""), phone: typeof body.phone === "string" ? body.phone : null }, `cliente:${customer.id}`);
    } catch (error) {
      if (error instanceof CustomerError) return json({ error: error.message }, error.status);
      throw error;
    }
    return json({ ok: true });
  });
}
