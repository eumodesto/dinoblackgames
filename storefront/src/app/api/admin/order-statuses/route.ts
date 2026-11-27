import { handle, json, readJson, requireAdminSession } from "@/lib/server/api";
import { getStatusConfig, saveStatusConfig } from "@/lib/server/order-status-config";
import { customStatusSupported, extendedStatusesSupported } from "@/lib/server/status-support";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const [config, customSupported, extended] = await Promise.all([getStatusConfig(), customStatusSupported(), extendedStatusesSupported()]);
    return json({ ...config, customSupported, extended });
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    const body = await readJson(req);
    const config = await saveStatusConfig(body);
    return json(config);
  });
}
