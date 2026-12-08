import "server-only";
import { env } from "./env";
import { getSql } from "./sql";
import { customStatusSupported } from "./status-support";
import { resendAuthReady, sendPasswordReset } from "./auth-emails";
import { authRequest } from "./supabase-auth";
import { isLegacySql } from "@/lib/legacy-orders";

/**
 * Clientes da loja = contas do Supabase (auth.users + profiles). Os pedidos de um cliente são os da conta e também os feitos
 * sem login com o mesmo e-mail (muita gente compra como convidado e só depois cria a conta).
 * "Compras" contam só pedidos pagos que não foram cancelados nem estornados.
 */

export class CustomerError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Pedidos do cliente: da conta ou, sem conta, com o mesmo e-mail. `$1` = id, `$2` = e-mail. */
const ORDER_MATCH = "(o.user_id = $1::uuid or (o.user_id is null and lower(coalesce(o.customer_email, o.guest_email)) = lower($2)))";
const PURCHASE = "o.paid_at is not null and o.status::text not in ('cancelled', 'refunded', 'pending_payment', 'payment_failed', 'expired')";

export type CustomerListItem = {
  id: string; name: string; email: string; phone: string | null; createdAt: string; blocked: boolean; confirmed: boolean;
  purchases: number; orders: number; spent: number; lastOrderAt: string | null; lastSeenAt: string | null;
};

export type CustomerListQuery = { q?: string; filter?: string; sort?: string; page?: number; limit?: number };

const SORTS: Record<string, string> = {
  recent: "p.created_at desc",
  spent: "spent desc, p.created_at desc",
  purchases: "purchases desc, p.created_at desc",
  last_order: "last_order_at desc nulls last",
  last_seen: "last_seen_at desc nulls last",
  name: "lower(p.full_name)",
};

export async function listCustomers(query: CustomerListQuery = {}): Promise<{ rows: CustomerListItem[]; total: number }> {
  const sql = await getSql();
  const params: unknown[] = [];
  const where: string[] = [];
  const q = (query.q ?? "").trim();
  if (q) {
    params.push(`%${q}%`);
    const i = params.length;
    params.push(q.replace(/\D/g, ""));
    where.push(`(p.full_name ilike $${i} or p.email ilike $${i} or ($${i + 1} <> '' and regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g') like '%' || $${i + 1} || '%'))`);
  }
  if (query.filter === "blocked") where.push("(not p.is_active or u.banned_until > now())");
  if (query.filter === "active") where.push("(p.is_active and (u.banned_until is null or u.banned_until <= now()))");
  if (query.filter === "buyers") where.push("stats.purchases > 0");
  if (query.filter === "no_orders") where.push("stats.orders = 0");
  if (query.filter === "unconfirmed") where.push("u.email_confirmed_at is null");
  const cond = where.length ? `where ${where.join(" and ")}` : "";
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
  const offset = (Math.max(query.page ?? 1, 1) - 1) * limit;
  const order = SORTS[query.sort ?? ""] ?? SORTS.recent;

  const base = `from profiles p
    left join app_private.auth_users u on u.id = p.id
    left join lateral (
      select count(*)::int as orders,
             count(*) filter (where ${PURCHASE})::int as purchases,
             coalesce(sum(o.total) filter (where ${PURCHASE}), 0)::numeric as spent,
             max(o.placed_at) as last_order_at
        from orders o
       where o.user_id = p.id or (o.user_id is null and lower(coalesce(o.customer_email, o.guest_email)) = lower(p.email))
    ) stats on true
    ${cond}`;
  const [rows, [{ total }]] = await Promise.all([
    sql.query<Record<string, unknown>>(
      `select p.id, p.full_name, p.email, p.phone, p.created_at, p.is_active, u.banned_until, u.email_confirmed_at,
              stats.orders, stats.purchases, stats.spent, stats.last_order_at,
              greatest(u.last_sign_in_at, (select max(e.created_at) from analytics_events e where e.user_id = p.id)) as last_seen_at
       ${base}
       order by ${order}
       limit ${limit} offset ${offset}`,
      params,
    ),
    sql.query<{ total: number }>(`select count(*)::int as total ${base}`, params),
  ]);
  return {
    total: Number(total),
    rows: rows.map((r) => ({
      id: String(r.id),
      name: String(r.full_name ?? ""),
      email: String(r.email ?? ""),
      phone: (r.phone as string | null) ?? null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      blocked: isBlocked(r),
      confirmed: Boolean(r.email_confirmed_at),
      purchases: Number(r.purchases ?? 0),
      orders: Number(r.orders ?? 0),
      spent: Number(r.spent ?? 0),
      lastOrderAt: r.last_order_at ? new Date(String(r.last_order_at)).toISOString() : null,
      lastSeenAt: r.last_seen_at ? new Date(String(r.last_seen_at)).toISOString() : null,
    })),
  };
}

