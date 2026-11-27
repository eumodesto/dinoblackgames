# Mercado Pago · Checkout API: estudo, lacunas e área Pagamento

**DinoBlack Games e Informática** · 27 de novembro de 2026
Complementa o [Checkout com Mercado Pago](./Checkout_Mercado_Pago.md) (fluxo, banco e implantação). Este documento compara a documentação oficial com o código atual, registra o que mudou nesta entrega e o que fica recomendado.

---

## 1. O que a documentação diz (resumo técnico)

Fontes lidas em 27/11/2026 (links ao fim). Onde a página não trazia o dado, isso está dito.

| Tema | O que vale |
| --- | --- |
| **Orders × Payments** | A referência do Checkout API marca a **Orders API** (`/v1/orders`) como *recomendada* e a **Payments API** (`/v1/payments`) como *legacy*. Não há data de desativação publicada. A loja usa Payments. |
| **Criar pagamento** | `POST /v1/payments`: `Authorization: Bearer <access token>` e **`X-Idempotency-Key` obrigatório**. Sucesso responde 201. `notification_url` precisa de https (até 500 caracteres). `binary_mode: true` responde só `approved`/`rejected`. |
| **Idempotência** | A documentação não diz o que acontece quando a mesma chave volta com corpo diferente. O comportamento prático é devolver a resposta guardada da primeira chamada, então a chave tem que mudar quando o corpo muda (ex.: novo token de cartão). |
| **Pix** | `payment_method_id: "pix"`, com `payer.email` e `payer.identification`. Volta `pending` / `pending_waiting_transfer`, e `point_of_interaction.transaction_data` traz `qr_code`, `qr_code_base64` e `ticket_url`. Validade padrão de 24 h. **`date_of_expiration` aceita de 30 minutos a 30 dias a partir da emissão.** |
| **3DS** | `three_d_secure_mode`: `not_supported` (padrão) ou `optional` (recomendado). Exige `capture: true` e `binary_mode: false`. O desafio volta como `pending` / `pending_challenge`, com `three_ds_info.external_resource_url` e `creq`, e é aberto num iframe (POST). O desafio dura cerca de 5 min. Depois, o status final tem que ser consultado por GET. Não dá para testar 3DS com credenciais de produção. |
| **Webhooks** | Cabeçalhos `x-signature` (`ts=…,v1=…`) e `x-request-id`. O `data.id` vem da **query string**. A assinatura secreta é gerada por aplicação ao salvar a URL e não expira. A URL de teste e a de produção são configuradas separadamente. A resposta precisa ser 200/201 em até 22 s, senão há reenvio a cada 15 min. Tópicos: `order` (Checkout API via Orders) e `payment` (legacy). Depois do aviso, buscar o recurso pela API. |
| **Assinatura (HMAC)** | O manifesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` vem do SDK oficial e da página de notificações: HMAC-SHA256 com a assinatura secreta, comparado com `v1`. Ids alfanuméricos são assinados em minúsculas, e partes ausentes saem do manifesto. A página lida **não informa tolerância para `ts`** nem se o segredo de teste é diferente do de produção. |
| **Credenciais** | Ficam em Suas integrações → Credenciais, com seletor de ambiente. A página atual diz que o Access Token **de teste também pode começar com `APP_USR`**, então o prefixo não identifica o ambiente com segurança. Para produção é preciso ativar o ambiente de produção na aplicação. Public Key e Access Token pertencem à aplicação e ao ambiente. |
| **Estorno e cancelamento** | Reembolso total ou parcial em até **180 dias** da aprovação, e exige saldo na conta. Cancelamento serve para o que ainda não foi aprovado (Pix pendente, cartão em análise). Na Payments API: `POST /v1/payments/{id}/refunds` e `PUT /v1/payments/{id}` com `status: "cancelled"`. A página de Payments que traria esses caminhos não foi lida; eles vêm da referência da API. |
| **Status (Payments)** | `pending`, `approved`, `authorized`, `in_process`, `in_mediation`, `rejected`, `cancelled`, `refunded`, `charged_back`. A Orders tem modelo próprio (`processed`, `action_required`, `failed`, `canceled`…). |

---

## 2. Como estava a integração

- **Front:** Payment Brick (`PaymentBrick.tsx`) com a Public Key de `/api/checkout/config`. Gera o token do cartão no navegador.
- **Servidor:** `payOrder` monta o corpo com o valor do pedido gravado no banco (o navegador não manda valor). Chama `POST /v1/payments` com `X-Idempotency-Key`, sincroniza pela função `sync_mp_payment` e recusa meio de pagamento diferente do escolhido no pedido.
- **Webhook:** valida o `x-signature`, lê o pagamento pela API (o corpo do aviso não é confiável) e responde 500 para o Mercado Pago tentar de novo.
- **Admin:** status da conexão (`/users/me`, `/v1/payment_methods`), preferências (meios, parcelas, nome na fatura) e teste de assinatura do webhook.
- **Credenciais:** só em variáveis de ambiente (`MP_MODE`, `MP_ACCESS_TOKEN`, `NEXT_PUBLIC_MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET`). Trocar uma chave exigia novo deploy.

A base é boa: valor do lado do servidor, webhook autenticado, status confirmado pela API, idempotência presente e modo simulado para desenvolvimento.

---

## 3. Lacunas encontradas e o que foi feito

### Corrigido nesta entrega

| # | Lacuna | Risco | Correção |
| --- | --- | --- | --- |
| 1 | **Chave de idempotência sem o corpo** (`número-meio-tentativa`). Quando o Mercado Pago recusava a criação (ex.: token inválido) nenhuma linha era gravada em `payments`. A nova tentativa com outro cartão (o token é de uso único) usava a **mesma chave** e recebia o erro guardado. | O cliente ficava preso no erro até a tentativa mudar. | `idempotencyKey()` em `mp.ts`: `número-tentativa-sha256(corpo)[0..24]`. Clique duplo continua com a mesma chave; outro cartão ganha chave nova. |
| 2 | **Webhook lia o `data.id` do corpo** antes da query, e o manifesto sempre trazia `request-id:` mesmo vazio. | Assinatura recusada se corpo e query divergissem ou sem `x-request-id`. | `data.id` da query primeiro, `signatureManifest()` só com as partes presentes e validação do formato de `v1`. O teste do painel agora assina como o Mercado Pago (query, `ts` em segundos). |
| 3 | **Credenciais só por variável de ambiente.** | Deploy para trocar chave, sem separar teste de produção, sem testar antes de ativar. | Integrações → Pagamento → Mercado Pago. Credenciais por ambiente (teste e produção), Access Token e segredo do webhook **cifrados** (`secret-box.ts`, AES-256-GCM) e devolvidos só como pista (`APP…1234`). As variáveis continuam como fallback. |
| 4 | **Pix pendente continuava pagável** depois de o cliente cancelar o pedido (o estoque já tinha sido devolvido). | Pagamento em pedido cancelado, com estoque já liberado. | `cancelPendingOrder` cancela no Mercado Pago (`PUT /v1/payments/{id}` com `status: cancelled`) o que estava pendente. É melhor esforço: se falhar, o alerta "pagamento em pedido cancelado" continua valendo. |
| 5 | **Chamadas sem timeout.** | Função presa até o limite da plataforma se a API travar. | `AbortSignal.timeout(20s)` no `mpFetch`. |
| 6 | **Public Key não era conferida.** | Chave errada só aparecia no checkout do cliente. | O teste de conexão confere a Public Key na chamada pública do SDK (`/v1/identification_types?public_key=`) e avisa quando o token tem prefixo de teste com o ambiente Produção ativo. |
| 7 | **`binary_mode` não configurável.** | — | Opção "Resposta imediata no cartão", desligada por padrão (comportamento anterior). |
| 8 | **Meta CAPI disparava em qualquer `MP_MODE=live`.** | Compras de teste contadas como conversões reais. | Só dispara com dinheiro real (`isRealMoney`: live fora do ambiente de teste). |

### Recomendado (priorizado, não feito)

**P1: fazer antes de crescer o volume**

1. **Validade do Pix menor que 30 min da emissão.** Hoje `date_of_expiration = placed_at + 30 min`. Quem gera o Pix 5 min depois de criar o pedido recebe validade de 25 min, abaixo do mínimo documentado. Funciona em produção hoje, mas está fora do contrato. Solução: separar a reserva de estoque por meio de pagamento (ex.: 60 min para Pix) na função `expire_pending_orders` e calcular a validade a partir da emissão. Isso exige migration. Por isso a validade aparece no painel como informação fixa e não como campo.
2. **3DS (`three_d_secure_mode: "optional"`).** Reduz recusas por risco e chargebacks. Exige tratar `pending_challenge` no front (iframe com `creq`), consultar o status depois e manter `binary_mode` desligado. Com o modo binário ligado, o 3DS fica incompatível.
3. **"Sem juros" fixo no checkout.** `CheckoutView` mostra "ou Nx de … sem juros" para qualquer conta. Se a conta repassa juros, o texto engana. Consultar `GET /v1/payment_methods/installments` (ou usar o que o Brick mostra) antes de prometer.
4. **Dados de qualidade da integração.** Enviar `additional_info.items[].category_id` e `description`, `additional_info.payer` (telefone, endereço) e `additional_info.shipments.receiver_address`. Isso melhora a aprovação no antifraude e a nota da medição de qualidade.
5. **Ambiente local apontando para produção.** O `.env.local` deste repositório usa o banco real e credenciais de produção com `MP_MODE=live`. Um pagamento feito no `localhost` é **cobrança real** e um salvamento no painel local grava no banco de produção. Ter um `.env.local` de desenvolvimento (banco local ou `CHECKOUT_DB=local`, credenciais de teste) evita acidente.

**P2: evolução**

6. **Estorno pelo painel** (`POST /v1/payments/{id}/refunds`, total ou parcial, com chave de idempotência). Hoje o estorno é feito no painel do Mercado Pago e o webhook sincroniza o status `refunded`.
7. **Janela de `ts` contra replay** no webhook. A documentação lida não fixa tolerância. Medir o atraso real dos avisos em produção antes de recusar por tempo (ex.: 15 min), para não perder reenvios legítimos.
8. **Migrar para a Orders API.** É a recomendada, com modelo de status diferente, webhook no tópico `order` e captura manual. Melhor feito com a abstração abaixo já usada pelo checkout.
9. **Tópico de chargebacks** (`topic_chargebacks_wh`) para alertar a equipe.
10. **Auditoria do webhook:** guardar `x-request-id` em `integration_events` para correlacionar reenvios.

---

## 4. Área Pagamento e abstração de gateways

```
/admin/configuracoes/integracoes/pagamento        lista de gateways (registro)
  └── /admin/configuracoes/integracoes/mercado-pago   credenciais, preferências, webhook, desempenho
