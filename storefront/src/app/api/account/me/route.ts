import { rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { customerFromUser, getCustomer } from "@/lib/server/customer-area";
import { CustomerError, updateCustomer } from "@/lib/server/customers";
import { currentUserRefreshing } from "@/lib/server/supabase-auth";

export async function GET() {
  return handle(async () => {
    // Renova a sessão vencida: o cabeçalho de todas as páginas pergunta aqui se o cliente está logado.
    const user = await currentUserRefreshing();
    if (!user) return json({ user: null });
    // Reaproveita o usuário já obtido: uma ida ao Supabase Auth por página, não duas.
    const customer = await customerFromUser(user);
    const name = customer?.name || (typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "");
    return json({ user: { id: user.id, email: user.email, name, confirmed: Boolean(user.email_confirmed_at) } });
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
