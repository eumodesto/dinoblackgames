# Performance da loja: diagnóstico e plano de otimização (foco em celular)

Data: 15/12/2026. Medido no site publicado (dinoblackgames.com.br, deploy `8db54d0`) e no código da `main`.

## 1. Resumo executivo

O gargalo principal está no **servidor**, não no navegador. Toda página da loja é montada do zero a cada visita e
consulta o banco várias vezes em série. O servidor demora de **1,6 s a 4,9 s** só para começar a responder:

| Página | Tempo até o 1º byte (TTFB) | Cache na Vercel |
|---|---|---|
| Home `/` | 1,6 – 2,4 s | não (MISS, `private, no-store`) |
| Loja `/loja` | 2,2 – 2,8 s | não |
| Produto `/produto/...` | **4,7 – 4,9 s** | não |
| `/api/categories` (único com cache) | 0,2 s | sim (`s-maxage=30`) |

Para comparar: o Google considera bom um TTFB de até 0,8 s, e a loja precisa ficar abaixo de 2,5 s até a imagem
principal aparecer (LCP). Num celular com 4G, o TTFB da página de produto sozinho já estoura essa meta.

O segundo problema é o **JavaScript enviado em toda página**: cerca de 245 KB comprimidos (≈ 830 KB descompactados)
no carregamento inicial, mais 81 KB (270 KB) do shader WebGL do rodapé. Num celular intermediário, o processador
leva de 3 a 4 vezes mais tempo que um computador para executar esse código.

O que já está bom: o servidor fica em São Paulo (`gru1`), as fotos passam pelo otimizador de imagens, a galeria do
produto usa `priority` e `sizes`, há paginação na `/loja`, não houve deslocamento de layout (CLS 0) e não existem
bibliotecas pesadas como three.js, gsap ou swiper.

## 2. Medições (evidência)

Ambiente: navegador do Claude simulando celular (375×812), em computador sem limitação de CPU ou rede, e `curl`
para os tempos de servidor (duas medições por página).

- **Home:** o servidor começa a enviar o HTML em ~0,1 s, mas só termina em **2,7 s**, porque o conteúdo depende do
  banco. O primeiro conteúdo na tela (FCP) e o LCP saíram juntos em **2,9 s**, mesmo num computador rápido. No
  celular, a conta vai somar a rede 4G e a execução do JavaScript.
- **HTML:** 149 KB descompactados (16 KB comprimidos). Inclui os dados do React Server Components.
- **JavaScript inicial (home):** 16 arquivos. Os maiores, comprimidos/descompactados: 47/175 KB, 56/173 KB
  (React), 50/142 KB, 12/39 KB (layout).
- **Shader do rodapé (`@paper-design/shaders-react`):** 81 KB comprimidos, 270 KB descompactados. Baixa logo depois
  da hidratação, em toda página da loja, mesmo com o rodapé fora da tela.
- **CSS:** 1 arquivo de 135 KB descompactados, no caminho crítico (bloqueia a pintura).
- **Requisições extras logo após a carga:** `/api/categories`, `/api/account/me` (sem cache) e `/api/track`.
- **Imagem principal (LCP):** foto de produto via `/_next/image`, entregue em WebP.

**Não medido:** Lighthouse com limitação de CPU e rede de celular, e dados de usuários reais (o projeto não
coleta Web Vitals de campo). Estão no plano, fase 0.

## 3. Diagnóstico detalhado

### 3.1 Servidor e banco (impacto ALTO, causa principal)

1. **Nenhuma página da loja tem cache.** A home, `/loja` e `/produto/[slug]` usam `export const dynamic =
   "force-dynamic"` (`app/page.tsx:10`, `app/loja/page.tsx:26`, `app/produto/[slug]/page.tsx:29`). Não há ISR,
   `unstable_cache` nem `React.cache()` no catálogo. Cada visita vai ao Postgres, e a Vercel responde
   `Cache-Control: private, no-store`. O catálogo muda poucas vezes por dia e poderia ser servido do cache da borda
   em ~50 ms.
