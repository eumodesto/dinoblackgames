-- Leads do "Avise-me quando chegar": quem pediu aviso de produto esgotado e o que aconteceu depois.
--
-- back_in_stock_alerts já guarda o pedido de aviso (produto + e-mail + notified_at). Aqui ele ganha:
--   - nome e origem do cadastro (popup da página ou caixa de compra);
--   - token: identifica o lead nos links do e-mail e no cookie do navegador, sem expor o e-mail;
--   - o resultado do e-mail (enviado, falhou, template desligado).
-- Cliques, visitas de volta e envios ficam em lead_events. A compra é calculada na hora pelos pedidos pagos
-- com o mesmo e-mail que contêm o produto (não precisa de coluna).

alter table back_in_stock_alerts
  add column if not exists name text,
  add column if not exists source text not null default 'buybox',
  add column if not exists token text,
  add column if not exists email_status text,
  add column if not exists email_error text;

update back_in_stock_alerts set token = replace(gen_random_uuid()::text, '-', '') where token is null;
alter table back_in_stock_alerts alter column token set default replace(gen_random_uuid()::text, '-', '');
alter table back_in_stock_alerts alter column token set not null;
create unique index if not exists back_in_stock_alerts_token_idx on back_in_stock_alerts (token);
create index if not exists back_in_stock_alerts_email_idx on back_in_stock_alerts (lower(email));
create index if not exists back_in_stock_alerts_pending_idx on back_in_stock_alerts (product_id) where notified_at is null;

do $$ begin
  alter table back_in_stock_alerts add constraint back_in_stock_alerts_source_chk check (source in ('popup', 'buybox'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table back_in_stock_alerts add constraint back_in_stock_alerts_email_status_chk check (email_status is null or email_status in ('sent', 'failed', 'disabled', 'not_configured'));
exception when duplicate_object then null; end $$;

create table if not exists lead_events (
  id bigint generated always as identity primary key,
  alert_id uuid not null references back_in_stock_alerts (id) on delete cascade,
  type text not null check (type in ('email_sent', 'email_failed', 'click', 'visit')),
  created_at timestamptz not null default now()
);
create index if not exists lead_events_alert_idx on lead_events (alert_id, type, created_at);

-- Mesmo padrão das outras tabelas: só o servidor (app_server) lê e grava; a API de dados fica fechada.
alter table lead_events enable row level security;
revoke all on lead_events from anon, authenticated;
grant select, insert, update, delete on lead_events to app_server;
grant usage, select on sequence lead_events_id_seq to app_server;

-- O template "Produto disponível novamente" gravado na primeira versão (só um parágrafo) sai do registro salvo:
-- assim vale o modelo novo do código (foto, preço e botão). Se a equipe já editou o texto, nada muda.
update store_settings
   set value = value - 'back_in_stock', updated_at = now()
 where key = 'email_templates'
   and value ? 'back_in_stock'
   and value -> 'back_in_stock' ->> 'body' like '<h1>Boa notícia!</h1><p>O produto <strong>{{product_name}}</strong> está disponível novamente.</p>%';