```

| Arquivo | Papel |
| --- | --- |
| `src/lib/payment-gateways.ts` | Catálogo sem dependências de servidor (id, nome, ícone, tela, meios). Menu e telas usam o mesmo arquivo. |
| `src/lib/server/payment-providers.ts` | Registro no servidor: status de cada gateway e `activePaymentGateway()`. |
| `src/lib/server/mp-settings.ts` | Registro `mercadopago_config` em `store_settings`: preferências + `gateway` (credenciais por ambiente, cifradas). `getMpRuntime()` decide as credenciais em uso e `checkoutReadiness()` diz se o checkout pode receber. |
| `src/lib/server/mp.ts` | Chamadas à API (criar, consultar e cancelar pagamento), idempotência e assinatura do webhook. Recebe o runtime em vez de ler variáveis. |

**Regra de credenciais (`getMpRuntime`):** com o painel ligado e Access Token + Public Key salvos no ambiente escolhido, valem as chamadas reais com essas chaves (em **Teste** ninguém é cobrado). Caso contrário valem as variáveis, e `MP_MODE` decide entre simulado e live. O webhook aceita qualquer segredo conhecido (painel teste, painel produção, variável), porque avisos dos dois ambientes podem chegar.

**Prontidão:** em Produção (e nas variáveis com `MP_MODE=live`) continuam exigidos segredo do webhook e site com https. No ambiente de teste do painel bastam as chaves, porque o status também é conferido quando o cliente reabre a confirmação. O banco em memória continua aceito só no modo simulado.

**Para um segundo gateway:** acrescentar o id em `payment-gateways.ts`, a função de status em `payment-providers.ts` e a tela de configuração. Depois disso, o próximo passo é extrair de `checkout.ts` a interface `createPayment / getPayment / cancelPayment / verifyWebhook` hoje implementada por `mp.ts`, e fazer `payOrder` chamar o gateway ativo. Isso não foi feito agora para não mexer no fluxo de pagamento sem um segundo provedor que valide o desenho.

**Sem migration:** tudo fica no registro existente de `store_settings` (`is_public = false`).

---

## 5. Como configurar

1. No Mercado Pago: Suas integrações → sua aplicação → **Credenciais de teste**. Copie a Public Key e o Access Token.
2. No painel: Configurações → Integrações → **Pagamento** → Mercado Pago → Credenciais → aba *Credenciais de teste*. Cole as chaves e salve.
3. **Testar conexão**: só leituras na API (conta, meios, Public Key), nada é cobrado. O resultado fica registrado.
4. Webhook: cole a URL mostrada na tela em Suas integrações → Webhooks (teste e produção) com o evento **Pagamentos**. Copie a **assinatura secreta** para "Segredo do webhook" e salve. Use **Testar assinatura do webhook**.
5. Marque **Usar as credenciais do painel** com o ambiente **Teste** e faça compras com os cartões de teste do Mercado Pago.
6. Para vender: repita na aba *Credenciais de produção* e troque o ambiente ativo para **Produção**. O painel pede confirmação, porque a partir daí as cobranças são reais.

Para voltar ao comportamento anterior, desmarque "Usar as credenciais do painel" e as variáveis de ambiente voltam a valer.

---

## 6. Verificação desta entrega

- `tsc --noEmit` sem erros. `eslint` nos arquivos alterados sem erros (2 avisos antigos sobre `<img>` no formulário do Mercado Pago).
- Navegador, numa **instância isolada** (`CHECKOUT_DB=local`, banco em memória, `MP_MODE=simulated`, sem chaves reais):
  - Pagamento lista o Mercado Pago com o status certo.
  - Credenciais **fictícias** salvas. A resposta da API traz só a pista do Access Token e do segredo, nunca o valor.
  - O teste de conexão chamou a API real com o token fictício, recebeu "token recusado" e registrou o resultado.
  - Ativar Produção sem chaves é recusado. Ativar Teste faz `/api/checkout/config` devolver a Public Key do painel. Desligar volta ao simulado.
  - Webhook: sem assinatura → 401, assinatura errada → 401, assinatura válida passa da verificação.
  - Checkout simulado de ponta a ponta: Pix pendente → pago, cartão em 3x aprovado, Pix pendente + cancelamento do pedido → cancelado.
- **Não testado:** pagamento com credenciais de teste reais do Mercado Pago (não havia credenciais de teste disponíveis), cancelamento real de Pix na API, aviso real do Mercado Pago com a nova validação. Fazer depois de salvar as credenciais de teste (seção 5).

---

## Fontes

- https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/overview
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/overview
- https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api-payments/create-payment/post
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/integration-configuration/integrate-pix
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/how-tos/integrate-3ds
- https://www.mercadopago.com.br/developers/pt/docs/your-integrations/notifications/webhooks
- https://www.mercadopago.com.br/developers/pt/docs/your-integrations/credentials
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/status/order-status
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/refunds-cancellations