/** Comprador sem conta: e-mail que só aparece em pedidos (ex.: os importados do site antigo, ou compras como convidado). */
export type GuestBuyer = {
  email: string; name: string; phone: string | null; purchases: number; orders: number; spent: number;
  firstOrderAt: string | null; lastOrderAt: string | null; legacyOrders: number;
};

const GUEST_SORTS: Record<string, string> = {
  recent: "last_order_at desc nulls last",
  spent: "spent desc, last_order_at desc",
  purchases: "purchases desc, last_order_at desc",
  last_order: "last_order_at desc nulls last",
  last_seen: "last_order_at desc nulls last",
  name: "lower(name)",
};

/** Agrupa por e-mail os pedidos sem conta cujo e-mail não tem cadastro na loja. Quando a pessoa criar a conta, sai daqui e vai para a lista de contas, com estas compras. */
export async function listGuestBuyers(query: CustomerListQuery = {}): Promise<{ rows: GuestBuyer[]; total: number }> {
  const sql = await getSql();
  const params: unknown[] = [];
  const q = (query.q ?? "").trim();
  let having = "";
  if (q) {
    params.push(`%${q}%`);
    params.push(q.replace(/\D/g, ""));
    having = `where (g.name ilike $1 or g.email ilike $1 or ($2 <> '' and regexp_replace(coalesce(g.phone, ''), '\\D', '', 'g') like '%' || $2 || '%'))`;
  }
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
  const offset = (Math.max(query.page ?? 1, 1) - 1) * limit;
  const order = GUEST_SORTS[query.sort ?? ""] ?? GUEST_SORTS.recent;
  const base = `from (
      select lower(coalesce(o.customer_email, o.guest_email)) as email,
             (array_agg(o.customer_name order by o.placed_at desc) filter (where coalesce(o.customer_name, '') <> ''))[1] as name,
             (array_agg(o.customer_phone order by o.placed_at desc) filter (where coalesce(o.customer_phone, '') <> ''))[1] as phone,
             count(*)::int as orders,
             count(*) filter (where ${PURCHASE})::int as purchases,
             coalesce(sum(o.total) filter (where ${PURCHASE}), 0)::numeric as spent,
             min(o.placed_at) as first_order_at, max(o.placed_at) as last_order_at,
             count(*) filter (where ${isLegacySql("o")})::int as legacy_orders
        from orders o
       where o.user_id is null and coalesce(o.customer_email, o.guest_email) is not null
         and not exists (select 1 from profiles p where lower(p.email) = lower(coalesce(o.customer_email, o.guest_email)))
       group by 1
    ) g ${having}`;
  const [rows, [{ total }]] = await Promise.all([
    sql.query<Record<string, unknown>>(`select g.* ${base} order by ${order} limit ${limit} offset ${offset}`, params),
    sql.query<{ total: number }>(`select count(*)::int as total ${base}`, params),
  ]);
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
  return {
    total: Number(total),
    rows: rows.map((r) => ({
      email: String(r.email ?? ""), name: String(r.name ?? ""), phone: (r.phone as string | null) ?? null,
      purchases: Number(r.purchases ?? 0), orders: Number(r.orders ?? 0), spent: Number(r.spent ?? 0),
      firstOrderAt: iso(r.first_order_at), lastOrderAt: iso(r.last_order_at), legacyOrders: Number(r.legacy_orders ?? 0),
    })),
  };
}

function isBlocked(r: Record<string, unknown>) {
  if (r.is_active === false) return true;
  return Boolean(r.banned_until && new Date(String(r.banned_until)).getTime() > Date.now());
}

export type CustomerOrder = {
  id: string; number: string; status: string; customStatus: string | null; total: number; placedAt: string; paidAt: string | null;
  itemCount: number; images: string[]; viaAccount: boolean; paymentMethod: string | null;
};

