import { handle, json, readJson, requireAdminSession } from "@/lib/server/api";
import { getSupportSettings, saveSupportSettings } from "@/lib/server/support-settings";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    return json(await getSupportSettings());
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    return json(await saveSupportSettings(await readJson(req)));
  });
}