2. **Página de produto: ~24 consultas, quase todas em série, e a principal duplicada.** `getProductBySlug` roda duas
   vezes: em `generateMetadata` (`produto/[slug]/page.tsx:36`) e na página (`:53`). Dentro dela
   (`lib/server/catalog.ts:545-663`) as consultas vêm uma após a outra: produto, categoria, mídia, listagem, opções,
   variantes, parcelas, unidade, plano de parcelamento. Depois `getRelatedProducts` faz mais 3. É isso que explica
   os ~4,8 s.
3. **Pool de conexões com só 3 vagas, uma consulta por vez em cada.** `lib/server/sql.ts:22-50` usa `max: 3`,
   `reserve()` por consulta e `idle_timeout: 20`. A home dispara cerca de 14 consultas, que ficam numa fila de 3. Há
   ainda um `SELECT 1` a cada conexão nova. O limite existe por causa do modo transação do pooler do Supabase
   (comentário no código), mas a fila multiplica a latência.
4. **A view `v_product_listing` é cara e calcula tudo para todos os produtos.** Em
   `supabase/migrations/20261121000012_catalog_import.sql:72-118`, para cada variação de cada produto publicado, ela
   chama `effective_price()` (que cruza promoções e coleções), uma subconsulta de imagem, duas de estoque e uma
   agregação de filtros. O `limit 12` da home não entra na view: o banco calcula tudo e depois corta.
5. **Categorias com N+1 dentro do SQL.** `getCategories` (`catalog.ts:250-264`) roda a view uma vez por categoria,
   com CTE recursiva. Isso acontece na home, na `/loja` e em `/api/categories`.
6. **`/loja` pesa duas vezes.** `lib/shop.ts:237-247` busca a página de produtos, um `count(*)` sobre a view e mais
   uma listagem de até 200 itens só para montar as abas e os contadores.
7. **Configurações lidas do banco a cada uso.** `getMpSettings` (`mp-settings.ts:53-79`) é consultado em cada
   cálculo de parcelas: de 3 a 5 vezes por página.
8. **Índices que faltam** (a confirmar com `EXPLAIN ANALYZE`):
   - `inventory_units (variant_id, status)`;
   - `promotions (status, starts_at, ends_at)`;
   - `products (published_at desc) where status = 'published'`.

   A busca usa `translate(lower(...)) like '%x%'` em cerca de 10 campos, sem `pg_trgm`, o que vira varredura
   completa a cada tecla.
9. **Área do cliente segura a resposta.** `refreshOrderTracking` espera até 3,5 s pelo Melhor Envio antes de
   mostrar o pedido (`customer-area.ts:171`). Isso pode ir para segundo plano com `after()`.
10. **`/api/account/me` em toda página.** Para cliente logado, são 2 chamadas ao Supabase Auth e 1 consulta por
    página vista (`UserMenu.tsx:24`, `api/account/me/route.ts`).

### 3.2 Navegador e celular (impacto ALTO/MÉDIO)

1. **Rolagem travada no celular (ALTO, INP).** `components/MobileZoomLock.tsx:15-18` registra `touchmove` no
   `document` com `passive: false`, em todas as páginas (`app/layout.tsx:59`). Com isso o navegador não pode rolar
   direto pela GPU: cada movimento do dedo espera a thread do JavaScript, e durante a hidratação a rolagem engasga.
   O bloqueio de zoom já é feito pelo CSS (`touch-action`) e pela `viewport`. Além disso, bloquear o zoom prejudica
   a acessibilidade.
2. **Shader WebGL no rodapé de toda página (ALTO).** `components/footer/FooterShader.tsx:7-9` carrega
   `@paper-design/shaders-react` com `ssr:false`. Isso só adia o download para depois da hidratação; o contexto
   WebGL é criado mesmo com o rodapé fora da tela. Em celular, criar um contexto WebGL custa memória e bateria. O
   efeito (`FlutedGlass` com `image=""`) pode ser imitado com CSS.
