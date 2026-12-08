-- CPF/CNPJ completo do cliente, salvo no cadastro, no pedido e no pagamento.
-- Decisão do lojista (08/12/2026): documento completo e visível no painel. Substitui a regra antiga de guardar só os 3 últimos dígitos.
alter table profiles add column if not exists document text;
alter table orders add column if not exists customer_document text;
alter table payments add column if not exists payer_document text;

-- Só dígitos (11 = CPF, 14 = CNPJ).
alter table profiles drop constraint if exists profiles_document_digits;
alter table profiles add constraint profiles_document_digits check (document is null or document ~ '^([0-9]{11}|[0-9]{14})$');
alter table orders drop constraint if exists orders_customer_document_digits;
alter table orders add constraint orders_customer_document_digits check (customer_document is null or customer_document ~ '^([0-9]{11}|[0-9]{14})$');
alter table payments drop constraint if exists payments_payer_document_digits;
alter table payments add constraint payments_payer_document_digits check (payer_document is null or payer_document ~ '^([0-9]{11}|[0-9]{14})$');

create index if not exists orders_customer_document_idx on orders (customer_document) where customer_document is not null;
