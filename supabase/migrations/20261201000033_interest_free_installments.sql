-- Parcelas sem juros por produto: até N parcelas a loja assume os juros do cartão.
-- Acima de N valem os juros do Mercado Pago (pagos pelo cliente). 0 = a loja não assume juros.
-- O teto de parcelas continua por variação (product_variants.max_installments).
alter table products add column if not exists interest_free_installments int not null default 0;
alter table products drop constraint if exists products_interest_free_installments_check;
alter table products add constraint products_interest_free_installments_check check (interest_free_installments between 0 and 12);