export type CustomerDetail = {
  id: string; name: string; email: string; phone: string | null; documentHint: string | null; document: string | null; createdAt: string;
  blocked: boolean; confirmed: boolean; lastSignInAt: string | null; lastSeenAt: string | null;
  stats: { purchases: number; orders: number; spent: number; averageTicket: number; firstPurchaseAt: string | null; lastOrderAt: string | null; items: number };
  addresses: { id: string; label: string; recipient: string; phone: string | null; cep: string; street: string; number: string; complement: string | null; district: string; city: string; state: string; isDefault: boolean }[];
  orders: CustomerOrder[];
  viewed: { slug: string; name: string | null; image: string | null; productId: string | null; views: number; lastAt: string }[];
  activity: { event: string; path: string | null; productSlug: string | null; at: string; device: string | null }[];
  visits: number;
};

export async function getCustomerDetail(id: string): Promise<CustomerDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sql = await getSql();
  const [p] = await sql.query<Record<string, unknown>>(
    `select p.*, u.banned_until, u.email_confirmed_at, u.last_sign_in_at
       from profiles p left join app_private.auth_users u on u.id = p.id where p.id = $1::uuid`,
    [id],
  );
  if (!p) return null;
  const email = String(p.email ?? "");
  const customOk = await customStatusSupported();
  const [addresses, orders, [stats], viewed, activity, [seen]] = await Promise.all([
    sql.query<Record<string, unknown>>("select * from addresses where user_id = $1::uuid order by is_default desc, created_at", [id]),
    sql.query<Record<string, unknown>>(
      `select o.id, o.number, o.status::text as status, ${customOk ? "o.custom_status" : "null::text as custom_status"}, o.total, o.placed_at, o.paid_at, o.customer_document,
              (o.user_id is not null) as via_account, o.payment_method::text as payment_method,
              (select count(*)::int from order_items oi where oi.order_id = o.id) as item_count,
              (select coalesce(array_agg(x.img order by x.ord), '{}') from (
                 select coalesce(nullif(oi.snapshot ->> 'image', ''), (select m.url from product_media m where m.product_id = oi.product_id and m.kind = 'image' order by m.position limit 1)) as img,
                        row_number() over (order by oi.id) as ord
                   from order_items oi where oi.order_id = o.id order by oi.id limit 4) x where x.img is not null) as images
         from orders o where ${ORDER_MATCH}
        order by o.placed_at desc limit 200`,
      [id, email],
    ),
    sql.query<Record<string, unknown>>(
      `select count(*)::int as orders,
              count(*) filter (where ${PURCHASE})::int as purchases,
              coalesce(sum(o.total) filter (where ${PURCHASE}), 0)::numeric as spent,
              min(o.paid_at) filter (where ${PURCHASE}) as first_purchase_at,
              max(o.placed_at) as last_order_at,
              coalesce((select sum(oi.quantity) from order_items oi join orders o2 on o2.id = oi.order_id
                         where (o2.user_id = $1::uuid or (o2.user_id is null and lower(coalesce(o2.customer_email, o2.guest_email)) = lower($2)))
                           and o2.paid_at is not null and o2.status::text not in ('cancelled', 'refunded')), 0)::int as items
         from orders o where ${ORDER_MATCH}`,
      [id, email],
    ),
    sql.query<Record<string, unknown>>(
      `select e.product_slug as slug, count(*)::int as views, max(e.created_at) as last_at, pr.id as product_id, pr.name,
              (select m.url from product_media m where m.product_id = pr.id and m.kind = 'image' order by m.position limit 1) as image
         from analytics_events e left join products pr on pr.slug = e.product_slug
        where e.user_id = $1::uuid and e.event = 'product_view' and e.product_slug is not null
        group by e.product_slug, pr.id, pr.name
        order by max(e.created_at) desc limit 40`,
      [id],
    ),
    sql.query<Record<string, unknown>>(
      "select event, path, product_slug, device, created_at from analytics_events where user_id = $1::uuid order by created_at desc limit 60",
      [id],
    ),
    sql.query<Record<string, unknown>>(
      "select max(created_at) as last_at, count(distinct session_id)::int as visits from analytics_events where user_id = $1::uuid",
      [id],
    ),
  ]);
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
  const lastSignIn = iso(p.last_sign_in_at);
  const lastEvent = iso(seen?.last_at);
  const spent = Number(stats?.spent ?? 0);
  const purchases = Number(stats?.purchases ?? 0);
  return {
    id,
    name: String(p.full_name ?? ""),
    email,
    phone: (p.phone as string | null) ?? null,
    documentHint: (p.document_hint as string | null) ?? null,
    // CPF/CNPJ completo: o do cadastro ou, sem ele, o do pedido mais recente que tenha.
    document: (p.document as string | null) ?? ((orders.find((o) => o.customer_document)?.customer_document as string | undefined) ?? null),
    createdAt: iso(p.created_at) ?? new Date().toISOString(),
    blocked: isBlocked(p),
    confirmed: Boolean(p.email_confirmed_at),
    lastSignInAt: lastSignIn,
    lastSeenAt: [lastSignIn, lastEvent].filter(Boolean).sort().at(-1) ?? null,
    stats: {
      purchases,
      orders: Number(stats?.orders ?? 0),
      spent,
      averageTicket: purchases ? spent / purchases : 0,
      firstPurchaseAt: iso(stats?.first_purchase_at),
      lastOrderAt: iso(stats?.last_order_at),
      items: Number(stats?.items ?? 0),
    },
    addresses: addresses.map((a) => ({
      id: String(a.id), label: String(a.label ?? ""), recipient: String(a.recipient ?? ""), phone: (a.phone as string | null) ?? null, cep: String(a.cep ?? ""),
      street: String(a.street ?? ""), number: String(a.number ?? ""), complement: (a.complement as string | null) ?? null, district: String(a.district ?? ""),
      city: String(a.city ?? ""), state: String(a.state ?? ""), isDefault: Boolean(a.is_default),
    })),
    orders: orders.map((o) => ({
      id: String(o.id), number: String(o.number), status: String(o.status), customStatus: (o.custom_status as string | null) ?? null, total: Number(o.total),
      placedAt: iso(o.placed_at) ?? "", paidAt: iso(o.paid_at), itemCount: Number(o.item_count ?? 0), images: (o.images as string[] | null) ?? [],
      viaAccount: Boolean(o.via_account), paymentMethod: (o.payment_method as string | null) ?? null,
    })),
    viewed: viewed.map((v) => ({ slug: String(v.slug), name: (v.name as string | null) ?? null, image: (v.image as string | null) ?? null, productId: (v.product_id as string | null) ?? null, views: Number(v.views), lastAt: iso(v.last_at) ?? "" })),
    activity: activity.map((a) => ({ event: String(a.event), path: (a.path as string | null) ?? null, productSlug: (a.product_slug as string | null) ?? null, device: (a.device as string | null) ?? null, at: iso(a.created_at) ?? "" })),
    visits: Number(seen?.visits ?? 0),
  };
}