3. **Animação de ícones com `motion` (framer) em todo cabeçalho (ALTO).** O cabeçalho inteiro é Client Component
   (`header/SiteHeader.tsx:1`) e usa ícones animados com `motion/react` sem `LazyMotion`
   (`components/icons/sun-icon.tsx:8`, `user-icon`, `shopping-cart-icon`, `tags-icon` etc.). Uma biblioteca de
   animação inteira entra em toda página só para efeitos de hover.
4. **Cascata de requisições no cabeçalho (MÉDIO).** Categorias (`header/useStoreCategories.ts:16`) e usuário
   (`UserMenu.tsx:24`) são buscados pelo navegador depois da hidratação. O menu fica vazio até chegar a resposta.
5. **Links da home recarregam a página inteira (MÉDIO).** `HeroBanners.tsx:51,81` e `ProductCarousel.tsx:24,91`
   usam `<a>` em vez de `<Link>`. Cada clique baixa e hidrata tudo de novo e recria o WebGL.
6. **Prefetch em massa na `/loja` (MÉDIO).** Os cards (`shop/ProductCard.tsx:11`) usam `<Link>` com prefetch
   automático. Como as rotas são dinâmicas, cada card visível gera uma requisição ao servidor, que gasta dados do
   4G e carga no banco.
7. **Imagens (MÉDIO):**
   - Sem `sizes` no hero (`HeroBanners.tsx:42`), no Flash Drop (`:83`) e no carrossel escuro
     (`ProductCarousel.tsx:126`): o navegador assume 100% da largura e baixa uma imagem maior que a necessária.
   - Sem AVIF (`next.config.ts` sem `images.formats`), que é de 20% a 30% menor que WebP.
   - `public/brand/instagram-feed.png` tem 1,8 MB na origem.
8. **Timers que nunca param (BAIXO/MÉDIO).** O autoplay do banner (a cada 6 s) e a contagem regressiva (a cada 1 s)
   rodam mesmo fora da tela e com a aba escondida (`HeroBanners.tsx:26,151`). Gastam bateria e CPU.
9. **Desfoque (`backdrop-blur`) em barras fixas (BAIXO/MÉDIO).** A barra fixa de compra no celular
   (`BuyBox.tsx:582`) desfoca o fundo a cada quadro de rolagem, mas a barra é quase opaca, então o efeito nem
   aparece. O mesmo vale para `SectionNav.tsx:41`.
10. **Scripts de marketing (BAIXO).** GA, Ads, Meta Pixel e Clarity carregam com `afterInteractive`
    (`TrackingScripts.tsx:32-35`). O Pixel e o Clarity podem usar `lazyOnload`.
11. **Fontes (BAIXO, mas afeta a marca).** `globals.css:35-36` declara "Nunito Sans" e "Rubik", mas elas nunca são
    carregadas. O celular mostra a fonte do sistema. Se forem desejadas, usar `next/font` com subset `latin`, 2 a 3
    pesos e `display: swap`, com custo pequeno.

## 4. Tecnologias e recursos a agregar

| Recurso | Para quê | Custo |
|---|---|---|
| **ISR + `unstable_cache` com tags** (Next 15) | Servir home, loja e produto do cache da borda; o admin chama `revalidateTag("catalog")` ao salvar | Nenhum; já faz parte do Next |
| **`React.cache()`** | Eliminar consultas duplicadas na mesma requisição (metadata + página) | Nenhum |
| **`after()`** (Next 15) | Rastreio de envio, `/api/track` e outras tarefas depois de responder | Nenhum |
| **Tabela de listagem pré-calculada** (`product_listing_cache` ou materialized view com atualização por gatilho) | Preço, estoque, imagem e filtros prontos; consulta da home vira leitura simples por índice | Migração + gatilhos |
| **`pg_trgm` + índice GIN** | Busca com `%termo%` sem varrer a tabela | Extensão nativa do Supabase |
| **Vercel Speed Insights** | Web Vitals reais dos clientes (LCP, INP, CLS) por página e dispositivo | Plano da Vercel (verificar) |
| **`@next/bundle-analyzer`** | Ver o que pesa em cada arquivo JS | Nenhum |
| **Lighthouse CI no GitHub Actions** | Barrar PR que piore performance (orçamento de JS e LCP) | Nenhum |
| **AVIF no `next/image`** | Fotos 20% a 30% menores | Mais processamento na 1ª geração |
| **`LazyMotion` / CSS puro** | Tirar o `motion` do caminho crítico | Nenhum |
| **Next 16 com Cache Components (`"use cache"`)** | Futuro: cache por componente e PPR (casca estática + partes dinâmicas) | Atualização de versão; só se for decidida à parte |

