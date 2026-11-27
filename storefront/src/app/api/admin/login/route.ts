import { clearLimit, clientIp, hit, isLimited } from "@/lib/server/rate-limit";
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, ADMIN_SESSION_SECONDS, adminSessionToken, checkAdminCredentials, createStaffToken } from "@/lib/admin-auth";
import { authenticateStaff } from "@/lib/server/admin-users";

export const runtime = "nodejs";

// Freio contra tentativa de senha em sequência (por IP + usuário): 6 falhas em 10 minutos, contadas no banco.
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const user = String(form.get("user") ?? "").trim();
  const pass = String(form.get("password") ?? "");
  const nextRaw = String(form.get("next") ?? "/admin");
  const next = nextRaw.startsWith("/admin") ? nextRaw : "/admin";
  const key = [clientIp(req), user];

  const back = (reason = "1") => {
    const url = new URL("/admin-login", req.url);
    url.searchParams.set("erro", reason);
    url.searchParams.set("next", next);
    return NextResponse.redirect(url, 303);
  };
  if (await isLimited("adminLogin", key)) return back("2");

  let token: string | null = null;
  let target = next;
  const root = await adminSessionToken();
  if (root && checkAdminCredentials(user, pass)) {
    token = root; // acesso principal (ADMIN_USER / ADMIN_PASSWORD)
  } else {
    const staff = await authenticateStaff(user, pass).catch(() => null);
    if (staff) {
      token = await createStaffToken({ uid: staff.id, role: staff.role, perms: staff.permissions, name: staff.name, sv: staff.sessionVersion, mc: staff.mustChangePassword });
      if (staff.mustChangePassword) target = "/admin/minha-conta";
    }
  }
  if (!token) {
    await hit("adminLogin", key);
    return back();
  }
  await clearLimit("adminLogin", key);

  const res = NextResponse.redirect(new URL(target, req.url), 303);
  res.cookies.set(ADMIN_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: ADMIN_SESSION_SECONDS });
  return res;
}