/** Id do cliente que fez o pedido: a conta ou, em compra sem login, a conta com o mesmo e-mail (se houver). */
export async function customerIdForOrder(order: { user_id?: unknown; customer_email?: unknown; guest_email?: unknown }): Promise<string | null> {
  if (typeof order.user_id === "string" && order.user_id) return order.user_id;
  const email = String(order.customer_email ?? order.guest_email ?? "").trim();
  if (!email) return null;
  const sql = await getSql();
  const [row] = await sql.query<{ id: string }>("select id from profiles where lower(email) = lower($1) limit 1", [email]);
  return row?.id ?? null;
}

/** Quantos pedidos (e compras) o cliente do pedido já fez, pela conta ou pelo e-mail. */
export async function orderCountsFor(userId: string | null, email: string): Promise<{ orders: number; purchases: number }> {
  const sql = await getSql();
  const [row] = await sql.query<{ orders: number; purchases: number }>(
    `select count(*)::int as orders, count(*) filter (where ${PURCHASE})::int as purchases from orders o
      where ($1::uuid is not null and o.user_id = $1::uuid) or (lower(coalesce(o.customer_email, o.guest_email)) = lower($2) and $2 <> '')`,
    [userId, email],
  );
  return { orders: Number(row?.orders ?? 0), purchases: Number(row?.purchases ?? 0) };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Ações (Supabase Auth admin + profiles)
// ---------------------------------------------------------------------------------------------------------------------------

async function authAdmin(id: string, body: Record<string, unknown>) {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new CustomerError("A chave de serviço do Supabase não está configurada neste ambiente.", 503);
  const response = await fetch(`${env.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { apikey: env.supabaseServiceKey, Authorization: `Bearer ${env.supabaseServiceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (response.ok) return;
  const data = (await response.json().catch(() => ({}))) as { msg?: string; message?: string; error_code?: string };
  const raw = data.msg ?? data.message ?? "";
  if (/already|registered|exists/i.test(raw) || data.error_code === "email_exists") throw new CustomerError("Este e-mail já é usado por outra conta.", 409);
  if (/password/i.test(raw)) throw new CustomerError("Senha recusada pelo Supabase: use pelo menos 8 caracteres, com letras e números.", 422);
  console.error("[customers] auth admin", response.status, raw);
  throw new CustomerError("O Supabase não aceitou a alteração. Tente novamente em instantes.", 502);
}

async function audit(action: string, id: string, changes: Record<string, unknown>) {
  try {
    const sql = await getSql();
    // actor_id aponta para profiles; quem age é a equipe do painel (outra tabela), então o nome vai em "changes".
    await sql.query("insert into audit_log (actor_id, action, entity, entity_id, changes) values (null, $1, 'customers', $2, $3::jsonb)", [action, id, JSON.stringify(changes)]);
  } catch {
    // a auditoria nunca impede a ação
  }
}

async function profileOf(id: string) {
  const sql = await getSql();
  const [row] = await sql.query<{ id: string; email: string; full_name: string; phone: string | null; is_active: boolean }>(
    "select id, email, full_name, phone, is_active from profiles where id = $1::uuid", [id]);
  if (!row) throw new CustomerError("Cliente não encontrado.", 404);
  return row;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function updateCustomer(id: string, input: { name?: string; phone?: string | null; email?: string }, actor: string) {
  const current = await profileOf(id);
  const name = input.name === undefined ? current.full_name : input.name.trim().slice(0, 120);
  if (!name) throw new CustomerError("Informe o nome do cliente.");
  const phone = input.phone === undefined ? current.phone : (input.phone ?? "").replace(/[^\d+()\s-]/g, "").trim().slice(0, 30) || null;
  const email = input.email === undefined ? current.email : input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new CustomerError("Informe um e-mail válido.");
  const sql = await getSql();
  if (email !== current.email.toLowerCase()) {
    const [taken] = await sql.query<{ id: string }>("select id from profiles where lower(email) = $1 and id <> $2::uuid", [email, id]);
    if (taken) throw new CustomerError("Este e-mail já é usado por outra conta.", 409);
  }
  // O Supabase primeiro: se ele recusar o e-mail, o perfil não fica diferente do login.
  await authAdmin(id, { ...(email !== current.email.toLowerCase() ? { email, email_confirm: true } : {}), user_metadata: { full_name: name, phone } });
  await sql.query("update profiles set full_name = $1, phone = $2, email = $3, updated_at = now() where id = $4::uuid", [name, phone, email, id]);
  await audit("customer_updated", id, { by: actor, name: name !== current.full_name, phone: phone !== current.phone, email: email !== current.email.toLowerCase() });
}

export async function setCustomerBlocked(id: string, blocked: boolean, actor: string) {
  await profileOf(id);
  // ban_duration impede novos logins e a renovação da sessão; is_active marca o bloqueio para a loja e o painel.
  await authAdmin(id, { ban_duration: blocked ? "876000h" : "none" });
  const sql = await getSql();
  await sql.query("update profiles set is_active = $1, updated_at = now() where id = $2::uuid", [!blocked, id]);
  await audit(blocked ? "customer_blocked" : "customer_unblocked", id, { by: actor });
}

export async function setCustomerPassword(id: string, password: string, actor: string) {
  if (password.length < 8) throw new CustomerError("A senha precisa ter pelo menos 8 caracteres.");
  if (password.length > 72) throw new CustomerError("A senha pode ter no máximo 72 caracteres.");
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) throw new CustomerError("Use letras e números na senha.");
  await profileOf(id);
  await authAdmin(id, { password });
  await audit("customer_password_set", id, { by: actor });
}

/** Envia o link de redefinição de senha (Resend com o visual da loja; sem ele, o e-mail padrão do Supabase). */
export async function sendCustomerRecovery(id: string, actor: string): Promise<"resend" | "supabase"> {
  const { email, is_active } = await profileOf(id);
  if (!is_active) throw new CustomerError("Desbloqueie a conta antes de enviar o link de recuperação.", 409);
  const redirectTo = `${env.siteUrl || "http://localhost:3110"}/minhaconta?aba=recuperar`;
  const via = (await resendAuthReady("password_reset")) ? await sendPasswordReset(email, redirectTo).catch(() => "fallback" as const) : "fallback";
  if (via === "no_user") throw new CustomerError("Esta conta não existe mais no Supabase.", 404);
  if (via === "fallback") {
    try {
      await authRequest("recover", { email, redirect_to: redirectTo });
    } catch {
      throw new CustomerError("Não foi possível enviar o link agora. O Supabase limita os envios: tente de novo em alguns minutos.", 429);
    }
  }
  await audit("customer_recovery_sent", id, { by: actor });
  return via === "sent" ? "resend" : "supabase";
}