## 5. Plano de otimização

Metas, em celular intermediário com 4G:
- TTFB abaixo de 0,3 s nas páginas com cache;
- LCP abaixo de 2,5 s;
- INP abaixo de 200 ms;
- JavaScript inicial abaixo de 170 KB comprimidos.

### Fase 0: medir antes de mexer (½ dia)
- Ligar Vercel Speed Insights e registrar uma linha de base com Lighthouse em modo celular para a home, `/loja` e
  um produto.
- Rodar `EXPLAIN ANALYZE` nas consultas da home e do produto no Supabase.
- Confirmar que o banco está em `sa-east-1`, na mesma região da função.

### Fase 1: ganhos rápidos de baixo risco (1 a 2 dias), o maior retorno
1. `React.cache()` em `getProductBySlug` e nas leituras compartilhadas, e paralelizar com `Promise.all` as consultas
   independentes da página de produto. Espera-se que o TTFB do produto caia de ~4,8 s para ~1,5 s.
2. Cache em memória com TTL para `getMpSettings` e `hiddenCategorySlugs`.
3. Remover o `touchmove` não passivo do `MobileZoomLock`.
4. Trocar `<a>` por `<Link>` na home, e usar `prefetch={false}` nos cards da `/loja`.
5. Colocar `sizes` no hero, no Flash Drop e no carrossel escuro; ativar AVIF; converter `instagram-feed.png` para
   WebP.
6. Tirar o `backdrop-blur` da barra fixa de compra; usar `lazyOnload` no Pixel e no Clarity; pausar o autoplay e a
   contagem fora da tela.

**Fase 1 feita (15/12/2026, branch `perf/fase-1`).** Medida com builds de produção locais da `main` e da branch
contra o mesmo banco, 6 medições por página (tempo até o 1º byte):

| Página | Antes | Depois |
|---|---|---|
| Home | 1,01 – 1,06 s | 0,65 – 0,69 s |
| Loja | 1,87 – 2,03 s | 1,06 – 1,09 s |
| Produto | 3,28 – 3,55 s | 1,72 – 1,73 s |

O texto das três páginas ficou idêntico entre as duas versões.

Diferenças em relação ao plano:
- O Meta Pixel continua em `afterInteractive`, porque as conversões esperam por ele no máximo 10 s. Só o Clarity
  passou a `lazyOnload`.
- O bloqueio de zoom foi mantido pelo CSS e pelos eventos `gesture*`; saiu apenas o ouvinte de `touchmove`.

### Fase 2: cache de página (2 a 3 dias), o salto de experiência
1. Home, `/loja` (sem filtros) e produto: trocar `force-dynamic` por `revalidate` e envolver as leituras do catálogo
   em `unstable_cache` com tags. No admin, ao salvar produto, preço, banner ou promoção, chamar `revalidateTag`.
   Isso leva o TTFB para ~50-150 ms na maioria das visitas.
2. Prévia do produto (`?preview=1`) em rota própria ou com `draftMode()`, para não forçar o dinâmico.
3. Categorias do cabeçalho vindas do servidor (prop do layout), sem `fetch` no navegador.
4. Cuidado: estoque e preço podem ficar até N segundos desatualizados na vitrine. O carrinho e o checkout continuam
   validando no servidor, então ninguém compra com preço errado. Revalidar ao vender a última unidade.

**Fase 2 feita** (branch `perf/fase-2`):
- `lib/server/catalog-cache.ts`: `cachedCatalog` (unstable_cache, 120 s, etiqueta `catalog`) e `catalogChanged()`.
- `lib/server/storefront-data.ts`: leituras públicas com cache (home, produto, relacionados, slug antigo, /loja, categorias).
- Home: ISR de 2 min. Produto: ISR por slug, gerado na primeira visita (nada no build). `/loja` segue dinâmica
  (depende da query), mas com os dados de cada combinação em cache.
