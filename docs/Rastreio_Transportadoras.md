# Rastreio das transportadoras na página do cliente

Estudo feito em 07/12/2026 para sincronizar o status da entrega em `/conta/pedidos/[numero]`.

## Como está hoje

- A tabela `shipments` já tem `status`, `carrier`, `service`, `tracking_code`, `shipped_at`, `delivered_at` e `events jsonb` (`[{at, status, place}]`).
- A página do cliente já mostra o código, o link do Melhor Rastreio e a linha do tempo de `events`.
- **Nada preenche `events`.** O status só muda quando a equipe salva a remessa no painel (`ShipmentActions` → `PATCH /api/admin/orders/[id]/shipment`).
- A loja só cota frete (`ME_SCOPES = "shipping-calculate users-read"`). Nenhuma rota compra etiqueta, então a loja não conhece o ID da etiqueta no Melhor Envio ou na SuperFrete.
- Rotinas por tempo rodam por agendador externo (pg_cron, cron-job.org) chamando `/api/cron/*` com `CRON_SECRET`, porque o plano Hobby da Vercel só agenda uma vez por dia.

## O que cada API oferece

| Fonte | Consulta | Push (webhook) | Histórico de eventos | Exige |
|---|---|---|---|---|
| **Melhor Envio** | `GET /api/v2/me/orders/search?q=<código>` acha a etiqueta pelo código; `POST /api/v2/me/shipment/tracking` com `{"orders": [uuid…]}` em lote devolve `status`, `tracking`, `posted_at`, `delivered_at` | Sim: `order.posted`, `order.delivered`, `order.undelivered`, `order.cancelled` e outros. Assinatura `X-ME-Signature` (HMAC-SHA256 do corpo com o secret do app). 5 tentativas, a cada 15 min | Não: só status atual e datas | Escopo de leitura de pedidos no OAuth (provavelmente `orders-read`, confirmar). **Webhook só dispara para etiquetas geradas pelo mesmo app**: etiqueta comprada no site do Melhor Envio não avisa |
| **SuperFrete** | `GET /api/v0/order/info/{id}` (precisa do ID da SuperFrete, não do código) | Sim: `order.posted`, `order.delivered`, `order.cancelled`… Cadastro por API (`POST /api/v0/webhook`), que devolve um `secret_token`. Mesma assinatura `X-ME-Signature` | Não | Token de integração (já usado na cotação) |
| **Correios (API Rastro)** | `GET /rastro/v1/objetos/{código}` | Não | **Sim**, completo | Contrato próprio com os Correios. Desde a mudança recente, só rastreia objetos do **próprio contrato**: etiquetas compradas via Melhor Envio/SuperFrete usam o contrato delas e ficam de fora |
| **Agregadores** (Ship24, TrackingMore, 17TRACK) | Por código, qualquer transportadora | Sim | **Sim**, completo | Pago por envio. Ship24: 10 envios/mês grátis, depois cerca de US$ 0,05 por envio. TrackingMore: a partir de cerca de US$ 0,03 por envio. Confirmar preços |

Conclusão: Melhor Envio e SuperFrete dão o **status oficial** (postado, entregue, não entregue) quase em tempo real, sem custo, mas sem as etapas intermediárias ("saiu para entrega", "em trânsito para…"). As etapas intermediárias só vêm dos Correios com contrato próprio ou de um agregador pago.

## Arquitetura proposta

1. **Dados** (`shipments`): `provider` (`melhorenvio` | `superfrete` | `manual`), `provider_order_id`, `tracking_url`, `last_synced_at`, `next_sync_at`, `sync_error`. Índice em `(provider, provider_order_id)`.
2. **Vincular a etiqueta**: ao salvar o código no painel, a loja busca a etiqueta no Melhor Envio (`orders/search?q=`) e grava o ID. Na SuperFrete, o painel ganha o campo "ID da etiqueta".
3. **Webhooks** (`/api/webhooks/melhor-envio` e `/api/webhooks/superfrete`): validam a assinatura, atualizam `shipments`, acrescentam o evento em `events`, mudam o pedido para `shipped`/`delivered` e disparam os e-mails que já existem (`order_shipped`, `order_delivered`).
4. **Consulta periódica** (`/api/cron/tracking`, via pg_cron): cobre etiquetas sem webhook. Consulta em lote, com intervalo adaptável (a cada 2 h em trânsito, 30 min perto do prazo, para depois de entregue ou de 30 dias).
5. **Página do cliente**: mostra "Atualizado há X min". Se o último sincronismo tiver mais de 15 min, a página consulta na hora (com limite de tempo) antes de exibir.
6. **Fase 2, opcional**: agregador para o histórico detalhado, só para pedidos em trânsito.

## O que foi implementado (07/12/2026)

As etiquetas são compradas **no site do Melhor Envio**, então o webhook não dispara: a loja consulta.

- **Migration** `20261207000036_shipment_tracking_sync.sql`: colunas `provider`, `provider_order_id`, `provider_ref_code`, `last_synced_at` e `sync_error` em `shipments`.
- **`lib/server/shipment-tracking.ts`**: acha a etiqueta pelo código (`orders/search`) e depois lê o status em lote (`shipment/tracking`). Só avança o status (pronto → enviado → entregue, ou "não entregue"), grava as datas de postagem e entrega, acrescenta eventos sem repetir e registra em `order_events`. Pedido em "Em preparação" passa sozinho para "Enviado" e depois "Entregue" pela mesma rotina do painel, que manda os e-mails. Pedido ainda em "Pago" não pula a separação.
- **Quando consulta**:
  - na rotina de 5 minutos (`/api/cron/expire-orders`, chamada pelo pg_cron), cada remessa no máximo a cada 30 min e até 40 por vez;
  - ao abrir `/conta/pedidos/[numero]`, se a última consulta tiver mais de 15 min (espera no máximo 3,5 s);
  - ao salvar a remessa com código no painel (na hora).
- Cada remessa é reservada no banco antes da consulta, então duas chamadas simultâneas não consultam a mesma remessa duas vezes.
- **Painel**: a caixa "Expedição" mostra a última consulta ou o problema (código não achado, token sem permissão…).
- **Cliente**: a linha do tempo da entrega é preenchida com "Etiqueta gerada", "Objeto postado na transportadora" e "Entregue ao destinatário", e a página mostra "Status atualizado automaticamente" com a hora.
- **Escopos OAuth**: `ME_SCOPES` passou a pedir `orders-read shipping-tracking`. Conta conectada antes precisa clicar em "Conectar" de novo. No modo token, gere um token com essas permissões.

## Pontos a confirmar antes de implementar

- Onde as etiquetas são compradas hoje (site do Melhor Envio, site da SuperFrete ou outro lugar). Isso decide se o webhook do Melhor Envio funciona ou se a loja depende da consulta periódica.
- Nome exato do escopo OAuth de leitura de pedidos no Melhor Envio. Trocar o escopo exige reconectar a conta no painel.
- URL de produção de `order/info` da SuperFrete (a doc mostra só o sandbox).

## Fontes

- https://docs.melhorenvio.com.br/docs/rastreio-de-envios
- https://docs.melhorenvio.com.br/docs/webhooks
- https://docs.melhorenvio.com.br/reference/pesquisar-etiqueta.md
- https://superfrete.readme.io/reference/tag-informações-do-pedido.md
- https://superfrete.readme.io/reference/webhook.md
- https://www.correios.com.br/central-de-informacoes/boletim-aos-clientes/correios-aprimoram-ciberseguranca-para-rastreamento-de-pacotes
- https://www.ship24.com/pt/pricing
- https://www.trackingmore.com/pt/pricing
