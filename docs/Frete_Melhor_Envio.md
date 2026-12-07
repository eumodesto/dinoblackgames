# Frete com Melhor Envio

Resumo do estudo da API (documentação lida em 27/11/2026) e de como a loja usa a API.

## A API em resumo

| Item | O que a documentação diz |
|---|---|
| Endereços | Produção `https://melhorenvio.com.br` · Sandbox `https://sandbox.melhorenvio.com.br` |
| Sandbox | Exige cadastro separado e não compartilha dados, app nem usuário com a produção. Tem R$ 10.000 de saldo fictício e só Correios e Jadlog. |
| Autenticação | OAuth2. O app é criado em Integrações → Área Dev. e recebe Client ID e Secret. O callback precisa ser idêntico ao cadastrado; se não for, a API responde "Client invalid". O painel também gera tokens de acesso direto em Integrações → Permissões de acesso. |
| Validade | O access_token (JWT) vale 30 dias e o refresh_token, 45. Se a API responder `Unauthenticated`, renove o token e repita a chamada. |
| Escopo para cotar | `shipping-calculate`. A loja também pede `users-read`, só para mostrar o nome da conta no teste. |
| Cabeçalhos | `Authorization: Bearer …`, `Accept: application/json`, `Content-Type: application/json` e `User-Agent: Aplicação (email de contato técnico)`, que é obrigatório. |
| Cotação | `POST /api/v2/me/shipment/calculate` com `from.postal_code`, `to.postal_code` e `products[]` (`id`, `width`, `height`, `length` em **cm inteiros**, `weight` em **kg**, `insurance_value` unitário com 2 casas, `quantity`). Campos opcionais: `options` (`receipt`, `own_hand`) e `services` (IDs separados por vírgula). |
| Resposta | Lista de serviços com `id`, `name`, `price`, `custom_price`, `delivery_time`, `custom_delivery_time`, `company.name` e `packages`. A doc recomenda usar `custom_price` e `custom_delivery_time`, que já trazem as taxas e os descontos da conta. Serviços indisponíveis vêm com `error`. Uma resposta 422 traz `errors` por campo. |
| Limites de peso e medidas | A documentação lida não traz os limites. Cada transportadora tem os seus, e o serviço que não aceita o pacote volta com `error`, que a loja ignora. |

Pontos que a documentação nova não detalha e foram seguidos pelo padrão conhecido da API:

- Troca do code e renovação: `POST /oauth/token`, com `grant_type` `authorization_code` ou `refresh_token`, mais `client_id`, `client_secret`, `redirect_uri` e `code`.
- `GET /api/v2/me` para ler a conta.

## Como a loja usa

- **Painel** (Configurações → Integrações → Frete): ambiente (sandbox ou produção), credencial (token de acesso ou app OAuth2 com o botão "Conectar"), CEP de origem, e-mail do User-Agent, serviços, dias de preparo, aviso de recebimento, mão própria e uso como transportadora principal ou reserva da SuperFrete. Também tem o botão **Testar conexão**, que cota um pacote de 1 kg de exemplo sem custo.
- **Segredos**: o token, o Client Secret e os tokens OAuth ficam cifrados (AES-256-GCM, `secret-box`) em `store_settings.melhor_envio_config`. O painel mostra só uma pista, como `eyJ…a1b2`. O token OAuth é renovado sozinho, com 2 dias de folga ou depois de um 401.
- **Sem configuração no painel**: continua valendo `MELHOR_ENVIO_TOKEN` e `SHIPPING_PROVIDER`, como antes.
- **Peso e medidas**: vêm de cada variação (`product_variants.weight_grams`, `width_mm`, `height_mm`, `length_mm`). Na edição do produto, as medidas gerais valem para todas as variações, e "Medidas por variação" permite outro valor em cada uma. A cotação converte mm para cm (arredondando, mínimo 1) e g para kg.
- **Fallbacks**:
  - Item sem medidas: a cotação usa um pacote padrão de 800 g e 30 × 12 × 40 cm, e o cliente vê o aviso de frete estimado.
  - Nenhuma transportadora configurada: o cliente vê o aviso para combinar a entrega pelo WhatsApp.
  - Transportadoras fora do ar: o cliente vê um aviso para tentar de novo.
  - CEP do DF: a retirada na loja aparece sempre.
- **Telas**: página do produto (cota a variação escolhida), gaveta do carrinho (bloco "Calcular frete") e checkout. O CEP digitado fica salvo no navegador e já vem preenchido nas outras telas. No pedido, o frete é sempre recalculado no servidor.
- **Sem compra**: nenhuma rota compra frete, gera etiqueta ou movimenta saldo. A loja só lê as etiquetas compradas no site para o rastreio automático (ver `Rastreio_Transportadoras.md`).

Arquivos principais:

- `storefront/src/lib/server/melhor-envio.ts`
- `storefront/src/lib/server/shipping-quote.ts`
- `storefront/src/lib/server/shipping-providers.ts`
- `storefront/src/app/api/admin/shipping/melhor-envio/*`
- `storefront/src/components/admin/MelhorEnvioIntegrationForm.tsx`
- `storefront/src/components/shipping/ShippingEstimator.tsx`