- Prévia do painel em `/produto/[slug]/previa` (dinâmica, só admin). `?preview=1` antigo redireciona para ela.
- Invalidação: `handleCatalogWrite` nas escritas do painel (produtos, categorias, mídia, etiquetas, modelos de
  variação, Mercado Pago, rastreamento) e `catalogChanged()` em `createOrder`, `handleMpNotification` e
  `updateOrderStatus` (estoque).
- Cabeçalho: categorias passadas pelo layout (`StoreCategoriesProvider`), sem esperar `/api/categories`.

Build de produção local, mesmo banco (TTFB, depois do primeiro acesso):

| Página | Fase 1 | Fase 2 |
|---|---|---|
| Home | 0,67 s | 0,005 s (HIT) |
| `/loja` | 1,07 s | 0,43 s |
| Produto | 1,72 s | 0,006 s (HIT); 1ª visita de cada produto 2,5 s |

Não testado de ponta a ponta: a renovação na hora em que o painel salva (exige login de admin e gravar no banco de
produção). Conferido que as páginas carregam a etiqueta `catalog` e que as rotas de escrita chamam a invalidação.

### Fase 3: banco (3 a 5 dias)
1. Tabela de listagem pré-calculada no lugar da `v_product_listing` nas consultas quentes, atualizada por gatilho
   ao mudar produto, variação, estoque ou promoção.
2. `getCategories` lendo a imagem da categoria já gravada, sem subconsulta por categoria.
3. `/loja`: contadores e abas agregados em SQL, em vez de 200 linhas.
4. Índices da seção 3.1, item 8. Busca com `pg_trgm` e `s-maxage` em `/api/products/search`.
5. Rever o pool: com menos consultas por página o limite de 3 pesa menos. Avaliar `max` 5 e um `idle_timeout`
   maior.

**Fase 3 feita, parte sem migration** (branch `perf/fase-3`), medida no banco com `EXPLAIN ANALYZE`:
- `getCategories` reescrita sobre as tabelas base (cada produto avaliado uma vez, sem calcular preço): 209 ms → 16 ms,
  mesmo resultado nas 55 categorias.
- `/loja`: total na mesma consulta da página (`count(*) over()`), sem a segunda passada pela view (~45 ms a menos).
- `ShopBanner` (topo da `/loja`) lia 50 produtos do banco a cada visita, fora do cache: agora usa o cache do
  catálogo. Era o que deixava a `/loja` em ~0,43 s mesmo com os dados em cache; passou a 0,04–0,10 s.
- `/api/products/search` com `s-maxage=60`.

Não feito, por decisão de custo/benefício com o volume atual (356 produtos, 1014 variações, 0 promoções e 0 unidades):
- Tabela de listagem pré-calculada: a página de 30 itens leva 49 ms no banco, 42 ms disso em `effective_price`.
  Ganho pequeno para uma migration com gatilhos. Rever quando o catálogo passar de ~2.000 produtos.
- Índices em `inventory_units` e `promotions`: as tabelas estão vazias. `pg_trgm`: a busca varre 356 linhas.
- Pool (`max` 3): com o cache das fases 2 e 3, o banco quase não é chamado nas visitas.

### Fase 4: JavaScript e interface (2 a 4 dias)
1. Cabeçalho como Server Component com ilhas client pequenas (tema, busca, carrinho, menu).
2. Ícones animados com CSS no lugar do `motion`, ou `LazyMotion` + `m`.
3. Rodapé sem WebGL (efeito em CSS ou imagem estática). Se o shader ficar, montar só quando o rodapé estiver perto
   da tela e nunca em celular fraco ou com `prefers-reduced-motion`.
4. `/api/account/me` sem a segunda ida ao Supabase Auth, e área do cliente com o rastreio via `after()`.
5. Decidir sobre as fontes: carregá-las com `next/font` ou tirar a declaração.

