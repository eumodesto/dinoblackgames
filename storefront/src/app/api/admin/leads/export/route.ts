import { handle, requireAdminSession } from "@/lib/server/api";
import { exportLeadsCsv, isLeadStatus } from "@/lib/server/leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** CSV dos leads com os filtros da tela. */
export const GET = (req: Request) => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "";
  const csv = await exportLeadsCsv({ q: url.searchParams.get("q") ?? "", status: isLeadStatus(status) ? status : "", product: url.searchParams.get("produto") ?? "" });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leads-${date}.csv"`, "Cache-Control": "no-store" },
  });
});
