-- Rastreio automático das remessas pelo Melhor Envio.
-- As etiquetas são compradas no site do Melhor Envio (fora da loja), então não chega webhook: a loja procura a
-- etiqueta pelo código de rastreio e consulta o status periodicamente (rotina de 5 minutos e ao abrir o pedido).
--   provider          plataforma onde a etiqueta foi achada ('melhorenvio')
--   provider_order_id ID da etiqueta na plataforma (UUID do Melhor Envio)
--   provider_ref_code código de rastreio usado para achar a etiqueta: se a equipe trocar o código, a loja procura de novo
--   last_synced_at    última consulta, com ou sem sucesso (controla o intervalo entre consultas)
--   sync_error        último problema da consulta, para o painel; null quando deu certo
alter table shipments
  add column if not exists provider text,
  add column if not exists provider_order_id text,
  add column if not exists provider_ref_code text,
  add column if not exists last_synced_at timestamptz,
  add column if not exists sync_error text;

create index if not exists shipments_tracking_sync_idx
  on shipments (last_synced_at nulls first)
  where tracking_code is not null and status <> 'delivered';
