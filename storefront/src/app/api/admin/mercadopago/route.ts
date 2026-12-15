import { handle, json, readJson, requireAdminSession, handleCatalogWrite } from "@/lib/server/api";
import { cleanMpSettings, type MpEnvironment } from "@/lib/mp-config";
import { env } from "@/lib/server/env";
import { checkConnection, loadDashboard, readCredentials, recordConnection, testWebhook } from "@/lib/server/mp-admin";
import {
  gatewayPublicView,
  getMpGateway,
  getMpRuntime,
  getMpSettings,
  saveMpGateway,
  saveMpSettings,
  sealValue,
  type MpEnvCredentials,
  type MpGateway,
} from "@/lib/server/mp-settings";
import { canSealSecrets } from "@/lib/server/secret-box";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WEBHOOK_PATH = "/api/webhooks/mercadopago";
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function webhookUrl(req: Request) {
  const base = env.siteUrl || new URL(req.url).origin;
  return `${base}${WEBHOOK_PATH}`;
}

/** Tudo que a tela precisa, sem chamar o Mercado Pago (a conexão é verificada por POST). Nenhum segredo sai inteiro. */
async function view(req: Request) {
  const [rt, gateway] = await Promise.all([getMpRuntime(), getMpGateway()]);
  const credentials = readCredentials(rt, env.siteUrl, Boolean(env.databaseUrl) || env.localDb);
  return {
    settings: await getMpSettings(),
    credentials,
    gateway: gatewayPublicView(gateway),
    canSeal: canSealSecrets(),
    envFallback: {
      mode: process.env.MP_MODE === "live" ? "live" : "simulated",
      accessToken: Boolean(env.mpAccessToken),
      publicKey: Boolean(env.mpPublicKey),
      webhookSecret: Boolean(env.mpWebhookSecret),
    },
    webhook: { url: webhookUrl(req), topic: "payment", secretSet: credentials.webhookSecret.set, public: webhookUrl(req).startsWith("https://") },
    dashboard: await loadDashboard(),
  };
}

export const GET = (req: Request) => handle(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  return json(await view(req));
});

/** Preferências do checkout (meios, parcelas, nome na fatura, modo binário). */
export const PATCH = (req: Request) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const parsed = cleanMpSettings(await readJson(req));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  await saveMpSettings(parsed.value);
  return json({ ok: true, settings: parsed.value });
});

/**
 * Credenciais do painel. Segredos só são trocados quando vêm preenchidos (vazio mantém o salvo);
 * `clear` apaga os do ambiente informado. Ativar exige Access Token e Public Key no ambiente escolhido.
 */
export const PUT = (req: Request) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const body = await readJson(req);
  const current = await getMpGateway();
  const environment: MpEnvironment = body.environment === "production" ? "production" : "test";
  const editing: MpEnvironment = body.editing === "production" ? "production" : body.editing === "test" ? "test" : environment;

  const publicKey = str(body.publicKey, 200);
  const accessToken = str(body.accessToken, 400);
  const webhookSecret = str(body.webhookSecret, 400);
  if (/\s/.test(publicKey) || /\s/.test(accessToken) || /\s/.test(webhookSecret)) return json({ error: "As chaves não têm espaços: copie de novo do painel do Mercado Pago." }, 400);
  if (accessToken && accessToken.length < 20) return json({ error: "Access Token curto demais: confira se copiou inteiro." }, 400);
  if (publicKey && publicKey.length < 20) return json({ error: "Public Key curta demais: confira se copiou inteira." }, 400);
  if ((accessToken || webhookSecret) && !canSealSecrets()) {
    return json({ error: "O servidor não tem chave de cifra (SETTINGS_ENCRYPTION_KEY) para guardar segredos." }, 503);
  }

  const before = current[editing];
  const clear = body.clear === true;
  const side: MpEnvCredentials = clear
    ? { publicKey: "", accessToken: null, webhookSecret: null }
    : {
        publicKey: typeof body.publicKey === "string" ? publicKey : before.publicKey,
        accessToken: accessToken ? sealValue(accessToken) : before.accessToken,
        webhookSecret: webhookSecret ? sealValue(webhookSecret) : before.webhookSecret,
      };
  const next: MpGateway = {
    ...current,
    enabled: body.enabled === true,
    environment,
    [editing]: side,
    // Trocar chave ou ambiente invalida o último teste.
    lastTest: accessToken || publicKey !== before.publicKey || clear || environment !== current.environment ? null : current.lastTest ?? null,
  };
  const active = next[next.environment];
  if (next.enabled && (!active.accessToken || !active.publicKey)) {
    return json({ error: `Para usar as credenciais do painel, salve Access Token e Public Key do ambiente de ${next.environment === "production" ? "produção" : "teste"}.` }, 400);
  }
  await saveMpGateway(next);
  return json(await view(req));
});

export const POST = (req: Request) => handleCatalogWrite(async () => {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const body = await readJson(req);
  if (body.action === "check") {
    // Testa o ambiente escolhido no painel mesmo antes de ativar; sem chaves no painel, testa as variáveis.
    const rt = await getMpRuntime({ ignoreEnabled: true });
    const connection = await checkConnection(rt);
    const live = await getMpRuntime();
    if (rt.source === live.source && rt.environment === live.environment) await recordConnection(connection, rt);
    const gateway = await getMpGateway();
    if (rt.source === "panel" && rt.environment !== "env") {
      const ok = connection.state === "connected" && connection.publicKey?.ok !== false;
      const message = connection.state === "connected" ? (connection.publicKey?.ok === false ? connection.publicKey.message : `Conta ${connection.account?.nickname ?? connection.account?.id} conectada.`) : connection.message;
      await saveMpGateway({ ...gateway, lastTest: { ok, at: connection.checkedAt, message, environment: rt.environment } });
    }
    return json({ connection, tested: { source: rt.source, environment: rt.environment } });
  }
  if (body.action === "test-webhook") {
    return json({ result: await testWebhook(new URL(req.url).origin, await getMpRuntime()) });
  }
  return json({ error: "Ação inválida." }, 400);
});
