-- Status personalizados do pedido (Configurações → Status do pedido).
--
-- orders.status continua sendo a etapa do sistema (controla pagamento, estoque e remessa).
-- orders.custom_status guarda o código do status personalizado dentro dessa etapa (ex.: 'c_aguardando_retirada');
-- null = o pedido está no status do sistema. As definições (nome, textos, e-mail) ficam em store_settings ('order_statuses').

alter table orders add column if not exists custom_status text;

-- Quando a etapa muda por qualquer caminho (webhook do Mercado Pago, cancelamento, prazo, painel) e ninguém definiu
-- um personalizado novo na mesma operação, o personalizado antigo deixa de valer.
create or replace function _reset_custom_status() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status and new.custom_status is not distinct from old.custom_status then
    new.custom_status := null;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_reset_custom_status on orders;
create trigger orders_reset_custom_status before update of status on orders
  for each row execute function _reset_custom_status();

create index if not exists orders_custom_status_idx on orders (custom_status) where custom_status is not null;