**Fase 4 feita** (branch `perf/fase-4`):
- Rodapé sem WebGL: o `FlutedGlass` virou um `repeating-linear-gradient` medido pixel a pixel contra o shader (faixas
  de 44 px no celular e 34 px no desktop; tom médio igual a ±3 níveis de 255). Sai o pacote
  `@paper-design/shaders-react` do navegador e o contexto WebGL de toda página.
- Ícones: 5 dos 8 já usavam `LazyMotion` + `domMin` + `m`; os 3 do cabeçalho (sol, sol/lua, usuário) usavam o
  `motion` completo e puxavam a biblioteca inteira. Agora seguem o mesmo padrão.
- `/api/account/me`: uma ida ao Supabase Auth por página, não duas (`customerFromUser`).
- JavaScript baixado na página "Sobre" (sem compressão): 882 KB → 608 KB (-31%).

Não feito:
- Rastreio da área do cliente com `after()`: não há cron de rastreio; abrir o pedido é o que atualiza. Com `after()`
  o cliente veria o status antigo justamente quando quer saber onde está a encomenda. A consulta já é pulada se a
  última tiver menos de 15 minutos.
- Cabeçalho como Server Component: o ganho que sobrava (motion) foi resolvido nos ícones; reescrever o cabeçalho
  tem risco alto para pouco ganho.
- Fontes: "Nunito Sans" e "Rubik" são declaradas mas nunca carregadas; o cliente vê a fonte do sistema (quem tem a
  fonte instalada vê a da marca). Carregar com `next/font` muda a aparência do site: decisão de design pendente.

### Fase 5: proteger o ganho (contínuo)
- Lighthouse CI com orçamento (JS inicial, LCP) em cada PR.
- Speed Insights acompanhado por semana, com metas por página.
- `@next/bundle-analyzer` antes de adicionar bibliotecas.

## 6. Riscos e cuidados

- **Cache de vitrine:** preço e estoque podem atrasar alguns segundos. Mitigar com tags revalidadas no salvar e na
  venda, e com o checkout sempre validando no servidor (já validado hoje).
- **Pooler do Supabase:** o modo transação não aceita várias consultas na mesma conexão. Paralelizar com
  `Promise.all` usa conexões diferentes, o que já funciona com `reserve()`; testar com carga antes de subir `max`.
- **Bloqueio de zoom:** remover o listener devolve o zoom de pinça em alguns navegadores. É o comportamento
  recomendado por acessibilidade, mas é uma mudança visível.
- **Tabela pré-calculada:** os gatilhos precisam cobrir toda mudança de preço, estoque e promoção, senão a vitrine
  mostra valor errado. Começar com um job de conferência.

## Fase 5 feita (15/12/2026, branch perf/fase-5)

- **Lighthouse CI** (`.github/workflows/lighthouse.yml` + `storefront/lighthouserc.json`): sem PR no fluxo da loja,
  roda a cada push na `main` que mexe em `storefront/` (espera 5 min o deploy da Vercel; o repositório não recebe `deployment_status`), toda segunda 9h e sob demanda. Mede home,
  loja e um produto no site no ar, perfil celular, mediana de 3 rodadas. Falha com LCP > 4 s, CLS > 0,1 ou JS
  comprimido > 260 KB; avisa com nota < 70, FCP > 2 s e TBT > 800 ms. Relatórios ficam 30 dias como artefato.
- **Linha de base (15/12, Lighthouse 12 local):** nota 63–91, LCP 2,3–2,9 s, CLS 0, JS 199–221 KB comprimido.
- **Speed Insights:** `<SpeedInsights />` no layout. Só coleta depois de ligado no painel da Vercel (aba Speed Insights).
- **Bundle analyzer:** `npm run analyze` (pasta `.next-analyze`, relatório em `analyze/client.html`).
- Removido `@paper-design/shaders-react` (sem uso desde a fase 4).
- **Achado:** a /loja tem TBT alto e instável (0,5 a 2,3 s), com ~1,2 s de layout/estilo e DOM de 1.227 nós. Próximo alvo.
- **Speed Insights:** já coletando em produção (script e envio `/vitals` conferidos em 15/12).
